// The release record: which version is out and the installers that make it. The release script writes it and
// signs it, the app reads it and checks the signature against the public key built into it, so whoever can
// change the files of a GitHub release still can't get the app to run an installer we didn't release.
import { createPublicKey, sign, verify, type KeyObject } from 'node:crypto'

/** `mac` and `windows` are what people download. `macUpdate` is the zip an installed Mac app updates itself from. */
export type Platform = 'mac' | 'macUpdate' | 'windows'
export const INSTALLERS: Record<Platform, string> = { mac: 'Pinchword-Mac.dmg', macUpdate: 'Pinchword-Mac.zip', windows: 'Pinchword-Windows.exe' }
/** The record's name. Each GitHub release carries one beside its installers. */
export const RECORD = 'release.json'
/** The newest release's record, relative to the repo's releases address. Drafts and prereleases are never the newest. */
export const LATEST_RECORD = `latest/download/${RECORD}`
/** The app won't download a bigger file. */
export const MAX_INSTALLER = 300 * 1024 * 1024
/** A record is a few hundred bytes. Anything far bigger isn't one. */
export const MAX_RECORD = 64 * 1024

export type ReleaseFile = { path: string; size: number; sha512: string }
export type Release = { version: string; date: string; files: Partial<Record<Platform, ReleaseFile>> }

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export const isVersion = (version: string) => VERSION.test(version)

/** Above zero when `a` is newer than `b`. Both are plain x.y.z versions. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split('.').map(Number)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

/** Where a version's installer lives, relative to the repo's releases address (`github.com/<repo>/releases`). */
export const releasePath = (version: string, platform: Platform) => `download/v${version}/${INSTALLERS[platform]}`

/** The record as published: the release as exact JSON text, and the Ed25519 signature of that text. */
export function signRelease(release: Release, privateKey: KeyObject | string): string {
  const text = JSON.stringify(release)
  const signature = sign(null, Buffer.from(text), privateKey).toString('base64')
  return `${JSON.stringify({ release: text, signature }, null, 2)}\n`
}

/** The release in a published record. Throws unless the signature is good and every field is what a release has. */
export function readRelease(record: string, publicKey: KeyObject | string): Release {
  const key = typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey
  const { release: text, signature } = JSON.parse(record) as { release?: unknown; signature?: unknown }
  if (typeof text !== 'string' || typeof signature !== 'string') throw new Error('The record has no signed release.')
  if (!verify(null, Buffer.from(text), key, Buffer.from(signature, 'base64'))) throw new Error('The release’s signature doesn’t match.')
  const release = JSON.parse(text) as Release
  if (typeof release.version !== 'string' || !isVersion(release.version)) throw new Error('The release has no version.')
  if (typeof release.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(release.date)) throw new Error('The release has no date.')
  if (typeof release.files !== 'object' || release.files === null) throw new Error('The release has no files.')
  for (const [platform, file] of Object.entries(release.files)) {
    // A later release may list files this version doesn't know. It never uses them, so it passes them over.
    if (!(platform in INSTALLERS)) {
      delete release.files[platform as Platform]
      continue
    }
    const ok = file?.path === releasePath(release.version, platform as Platform)
      && Number.isSafeInteger(file.size) && file.size > 0 && file.size <= MAX_INSTALLER
      && typeof file.sha512 === 'string' && Buffer.from(file.sha512, 'base64').length === 64
    if (!ok) throw new Error(`The release’s ${platform} file isn’t described properly.`)
  }
  return release
}
