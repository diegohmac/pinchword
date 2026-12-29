// `pnpm release`: builds the installers for the version in apps/desktop/package.json, signs them (the Mac app
// with the Developer ID and notarized, every Windows program through SimplySign), signs the release record,
// uploads everything to a draft GitHub release, publishes it, which tags the commit, and checks what people
// download. It never commits. Signing settings come from .secrets/release.env. `pnpm release --dry-run` builds
// and signs, uploads nothing, and lists what a real release would stop at.
// A release that stops partway can run again: a version built from the same commit and settings is reused, and
// files already in its draft are skipped.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { INSTALLERS, LATEST_RECORD, MAX_INSTALLER, readRelease, RECORD, releasePath, signRelease, type Platform, type ReleaseKeys } from '../electron/release.ts'
import { assetsToUpload, builderArguments, MAC_SETTINGS, newestRelease, platformEnvironment, releaseFor, releaseNotes, releaseSettings, versionProblem, type Asset } from './releasePlan.ts'
import { chainProblems, judgeWindowsFiles, listPortableExecutables, probeSigner, readRecord, verifyFiles, WINDOWS_SETTINGS } from './windowsSign.ts'

const dryRun = process.argv.includes('--dry-run')
const root = join(import.meta.dirname, '../../..')
const desktop = join(root, 'apps/desktop')
const privatePaths = { ed25519: join(root, '.secrets/release-private.pem'), mlDsa65: join(root, '.secrets/release-mldsa65-private.pem') }
const publicKeys: ReleaseKeys = {
  ed25519: readFileSync(join(desktop, 'electron/release-public.pem'), 'utf8'),
  mlDsa65: readFileSync(join(desktop, 'electron/release-mldsa65-public.pem'), 'utf8'),
}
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
const { domain, repo } = JSON.parse(readFileSync(join(root, 'distribution.json'), 'utf8')) as { domain: string | null; repo: string | null }
const { version } = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8')) as { version: string }
console.log(`Releasing Pinchword ${version}${dryRun ? ' (dry run)' : ''}.`)
if (!repo) problem('distribution.json has no repo yet, so the app wouldn’t know where to look for updates.')
const releases = `https://github.com/${repo}/releases`
const tag = `v${version}`

// ---- the commit -------------------------------------------------------------------------------
git('fetch', 'origin', '--tags', '--quiet')
const head = git('rev-parse', 'HEAD')
if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'master') problem('Releases are made from master.')
if (git('status', '--porcelain')) problem('There are uncommitted changes. Commit or stash them first.')
if (git('rev-parse', 'origin/master') !== head) problem('This commit isn’t what origin/master points at. Push it first.')
const tags = git('tag', '--list', 'v*').split('\n').filter(Boolean)
const tagged = tags.includes(tag) ? git('rev-parse', `${tag}^{commit}`) : null
const badVersion = versionProblem(version, tags, tagged, head)
if (badVersion) problem(badVersion)

// ---- what signing and uploading need ------------------------------------------------------------
const missingKeys = Object.values(privatePaths).filter((path) => !existsSync(path))
for (const path of missingKeys) problem(`${path} is missing. Restore it from your copy. A new key would stop installed apps from taking updates.`)
const privateKeys: ReleaseKeys | null = missingKeys.length ? null
  : { ed25519: readFileSync(privatePaths.ed25519, 'utf8'), mlDsa65: readFileSync(privatePaths.mlDsa65, 'utf8') }
// Found out now rather than after the builds: each private key must be the other half of the one in the app.
if (privateKeys) {
  try {
    readRelease(signRelease(releaseFor('0.0.0', '2026-01-01', { mac: new Uint8Array(1), macUpdate: new Uint8Array(1), windows: new Uint8Array(1) }), privateKeys), publicKeys)
  } catch {
    problem('The keys in .secrets don’t match the public keys built into the app.')
  }
}
if (!succeeds('gh', ['auth', 'status'])) problem('The GitHub CLI isn’t logged in. Install it with Homebrew and run gh auth login.')
else if (repo && output('gh', ['repo', 'view', repo, '--json', 'visibility', '--jq', '.visibility']).stdout.trim() !== 'PUBLIC') {
  problem(`${repo} isn’t a public repo on GitHub, so nobody could download the release.`)
}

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
// The app is built with the repo and the website's address in it.
const built = `${head} ${repo} ${domain}`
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
    if (files[platform].byteLength > MAX_INSTALLER) problem(`${name} is larger than the app will download.`)
  }
  if (privateKeys) {
    const record = signRelease(releaseFor(version, new Date().toISOString().slice(0, 10), files), privateKeys)
    // The app checks with the public keys that are committed, so the release does too.
    readRelease(record, publicKeys)
    writeFileSync(join(folder, RECORD), record)
    // Only a real release, which got here past every check, leaves a build a rerun can reuse.
    if (repo && !dryRun) writeFileSync(stamp, built)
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
for (const [platform, file] of Object.entries(readRelease(record, publicKeys).files)) {
  const bytes = readFileSync(join(folder, INSTALLERS[platform as Platform]))
  if (bytes.byteLength !== file.size || createHash('sha512').update(bytes).digest('base64') !== file.sha512) {
    problem(`${folder} changed since it was built. Delete it and run the release again.`)
  }
}
// A draft is invisible to the app and the website, so the release only appears once every file is in it.
const gh = (...args: string[]) => run('gh', [...args, '--repo', repo!])
const view = () => {
  const answer = output('gh', ['release', 'view', tag, '--repo', repo!, '--json', 'isDraft,assets'])
  return answer.status === 0 ? JSON.parse(answer.stdout) as { isDraft: boolean; assets: Asset[] } : null
}
const files = [...Object.values(INSTALLERS), RECORD].map((name) => ({ name, file: join(folder, name), size: statSync(join(folder, name)).size }))
let existing = view()
if (existing?.assets.some((asset) => asset.name === RECORD)) {
  const theirs = output('gh', ['release', 'download', tag, '--repo', repo!, '--pattern', RECORD, '--output', '-'])
  if (theirs.status !== 0 || theirs.stdout !== record) problem(`${tag} was already uploaded from another build. Raise the version.`)
}
if (!existing) {
  const previous = newestRelease(tags.filter((t) => t !== tag))
  gh('release', 'create', tag, '--draft', '--target', head, '--title', `Pinchword ${version}`, '--notes', releaseNotes(repo!, version, previous))
  existing = view()
  if (!existing) problem(`GitHub has no draft for ${tag}.`)
}
const { upload, wrong } = assetsToUpload(files, existing!.assets)
// A published release's files never change. A draft's half uploaded ones are replaced.
if (wrong.length && !existing!.isDraft) problem(`${tag} is out with different files: ${wrong.join(', ')}.`)
// The record goes last, so a draft with a record has its installers too.
for (const name of upload) gh('release', 'upload', tag, join(folder, name), '--clobber')
const uploaded = view()
const { upload: missing } = assetsToUpload(files, uploaded?.assets ?? [])
if (missing.length) problem(`The ${tag} draft is missing ${missing.join(', ')}.`)
if (uploaded!.isDraft) gh('release', 'edit', tag, '--draft=false', '--latest')
git('fetch', 'origin', '--tags', '--quiet')

// ---- check what people get ----------------------------------------------------------------------
/**
 * Asks until `good` is happy with the answer, for about a minute. GitHub answers with a redirect to where the file
 * is, and a new release can take a moment to become the latest.
 */
async function settled(url: string, good: (answer: Response) => Promise<boolean>): Promise<boolean> {
  for (let attempt = 1; attempt <= 6; attempt++) {
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, 10_000))
    const answer = await fetch(url)
    const ok = answer.ok && (await good(answer))
    await answer.body?.cancel().catch(() => {})
    if (ok) return true
  }
  return false
}
for (const platform of Object.keys(INSTALLERS) as Platform[]) {
  const url = `${releases}/${releasePath(version, platform)}`
  const { size } = statSync(join(folder, INSTALLERS[platform]))
  if (!(await settled(url, async (answer) => Number(answer.headers.get('content-length')) === size))) problem(`${url} isn’t the uploaded file.`)
}
if (!(await settled(`${releases}/${LATEST_RECORD}`, async (answer) => (await answer.text()) === record))) {
  problem(`${releases}/${LATEST_RECORD} isn’t this release’s record.`)
}
console.log(`\nPinchword ${version} is out at ${releases}/tag/${tag}. Installed apps find it within 4 hours.`)
