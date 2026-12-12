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

/** The record for these installers. `files` holds each one's bytes. */
export function releaseFor(version: string, date: string, files: Record<Platform, Uint8Array>): Release {
  const describe = (platform: Platform) => ({
    path: releasePath(version, platform),
    size: files[platform].byteLength,
    sha512: createHash('sha512').update(files[platform]).digest('base64'),
  })
  return { version, date, files: { mac: describe('mac'), windows: describe('windows') } }
}

export type Upload = { key: string; file: string; type: string; cache: string }

const TYPES: Record<Platform, string> = { mac: 'application/x-apple-diskimage', windows: 'application/vnd.microsoft.portable-executable' }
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
  const at = (name: string) => `${folder}/${name}`
  return [
    ...platforms.map((p) => ({ key: releasePath(version, p), file: at(INSTALLERS[p]), type: TYPES[p], cache: KEEP })),
    { key: `releases/${version}/${RECORD}`, file: at(RECORD), type: 'application/json', cache: KEEP },
    ...platforms.map((p) => ({ key: INSTALLERS[p], file: at(INSTALLERS[p]), type: TYPES[p], cache: LATEST })),
    { key: RECORD, file: at(RECORD), type: 'application/json', cache: RECHECK },
  ]
}
