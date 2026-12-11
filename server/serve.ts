// The installed app: the built page, the hand tracking files and the model endpoints, on one address that
// only this computer can reach. The address never changes, because the browser saves the text under it.
import { createReadStream, statSync } from 'node:fs'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { rewriteApi, send } from './api.ts'
import { stopRuns } from './cli.ts'

export const ROOT = join(import.meta.dirname, '..')
export const HOST = '127.0.0.1'
export const DEFAULT_PORT = 4378
const TICK_MS = 30_000
/** Every open tab says so once a minute. Ten quiet minutes mean they're all closed. */
const QUIET_TICKS = 20

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
}

/** The file behind an address, or null. Only names these folders can hold, so no address leads out of them. */
function fileFor(path: string): string | null {
  if (path === '/') return join(ROOT, 'page', 'index.html')
  const [, folder, name] = /^\/(assets|models|mediapipe-wasm)\/(\w[\w.-]*)$/.exec(path) ?? []
  if (!folder || !name) return null
  return join(ROOT, folder === 'assets' ? 'page' : 'public', folder, name)
}

function sendFile(res: ServerResponse, file: string | null) {
  const size = file && statSync(file, { throwIfNoEntry: false })?.size
  if (!file || size === undefined || size === null) return send(res, 404, { error: 'Not found.' })
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': size })
  createReadStream(file).on('error', () => res.destroy()).pipe(res)
}

/** Starts the app. It stops when asked, or by itself once every tab has been closed for ten minutes. */
export function serve(port = DEFAULT_PORT, tickMs = TICK_MS): Promise<Server> {
  const host = `${HOST}:${port}`
  let quiet = 0
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    // A name another site points at this computer arrives here with that name as the host.
    if (req.headers.host !== host) return send(res, 403, { error: 'Requests must come from this page.' })
    const path = req.url?.split('?')[0] ?? ''
    const post = req.method === 'POST'
    if (path === '/api/running' && req.method === 'GET') return send(res, 200, { app: 'gestiq' })
    if (post && path === '/api/still-open') {
      quiet = 0
      return send(res, 200, {})
    }
    if (post && path === '/api/stop') {
      // The command that installs and removes Gestiq asks this. Browsers always name the page a POST comes from.
      if (req.headers.origin !== undefined) return send(res, 403, { error: 'Only Gestiq’s own command can stop it.' })
      res.on('finish', stop)
      return send(res, 200, {})
    }
    rewriteApi(req, res, (message) => console.warn(message)).then((answered) => {
      if (answered) return
      if (req.method !== 'GET') return send(res, 404, { error: 'Not found.' })
      sendFile(res, fileFor(path))
    }, () => res.destroy())
  })
  const timer = setInterval(() => {
    if (++quiet >= QUIET_TICKS) stop()
  }, tickMs)
  // Closing the connections cancels what's being written, and the process ends once those CLIs are gone.
  function stop() {
    clearInterval(timer)
    for (const signal of SIGNALS) process.off(signal, stop)
    server.close()
    server.closeAllConnections()
    stopRuns()
  }
  for (const signal of SIGNALS) process.on(signal, stop)
  return new Promise((resolve, reject) => {
    server.once('error', (e) => {
      stop()
      reject(e)
    })
    server.listen(port, HOST, () => resolve(server))
  })
}
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
