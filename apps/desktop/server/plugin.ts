import type { IncomingMessage } from 'node:http'
import type { Plugin } from 'vite'
import { answer } from './api.ts'

async function read(req: IncomingMessage) {
  let text = ''
  for await (const part of req.setEncoding('utf8')) text += part
  return text
}

/** Answers the page's requests in the Vite dev server. */
export function rewritePlugin(): Plugin {
  return {
    name: 'rewrite-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!path.startsWith('/api/')) return next()
        const send = (status: number, body: unknown) => {
          res.writeHead(status, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(body))
        }
        // Another site open in a browser can reach this address, so only the page itself may start a CLI.
        const { host = '', origin } = req.headers
        if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host) || (origin && origin !== `http://${host}`)) {
          return send(403, { error: 'Requests must come from this page.' })
        }
        const cancel = new AbortController()
        res.on('close', () => res.writableEnded || cancel.abort())
        const asked = { method: req.method ?? 'GET', path, type: req.headers['content-type'] ?? null, body: () => read(req) }
        answer(asked, cancel.signal, (message) => server.config.logger.warn(message)).then(({ status, body }) => send(status, body), next)
      })
    },
  }
}
