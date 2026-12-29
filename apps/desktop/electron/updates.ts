// Finding and installing new versions. The app reads the signed release record at start and every 4 hours.
// On Windows a newer version's installer downloads quietly, is checked against the record, and runs when the
// app quits; Restart to update quits and opens the new version. A signed Mac downloads the update zip, checks
// it the same way and hands it to macOS's updater (Squirrel), which also refuses an app signed by anyone else.
// An unsigned Mac can't replace itself, so it offers the website's download instead, and so does a signed one
// whose updater refused. Nothing here ever installs a file the record didn't describe, and a failed check
// only goes to the log.
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createWriteStream, readFileSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { compareVersions, INSTALLERS, LATEST_RECORD, MAX_RECORD, readRelease, type ReleaseKeys } from './release.ts'

export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000
const RECORD_TIMEOUT_MS = 30_000
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000

/** What the page offers: restart into a downloaded version, or download one from the website. */
export type Offer = { action: 'restart' | 'download'; version: string } | null

export type UpdateDeps = {
  platform: NodeJS.Platform
  /** The running version. */
  version: string
  /** The repo's releases address, `https://github.com/<repo>/releases`, without a trailing slash. */
  downloads: string
  /** The website's download section, for a Mac. */
  website: string
  publicKeys: ReleaseKeys
  /** Where an update is downloaded to. Emptied at start. */
  folder: string
  fetch: (url: string, init: { signal: AbortSignal }) => Promise<Response>
  /** Starts the installer and leaves it running after the app quits. */
  run: (file: string, args: string[]) => void
  openExternal: (url: string) => void
  /** A signed Mac's updater, which takes a checked update zip and installs it at the next restart. */
  stageMac?: (zip: string) => Promise<void>
  warn: (message: string) => void
}

/** Reads at most `limit` bytes of a body, and fails past that. */
async function readLimited(response: Response, limit: number): Promise<Uint8Array> {
  const reader = response.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw new Error(`The answer is larger than ${limit} bytes.`)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

export function createUpdates(deps: UpdateDeps) {
  let checking = false
  let offer: Offer = null
  let ready: { file: string; sha512: string } | null = null
  let restart = false
  let installed = false

  /** Downloads a version's installer and keeps it only if its size and hash are the record's. */
  async function download(url: string, file: string, size: number, sha512: string) {
    await rm(deps.folder, { recursive: true, force: true })
    await mkdir(deps.folder, { recursive: true })
    const response = await deps.fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
    if (!response.ok || !response.body) throw new Error(`The installer answered ${response.status}.`)
    const hash = createHash('sha512')
    const out = createWriteStream(file, { mode: 0o600 })
    const closed = new Promise<void>((resolve, reject) => out.on('close', resolve).on('error', reject))
    // Awaited below. This only keeps an early write error from counting as unhandled meanwhile.
    closed.catch(() => {})
    let got = 0
    try {
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        got += value.byteLength
        if (got > size) {
          await reader.cancel()
          throw new Error('The installer is larger than the release says.')
        }
        hash.update(value)
        // Rejects if the write fails meanwhile, such as on a full disk.
        if (!out.write(value)) await once(out, 'drain')
      }
    } finally {
      out.end()
      await closed
    }
    if (got !== size || hash.digest('base64') !== sha512) throw new Error('The installer isn’t the one the release describes.')
  }

  async function check(): Promise<void> {
    // A found version stays found. Another one can wait until the app has been updated.
    if (checking || offer) return
    checking = true
    try {
      const response = await deps.fetch(`${deps.downloads}/${LATEST_RECORD}`, { signal: AbortSignal.timeout(RECORD_TIMEOUT_MS) })
      if (!response.ok) throw new Error(`The release record answered ${response.status}.`)
      const release = readRelease(new TextDecoder().decode(await readLimited(response, MAX_RECORD)), deps.publicKeys)
      if (compareVersions(release.version, deps.version) <= 0) return
      const { mac, macUpdate } = release.files
      if (deps.platform === 'darwin' && deps.stageMac && macUpdate) {
        const file = join(deps.folder, INSTALLERS.macUpdate)
        try {
          await download(`${deps.downloads}/${macUpdate.path}`, file, macUpdate.size, macUpdate.sha512)
        } catch (e) {
          // A failed download is tried again at the next check.
          await rm(deps.folder, { recursive: true, force: true })
          throw e
        }
        try {
          await deps.stageMac(file)
          offer = { action: 'restart', version: release.version }
          return
        } catch (e) {
          // macOS's updater won't take it, for one if the app runs from somewhere it can't replace. The
          // website still has the new version.
          await rm(deps.folder, { recursive: true, force: true })
          if (mac) offer = { action: 'download', version: release.version }
          throw e
        }
      }
      if (deps.platform === 'darwin' && mac) offer = { action: 'download', version: release.version }
      const windows = release.files.windows
      if (deps.platform === 'win32' && windows) {
        const file = join(deps.folder, INSTALLERS.windows)
        try {
          await download(`${deps.downloads}/${windows.path}`, file, windows.size, windows.sha512)
        } catch (e) {
          await rm(deps.folder, { recursive: true, force: true })
          throw e
        }
        ready = { file, sha512: windows.sha512 }
        offer = { action: 'restart', version: release.version }
      }
    } catch (e) {
      deps.warn(`[updates] ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      checking = false
    }
  }

  return {
    check,
    /** Leftovers from an earlier download, which a finished update no longer needs. */
    clear: () => rm(deps.folder, { recursive: true, force: true }).catch((e: Error) => deps.warn(`[updates] ${e.message}`)),
    current: (): Offer => offer,
    /** What the page's button does. True when the app should quit to install. */
    apply(): boolean {
      if (offer?.action === 'download') deps.openExternal(deps.website)
      if (offer?.action !== 'restart') return false
      restart = true
      return true
    },
    /**
     * Called as the app quits. A downloaded installer runs once, silently, if it still hashes to the record's
     * value, and opens the new version only when the person asked to restart.
     */
    installOnQuit() {
      if (!ready || installed) return
      installed = true
      try {
        if (createHash('sha512').update(readFileSync(ready.file)).digest('base64') !== ready.sha512) throw new Error('The downloaded installer changed.')
        deps.run(ready.file, ['--updated', '/S', ...(restart ? ['--force-run'] : [])])
      } catch (e) {
        deps.warn(`[updates] ${e instanceof Error ? e.message : String(e)}`)
      }
    },
  }
}

export type Updates = ReturnType<typeof createUpdates>
