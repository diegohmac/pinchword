// `pnpm release`: builds the installers for the version in apps/desktop/package.json, signs them (the Mac app
// with the Developer ID and notarized, every Windows program through SimplySign), signs the release record,
// uploads everything to the downloads bucket, checks it over HTTPS and tags the commit. It never commits.
// Signing settings come from .secrets/release.env. `pnpm release --dry-run` builds and signs, uploads nothing,
// and lists what a real release would stop at.
// A release that stops partway can run again: a version built from the same commit and domain is reused, and
// files already uploaded for it are skipped.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { INSTALLERS, MAX_INSTALLER, readRelease, RECORD, signRelease, type Platform } from '../electron/release.ts'
import { builderArguments, MAC_SETTINGS, platformEnvironment, releaseFor, releaseSettings, uploads, versionProblem } from './releasePlan.ts'
import { chainProblems, judgeWindowsFiles, listPortableExecutables, probeSigner, readRecord, verifyFiles, WINDOWS_SETTINGS } from './windowsSign.ts'

const dryRun = process.argv.includes('--dry-run')
const root = join(import.meta.dirname, '../../..')
const desktop = join(root, 'apps/desktop')
const privatePath = join(root, '.secrets/release-private.pem')
const publicKey = readFileSync(join(desktop, 'electron/release-public.pem'), 'utf8')
const settingsPath = join(root, '.secrets/release.env')
const settings = existsSync(settingsPath) ? releaseSettings(readFileSync(settingsPath, 'utf8'), process.env, (file) => readFileSync(file, 'utf8')) : {}
// A terminal that runs Electron as Node would break the build's checks.
const env: Record<string, string | undefined> = { ...process.env, ...settings }
delete env.ELECTRON_RUN_AS_NODE

const problems: string[] = []
function problem(message: string) {
  if (!dryRun) {
    console.error(`\nThe release stopped: ${message}`)
    process.exit(1)
  }
  problems.push(message)
  console.warn(`! ${message}`)
}
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const succeeds = (command: string, args: string[]) => spawnSync(command, args, { cwd: root, stdio: 'ignore', env }).status === 0
function run(command: string, args: string[], withEnv = env) {
  console.log(`\n$ ${command} ${args.join(' ')}`)
  if (spawnSync(command, args, { cwd: root, stdio: 'inherit', env: withEnv }).status !== 0) problem(`${command} ${args.join(' ')} failed.`)
}
const output = (command: string, args: string[]) => spawnSync(command, args, { encoding: 'utf8', env })

// ---- what is being released --------------------------------------------------------------------
const { domain, bucket } = JSON.parse(readFileSync(join(root, 'distribution.json'), 'utf8')) as { domain: string | null; bucket: string }
const { version } = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8')) as { version: string }
console.log(`Releasing Pinchword ${version}${dryRun ? ' (dry run)' : ''}.`)
if (!domain) problem('distribution.json has no domain yet, so the app wouldn’t know where to look for updates.')
const downloads = `https://downloads.${domain}`

// ---- the commit -------------------------------------------------------------------------------
git('fetch', 'origin', '--tags', '--quiet')
const head = git('rev-parse', 'HEAD')
if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'master') problem('Releases are made from master.')
if (git('status', '--porcelain')) problem('There are uncommitted changes. Commit or stash them first.')
if (git('rev-parse', 'origin/master') !== head) problem('This commit isn’t what origin/master points at. Push it first.')
const tags = git('tag', '--list', 'v*').split('\n').filter(Boolean)
const tagged = tags.includes(`v${version}`) ? git('rev-parse', `v${version}^{commit}`) : null
const badVersion = versionProblem(version, tags, tagged, head)
if (badVersion) problem(badVersion)

// ---- what signing and uploading need ------------------------------------------------------------
const privateKey = existsSync(privatePath) ? readFileSync(privatePath, 'utf8') : null
if (!privateKey) problem(`${privatePath} is missing. Restore it from your copy. A new key would stop installed apps from taking updates.`)
if (!succeeds('pnpm', ['exec', 'wrangler', 'whoami'])) problem('Wrangler isn’t logged in to Cloudflare. Run pnpm exec wrangler login.')
else if (!succeeds('pnpm', ['exec', 'wrangler', 'r2', 'bucket', 'info', bucket])) problem(`Cloudflare has no R2 bucket called ${bucket}.`)

// ---- what signing needs -------------------------------------------------------------------------
// A release is always signed. A dry run without some setting builds that platform unsigned and says so.
const missingMac = MAC_SETTINGS.filter((name) => !env[name])
const macSigned = missingMac.length === 0 && existsSync(env.CSC_LINK!) && existsSync(env.APPLE_API_KEY!)
if (!macSigned) problem(`The Mac can’t be signed: set ${missingMac.length ? missingMac.join(', ') : 'CSC_LINK and APPLE_API_KEY to files that exist'} in .secrets/release.env.`)
const missingWindows = WINDOWS_SETTINGS.filter((name) => !env[name])
let windowsSigned = missingWindows.length === 0
if (!windowsSigned) problem(`Windows can’t be signed: set ${missingWindows.join(', ')} in .secrets/release.env.`)
else {
  const tools = ['jsign', 'osslsigncode'].filter((tool) => !succeeds('which', [tool]))
  const chain = existsSync(env.WIN_SIGN_CHAIN!) ? chainProblems(readFileSync(env.WIN_SIGN_CHAIN!, 'utf8'), env.WIN_PUBLISHER_NAME!) : ['WIN_SIGN_CHAIN isn’t a file.']
  const signer = tools.length || chain.length ? undefined : await probeSigner(env)
  for (const issue of [...tools.map((tool) => `${tool} isn’t installed. Install it with Homebrew.`), ...chain, ...(signer ? [signer] : [])]) {
    windowsSigned = false
    problem(issue)
  }
}

// ---- build and sign -----------------------------------------------------------------------------
const folder = join(root, 'release', version)
const stamp = join(folder, 'built-from')
const built = `${head} ${domain}`
if (existsSync(stamp) && readFileSync(stamp, 'utf8') === built && existsSync(join(folder, RECORD))) {
  console.log(`\nUsing the installers already built in ${folder}.`)
} else {
  run('pnpm', ['typecheck'])
  run('pnpm', ['test'])
  const builtTo = join(root, 'release')
  for (const old of [...Object.values(INSTALLERS), 'mac-arm64', 'win-unpacked', 'windows-signing.jsonl']) rmSync(join(builtTo, old), { recursive: true, force: true })
  // The app learns here whether it may update itself on a Mac.
  run('pnpm', ['--filter', 'pinchword', 'run', 'build'], { ...env, PINCHWORD_MAC_SIGNED: String(macSigned) })
  const hook = join(desktop, 'scripts/windowsSign.ts')
  const signingRecord = join(builtTo, 'windows-signing.jsonl')
  run('pnpm', ['--filter', 'pinchword', ...builderArguments('mac', macSigned, { hook })], platformEnvironment(env, 'mac'))
  run('pnpm', ['--filter', 'pinchword', ...builderArguments('windows', windowsSigned, { hook, publisher: env.WIN_PUBLISHER_NAME })],
    { ...platformEnvironment(env, 'windows'), WIN_SIGN_RECORD: signingRecord })
  if (macSigned) checkMac(join(builtTo, 'mac-arm64/Pinchword.app'))
  if (windowsSigned) await checkWindows(builtTo, signingRecord)
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const files = {} as Record<Platform, Uint8Array>
  for (const platform of Object.keys(INSTALLERS) as Platform[]) {
    const name = INSTALLERS[platform]
    copyFileSync(join(root, 'release', name), join(folder, name))
    files[platform] = readFileSync(join(folder, name))
    if (files[platform].byteLength > MAX_INSTALLER) problem(`${name} is larger than Wrangler can upload.`)
  }
  if (privateKey) {
    const record = signRelease(releaseFor(version, new Date().toISOString().slice(0, 10), files), privateKey)
    // The app checks with the public key that's committed, so the release does too.
    readRelease(record, publicKey)
    writeFileSync(join(folder, RECORD), record)
    // Only a real release, which got here past every check, leaves a build a rerun can reuse.
    if (domain && !dryRun) writeFileSync(stamp, built)
  }
}

/** The Mac app must pass Gatekeeper as notarized, carry its ticket, and be signed by the expected team. */
function checkMac(app: string) {
  const checks: [string, string[], RegExp | null][] = [
    ['codesign', ['--verify', '--deep', '--strict', app], null],
    ['spctl', ['--assess', '--type', 'execute', '--verbose=2', app], /source=Notarized Developer ID/],
    ['xcrun', ['stapler', 'validate', app], null],
    ['codesign', ['--display', '--verbose=2', app], new RegExp(`TeamIdentifier=${env.APPLE_TEAM_ID}`)],
  ]
  for (const [command, args, expected] of checks) {
    const result = output(command, args)
    const said = `${result.stdout}${result.stderr}`
    if (result.status !== 0 || (expected && !expected.test(said))) problem(`The Mac app didn’t pass ${command} ${args.slice(0, -1).join(' ')}:\n${said.trim()}`)
  }
  console.log('\nMac: signed, notarized and stapled.')
}

/** Every Windows program in the package must be validly signed, and the app's own and the installer by us. */
async function checkWindows(builtTo: string, signingRecord: string) {
  const installer = join(builtTo, INSTALLERS.windows)
  const files = [...listPortableExecutables(join(builtTo, 'win-unpacked')), installer]
  const ours = new Set([join(builtTo, 'win-unpacked/Pinchword.exe'), installer])
  const verified = await verifyFiles(files, env.WIN_SIGN_ROOTS!)
  const issues = judgeWindowsFiles(verified.map((file) => ({ ...file, ours: ours.has(file.path) })), readRecord(signingRecord), env.WIN_PUBLISHER_NAME!)
  for (const issue of issues) problem(issue)
  if (!issues.length) console.log(`\nWindows: ${files.length} programs checked, the app and installer signed by ${env.WIN_PUBLISHER_NAME}.`)
}

if (dryRun) {
  console.log(problems.length ? `\nA real release would stop at:\n${problems.map((p) => `- ${p}`).join('\n')}` : '\nNothing would stop a real release.')
  process.exit(problems.length ? 1 : 0)
}

// ---- upload -------------------------------------------------------------------------------------
const record = readFileSync(join(folder, RECORD), 'utf8')
// What's staged must still be exactly what was signed.
for (const [platform, file] of Object.entries(readRelease(record, publicKey).files)) {
  const bytes = readFileSync(join(folder, INSTALLERS[platform as Platform]))
  if (bytes.byteLength !== file.size || createHash('sha512').update(bytes).digest('base64') !== file.sha512) {
    problem(`${folder} changed since it was built. Delete it and run the release again.`)
  }
}
// The query skips any copy Cloudflare has cached, so this sees what's in the bucket now.
const fresh = (key: string, method = 'GET') => fetch(`${downloads}/${key}?check=${randomUUID()}`, { method })
const before = await fresh(`releases/${version}/${RECORD}`)
const published = before.ok ? await before.text() : null
if (published !== null && published !== record) problem(`Version ${version} was already uploaded from another build. Raise the version.`)

for (const upload of uploads(version, folder)) {
  // The version's installers went up before its record, so with the record there they are too.
  if (published !== null && upload.key.startsWith('releases/')) continue
  run('pnpm', ['exec', 'wrangler', 'r2', 'object', 'put', `${bucket}/${upload.key}`, '--file', upload.file,
    '--content-type', upload.type, '--cache-control', upload.cache, '--remote'])
}

// ---- check what people get ----------------------------------------------------------------------
for (const upload of uploads(version, folder)) {
  // Cloudflare compresses the records, and then answers without a size, so those are read whole.
  if (upload.key.endsWith('.json')) {
    const answer = await fresh(upload.key)
    if (!answer.ok || (await answer.text()) !== readFileSync(upload.file, 'utf8')) problem(`${downloads}/${upload.key} isn’t the uploaded file (${answer.status}).`)
    continue
  }
  const answer = await fresh(upload.key, 'HEAD')
  const { size } = statSync(upload.file)
  if (!answer.ok || Number(answer.headers.get('content-length')) !== size) problem(`${downloads}/${upload.key} isn’t the uploaded file (${answer.status}).`)
}
if ((await (await fresh(RECORD)).text()) !== record) problem(`${downloads}/${RECORD} isn’t this release’s record.`)

// ---- tag ----------------------------------------------------------------------------------------
if (!tagged) git('tag', '--annotate', `v${version}`, '--message', `Pinchword ${version}`)
// Pushed every time, since a run that stopped after tagging may not have pushed it. A pushed tag is left as it is.
git('push', 'origin', `v${version}`)
console.log(`\nPinchword ${version} is out. Installed apps find it within 4 hours.`)
