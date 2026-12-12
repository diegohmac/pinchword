// The parts of `pnpm release` that decide things, kept apart from the commands it runs so they can be tested.
import { createHash } from 'node:crypto'
import { compareVersions, INSTALLERS, isVersion, RECORD, releasePath, type Platform, type Release } from '../electron/release.ts'

/** Why this version can't be released, or null. `tags` are the repo's tag names; `tagged` is the commit of `v<version>`. */
export function versionProblem(version: string, tags: string[], tagged: string | null, head: string): string | null {
  if (!isVersion(version)) return `${version} isn’t an x.y.z version.`
  if (tagged !== null) return tagged === head ? null : `v${version} is already a release of another commit. Raise the version in apps/desktop/package.json.`
  const newer = tags.filter((t) => /^v\d+\.\d+\.\d+$/.test(t)).map((t) => t.slice(1)).find((v) => compareVersions(v, version) >= 0)
  return newer ? `${version} isn’t newer than the released ${newer}. Raise the version in apps/desktop/package.json.` : null
}

export type Bump = 'patch' | 'minor' | 'major'

/** The newest released version among the `v*` tags, or null before the first release. */
export function newestRelease(tags: string[]): string | null {
  const versions = tags.filter((t) => /^v\d+\.\d+\.\d+$/.test(t)).map((t) => t.slice(1))
  return versions.reduce<string | null>((newest, v) => (newest === null || compareVersions(v, newest) > 0 ? v : newest), null)
}

/**
 * The version to release next: one patch past the newest release, or at least `bump` past it. A version
 * already raised past the release is kept when no bump is asked for, and whenever it's ahead of the target.
 */
export function nextVersion(current: string, released: string | null, bump?: Bump): string {
  if (released === null || (!bump && compareVersions(current, released) > 0)) return current
  const [major, minor, patch] = released.split('.').map(Number) as [number, number, number]
  const target = bump === 'major' ? `${major + 1}.0.0` : bump === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`
  return compareVersions(current, target) >= 0 ? current : target
}

/** package.json's text with its version set and everything else as written. */
export const withVersion = (text: string, version: string) => text.replace(/"version":\s*"[^"]*"/, `"version": "${version}"`)

/** The record for these installers. `files` holds each one's bytes. */
export function releaseFor(version: string, date: string, files: Record<Platform, Uint8Array>): Release {
  const describe = (platform: Platform) => ({
    path: releasePath(version, platform),
    size: files[platform].byteLength,
    sha512: createHash('sha512').update(files[platform]).digest('base64'),
  })
  return { version, date, files: { mac: describe('mac'), macUpdate: describe('macUpdate'), windows: describe('windows') } }
}

export type Upload = { key: string; file: string; type: string; cache: string }

const TYPES: Record<Platform, string> = { mac: 'application/x-apple-diskimage', macUpdate: 'application/zip', windows: 'application/vnd.microsoft.portable-executable' }
const KEEP = 'public, max-age=31536000, immutable'
const LATEST = 'public, max-age=300'
const RECHECK = 'no-cache'

/**
 * What goes in the bucket, in order. A version's files never change once they're up. The copies at the root
 * are what the website's buttons download, and the root record is what the app reads, so it goes last: an app
 * never reads a record whose installers aren't there yet.
 */
export function uploads(version: string, folder: string): Upload[] {
  const platforms = Object.keys(INSTALLERS) as Platform[]
  const downloads: Platform[] = ['mac', 'windows']
  const at = (name: string) => `${folder}/${name}`
  return [
    ...platforms.map((p) => ({ key: releasePath(version, p), file: at(INSTALLERS[p]), type: TYPES[p], cache: KEEP })),
    { key: `releases/${version}/${RECORD}`, file: at(RECORD), type: 'application/json', cache: KEEP },
    ...downloads.map((p) => ({ key: INSTALLERS[p], file: at(INSTALLERS[p]), type: TYPES[p], cache: LATEST })),
    { key: RECORD, file: at(RECORD), type: 'application/json', cache: RECHECK },
  ]
}

/**
 * The settings in .secrets/release.env (`text`), as variables. A NAME_FILE line reads NAME from that file, for
 * passwords. Anything the shell already sets wins.
 */
export function releaseSettings(text: string, shell: Record<string, string | undefined>, read: (file: string) => string): Record<string, string> {
  const added: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const match = /^\s*([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line)
    if (!match) continue
    const [, name, raw] = match as unknown as [string, string, string]
    const value = raw.trim().replace(/^(["'])(.*)\1$/, '$2')
    const fromFile = name.endsWith('_FILE')
    const target = fromFile ? name.slice(0, -'_FILE'.length) : name
    if (shell[target] || !value) continue
    // A file that has moved leaves the setting unset, which the release then reports.
    try {
      added[target] = fromFile ? read(value).trim() : value
    } catch {}
  }
  return added
}

/** What signing the Mac app with the Developer ID and notarizing it needs. */
export const MAC_SETTINGS = ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_TEAM_ID', 'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']
const WINDOWS_ONLY = ['WIN_SIGN_LIBRARY', 'WIN_SIGN_ALIAS', 'WIN_SIGN_CHAIN', 'WIN_SIGN_ROOTS', 'WIN_PUBLISHER_NAME', 'WIN_SIGN_RECORD']
// electron-builder's own Windows signer reads these. It can't use a cloud key, so they never reach a pass.
const BUILDER_WINDOWS = ['WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD']

/**
 * The environment one platform is packaged with. electron-builder falls back from WIN_CSC_LINK to CSC_LINK,
 * so the Windows pass gets no Mac setting and the Mac pass no Windows one.
 */
export function platformEnvironment(base: Record<string, string | undefined>, platform: 'mac' | 'windows'): Record<string, string | undefined> {
  const env = { ...base }
  delete env.ELECTRON_RUN_AS_NODE
  const remove = [...BUILDER_WINDOWS, ...(platform === 'mac' ? WINDOWS_ONLY : [...MAC_SETTINGS, 'CSC_NAME'])]
  for (const name of remove) delete env[name]
  return env
}

/** electron-builder's arguments for one platform's pass. */
export function builderArguments(platform: 'mac' | 'windows', signed: boolean, { hook, publisher }: { hook: string; publisher?: string }): string[] {
  if (platform === 'mac') return ['exec', 'electron-builder', '--mac', '--publish', 'never', ...(signed ? ['-c.mac.notarize=true'] : ['-c.mac.identity=-'])]
  return ['exec', 'electron-builder', '--win', '--publish', 'never', ...(signed
    ? [`-c.win.signtoolOptions.sign=${hook}`, `-c.win.signtoolOptions.publisherName=${publisher}`, '-c.win.signExts=.dll', '-c.win.signExts=.node']
    : [])]
}
