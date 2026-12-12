// Hands a checked update zip to macOS's updater (Squirrel.Mac, Electron's autoUpdater). Squirrel only fetches an
// update over HTTP, so for as long as it takes, the zip is served on 127.0.0.1 under an address with a random
// part that only Squirrel is told. Squirrel unpacks the app, refuses it unless it's signed by the same
// developer as the running one, and installs it when the app quits.
import { randomBytes } from 'node:crypto'
import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

/** Squirrel taking longer than this means something is stuck. */
const STAGE_TIMEOUT_MS = 5 * 60_000

/** Serves `zip` and a feed that points at it. Answers the feed's address, and closes when told. */
export async function serveUpdate(zip: string): Promise<{ feed: string; close: () => void }> {
  const secret = `/${randomBytes(24).toString('hex')}`
  const { size } = statSync(zip)
  let origin = ''
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === `${secret}/feed.json`) {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ url: `${origin}${secret}/update.zip` }))
    } else if (req.method === 'GET' && req.url === `${secret}/update.zip`) {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': size })
      createReadStream(zip).pipe(res)
    } else {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { feed: `${origin}${secret}/feed.json`, close: () => server.close() }
}

/** The part of Electron's autoUpdater this uses. */
export type Squirrel = NodeJS.EventEmitter & {
  setFeedURL: (options: { url: string; serverType: 'json' }) => void
  checkForUpdates: () => void
}

/** Stays on the updater for good, so an error it reports after the wait gave up can't crash the app. */
const late = (error: Error) => console.warn(`[updates] macOS’s updater: ${error.message}`)

/** Resolves once Squirrel holds the update, ready to install at the next quit. */
export async function stageWithSquirrel(squirrel: Squirrel, zip: string, timeout = STAGE_TIMEOUT_MS): Promise<void> {
  if (!squirrel.listeners('error').includes(late)) squirrel.on('error', late)
  const served = await serveUpdate(zip)
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('macOS’s updater took too long.')), timeout)
      const finish = (error?: Error) => {
        clearTimeout(timer)
        squirrel.off('update-downloaded', downloaded)
        squirrel.off('update-not-available', none)
        squirrel.off('error', failed)
        if (error) reject(error)
        else resolve()
      }
      const downloaded = () => finish()
      const none = () => finish(new Error('macOS’s updater found no update in the feed.'))
      const failed = (error: Error) => finish(new Error(`macOS’s updater refused the update: ${error.message}`))
      squirrel.on('update-downloaded', downloaded)
      squirrel.on('update-not-available', none)
      squirrel.on('error', failed)
      try {
        squirrel.setFeedURL({ url: served.feed, serverType: 'json' })
        squirrel.checkForUpdates()
      } catch (error) {
        // An app that isn't signed fails here.
        finish(error instanceof Error ? error : new Error(String(error)))
      }
    })
  } finally {
    served.close()
  }
}
