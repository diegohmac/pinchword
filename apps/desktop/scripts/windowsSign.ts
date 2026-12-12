// Signs the Windows build with the Certum cloud certificate, through SimplySign Desktop, jsign and SimplySign's
// PKCS#11 library. electron-builder loads this file as its signing hook (`sign`),
// and the release uses the rest to check the signer before building and every file after. Only Node's own
// modules, so it loads inside electron-builder's process. Commands run through an injected `exec`, so the
// tests never call jsign or osslsigncode.
import { execFile } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { appendFileSync, closeSync, copyFileSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type Env = Record<string, string | undefined>
export type Exec = (command: string, args: string[]) => Promise<{ status: number; output: string }>
export type Signature = { signed: boolean; valid: boolean; signer: string | undefined; timestamped: boolean }

// SimplySign has no PIN, so the store password is a fixed placeholder.
const STORE_PASSWORD = '0000'
const TIMESTAMP_URL = 'http://time.certum.pl'
const ATTEMPTS = 3
const WAITS = [5_000, 15_000]

/** The settings signing needs, all from .secrets/release.env. */
export const WINDOWS_SETTINGS = ['WIN_SIGN_LIBRARY', 'WIN_SIGN_ALIAS', 'WIN_SIGN_CHAIN', 'WIN_SIGN_ROOTS', 'WIN_PUBLISHER_NAME']

/** Runs a command with an argument array, never a shell. Answers its exit status and all it said. */
export const run: Exec = (command, args) => new Promise((resolve) => {
  execFile(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
    const status = error ? (typeof error.code === 'number' ? error.code : 1) : 0
    const said = `${stdout ?? ''}${stderr ?? ''}`
    resolve({ status, output: error && !said ? error.message : said })
  })
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** The SunPKCS11 configuration jsign reads to reach SimplySign's key. */
export const pkcs11Config = (library: string) => `name=SimplySign\nlibrary=${library}\nslotListIndex=0\n`

/** jsign's arguments to sign `file` in place with a SHA-256 signature and an RFC 3161 timestamp. */
export function jsignArguments({ config, alias, chain, file }: { config: string; alias: string; chain: string; file: string }) {
  return [
    '--storetype', 'PKCS11', '--keystore', config, '--storepass', STORE_PASSWORD, '--alias', alias, '--certfile', chain,
    '--alg', 'SHA-256', '--tsaurl', TIMESTAMP_URL, '--tsmode', 'RFC3161', '--tsretries', '5', '--tsretrywait', '10',
    '--name', 'Pinchword', file,
  ]
}

/** osslsigncode's arguments to verify `file`'s signature and timestamp against `roots`. */
export const verifyArguments = (file: string, roots: string) => ['verify', '-in', file, '-CAfile', roots, '-TSA-CAfile', roots]

const commonName = (subject: string) => /(?:^|[,/\n])\s*CN=([^,/\n]*)/.exec(subject)?.[1]?.trim()

/** What osslsigncode's output and exit status say about a file's signature. */
export function readSignature(output: string, status: number): Signature {
  const signed = !/No signature found/.test(output)
  const valid = signed && status === 0 && /^Signature verification: ok\s*$/m.test(output)
  const at = output.indexOf('Signer #0:')
  const subject = at === -1 ? undefined : /Subject:\s*(.*)/.exec(output.slice(at))?.[1]
  return { signed, valid, signer: subject ? commonName(subject) : undefined, timestamped: /^\s*Timestamp time:/m.test(output) }
}

/** Whether a file is a Windows executable or library, by its header rather than its name. */
export function isPortableExecutable(file: string): boolean {
  const fd = openSync(file, 'r')
  try {
    const head = Buffer.alloc(64)
    if (readSync(fd, head, 0, 64, 0) < 64 || head.toString('latin1', 0, 2) !== 'MZ') return false
    const signature = Buffer.alloc(4)
    if (readSync(fd, signature, 0, 4, head.readUInt32LE(0x3c)) < 4) return false
    return signature.equals(Buffer.from('PE\0\0', 'latin1'))
  } finally {
    closeSync(fd)
  }
}

/** Every Windows executable or library under `dir`, sorted. Links aren't followed. */
export function listPortableExecutables(dir: string): string[] {
  const found: string[] = []
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const file = join(folder, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (entry.isFile() && isPortableExecutable(file)) found.push(file)
    }
  }
  walk(dir)
  return found.sort()
}

/** What's wrong with the chain file, whose first certificate is the one that signs. */
export function chainProblems(pem: string, publisher: string, now = new Date()): string[] {
  const block = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(pem)?.[0]
  if (!block) return ['WIN_SIGN_CHAIN holds no certificate.']
  const certificate = new X509Certificate(block)
  const problems: string[] = []
  const name = commonName(certificate.subject)
  if (name !== publisher) problems.push(`WIN_PUBLISHER_NAME is ${publisher} but the certificate is issued to ${name}.`)
  const expires = new Date(certificate.validTo)
  if (expires <= now) problems.push(`The Windows certificate expired on ${expires.toDateString()}.`)
  return problems
}

async function verify(file: string, roots: string, exec: Exec) {
  const { status, output } = await exec('osslsigncode', verifyArguments(file, roots))
  return { ...readSignature(output, status), output }
}

const tail = (output: string, lines = 15) => output.trim().split('\n').slice(-lines).join('\n')

/** Runs `use` with a PKCS#11 configuration for `library` written to a folder of its own. */
async function withConfig<T>(library: string, use: (config: string) => Promise<T>): Promise<T> {
  const folder = mkdtempSync(join(tmpdir(), 'pinchword-pkcs11-'))
  try {
    const config = join(folder, 'simplysign.cfg')
    writeFileSync(config, pkcs11Config(library))
    return await use(config)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/**
 * Signs one file unless it already carries a valid signature. One validly signed already, by the publisher or
 * by someone else, is left as it is. A signature that doesn't verify stops the build. An unsigned file is
 * signed on a copy beside it, checked, then renamed over the original, so the original is never half written.
 * WIN_SIGN_RECORD, when set, gets a line per file, since the uninstaller is inside the installer by the time
 * the release checks.
 */
export async function signFile(file: string, env: Env, { exec = run, sleep = wait }: { exec?: Exec; sleep?: (ms: number) => Promise<unknown> } = {}) {
  const roots = env.WIN_SIGN_ROOTS!
  const record = (entry: object) => env.WIN_SIGN_RECORD && appendFileSync(env.WIN_SIGN_RECORD, `${JSON.stringify(entry)}\n`)
  const before = await verify(file, roots, exec)
  if (before.signed) {
    if (!before.valid) throw new Error(`${file} is signed by ${before.signer ?? 'an unknown signer'}, but that signature doesn’t verify against WIN_SIGN_ROOTS. osslsigncode said:\n${tail(before.output)}`)
    record({ file, result: 'kept', signer: before.signer })
    return 'kept'
  }
  const copy = `${file}.signing`
  await withConfig(env.WIN_SIGN_LIBRARY!, async (config) => {
    for (let attempt = 1; ; attempt++) {
      copyFileSync(file, copy)
      const signing = await exec('jsign', jsignArguments({ config, alias: env.WIN_SIGN_ALIAS!, chain: env.WIN_SIGN_CHAIN!, file: copy }))
      if (signing.status === 0) break
      rmSync(copy, { force: true })
      if (attempt === ATTEMPTS) throw new Error(`jsign couldn’t sign ${file}:\n${tail(signing.output)}\nIf SimplySign logged out, log in and run the release again.`)
      await sleep(WAITS[attempt - 1]!)
    }
  })
  const after = await verify(copy, roots, exec)
  if (!after.valid || after.signer !== env.WIN_PUBLISHER_NAME || !after.timestamped) {
    rmSync(copy, { force: true })
    throw new Error(`${file} was signed, but the signature didn’t check out (valid: ${after.valid}, signer: ${after.signer ?? 'none'}, timestamp: ${after.timestamped}).`)
  }
  renameSync(copy, file)
  record({ file, result: 'signed', signer: after.signer })
  return 'signed'
}

/** What the hook does with one file. Files that can't carry an Authenticode signature are passed over. */
export async function signWindowsFile(file: string, env: Env) {
  const missing = WINDOWS_SETTINGS.filter((name) => !env[name])
  if (missing.length) throw new Error(`The signing hook can’t sign ${file}: ${missing.join(', ')} isn’t set.`)
  if (!isPortableExecutable(file)) return 'skipped'
  return signFile(file, env)
}

/** electron-builder's signing hook. SHA-256 only, so the hash it asks for is ignored. */
export const sign = (configuration: { path: string }) => signWindowsFile(configuration.path, process.env)

/**
 * Signs and verifies a one line script, which proves SimplySign is logged in, the key is there, the chain and
 * roots files match it and the timestamp server answers. Answers a problem, or nothing when it all works.
 */
export async function probeSigner(env: Env, { exec = run }: { exec?: Exec } = {}): Promise<string | undefined> {
  const folder = mkdtempSync(join(tmpdir(), 'pinchword-probe-'))
  try {
    const file = join(folder, 'probe.ps1')
    writeFileSync(file, 'Write-Output "Pinchword"\n')
    const config = join(folder, 'simplysign.cfg')
    writeFileSync(config, pkcs11Config(env.WIN_SIGN_LIBRARY!))
    const signing = await exec('jsign', jsignArguments({ config, alias: env.WIN_SIGN_ALIAS!, chain: env.WIN_SIGN_CHAIN!, file }))
    if (signing.status !== 0) return `SimplySign isn’t logged in, or doesn’t show the key ${env.WIN_SIGN_ALIAS}. Open SimplySign Desktop, log in, then run the release again.`
    const signature = await verify(file, env.WIN_SIGN_ROOTS!, exec)
    if (!signature.valid || !signature.timestamped) return 'SimplySign signed a test file, but its signature didn’t verify against WIN_SIGN_ROOTS.'
    return undefined
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** Verifies `files` against `roots`, a few at a time. */
export async function verifyFiles(files: string[], roots: string, { exec = run, parallel = 6 }: { exec?: Exec; parallel?: number } = {}) {
  const results: { path: string; signature: Signature }[] = new Array(files.length)
  let next = 0
  const worker = async () => {
    while (next < files.length) {
      const index = next++
      results[index] = { path: files[index]!, signature: await verify(files[index]!, roots, exec) }
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, files.length) }, worker))
  return results
}

/**
 * The verdict on a packaged Windows build, as problems. `ours` marks the files that must carry the publisher's
 * own signature (the app's exe and the installer). The record is the only evidence for the uninstaller.
 */
export function judgeWindowsFiles(files: { path: string; signature: Signature; ours: boolean }[], record: { file?: string; signer?: string }[], publisher: string): string[] {
  const problems: string[] = []
  for (const { path, signature, ours } of files) {
    if (!signature.signed) problems.push(`${path} isn’t signed.`)
    else if (!signature.valid) problems.push(`${path} is signed by ${signature.signer ?? 'an unknown signer'}, but the signature doesn’t verify.`)
    else if (ours && signature.signer !== publisher) problems.push(`${path} is signed by ${signature.signer}, not ${publisher}.`)
    else if (signature.signer === publisher && !signature.timestamped) problems.push(`${path} is signed without a timestamp.`)
  }
  if (!record.some((entry) => entry.file?.endsWith('__uninstaller.exe') && entry.signer === publisher)) problems.push('The signing record doesn’t show the uninstaller was signed.')
  return problems
}

/** The hook's record, one JSON object per line. A missing file is an empty record. */
export function readRecord(file: string): { file?: string; signer?: string }[] {
  try {
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { file?: string; signer?: string })
  } catch {
    return []
  }
}
