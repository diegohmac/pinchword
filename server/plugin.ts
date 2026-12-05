import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import {
  claudeFastAvailable, defaultSettings, generateTones, generateVariants, generateWords, parseRequest, parseToneRequest,
  parseWordsRequest,
} from './rewrite.ts'
import { checkSettings } from '../src/lib/engines.ts'

function readBody(req: IncomingMessage, limit = 100_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (c) => {
      data += c
      if (data.length > limit) reject(new Error('Request too large.'))
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

/** Adds the editor's local model endpoints to the Vite dev server. */
export function rewriteApi(): Plugin {
  return {
    name: 'rewrite-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0]
        if (url === '/api/settings' && req.method === 'GET') {
          return send(res, 200, { defaults: defaultSettings() })
        }
        const posts = ['/api/variants', '/api/words', '/api/tone', '/api/claude-fast']
        if (req.method !== 'POST' || !url || !posts.includes(url)) return next()
        // Only this page may start a CLI run: other sites open in the browser can't.
        const origin = req.headers.origin
        if (!req.headers['content-type']?.startsWith('application/json') || (origin && origin !== `http://${req.headers.host}`)) {
          return send(res, 403, { error: 'Requests must come from this page.' })
        }
        const abort = new AbortController()
        res.on('close', () => {
          if (!res.writableEnded) abort.abort()
        })
        try {
          if (url === '/api/claude-fast') return send(res, 200, { available: await claudeFastAvailable() })
          const body: unknown = JSON.parse(await readBody(req))
          const raw = (body as { settings?: unknown } | null)?.settings
          const settings = raw === undefined ? defaultSettings() : checkSettings(raw)
          if (!settings) return send(res, 400, { error: 'Those model settings aren’t available. Pick others in Settings.' })
          const opts = { settings, signal: abort.signal }
          if (url === '/api/words') {
            const alternatives = await generateWords(parseWordsRequest(body), opts)
            return send(res, 200, { alternatives })
          }
          if (url === '/api/tone') {
            const tones = await generateTones(parseToneRequest(body), opts)
            return send(res, 200, { tones })
          }
          const variants = await generateVariants(parseRequest(body), opts)
          send(res, 200, { variants })
        } catch (e) {
          if (abort.signal.aborted) return
          const message = e instanceof Error ? e.message : String(e)
          server.config.logger.warn(`[rewrite] ${message}`)
          send(res, 502, { error: message })
        }
      })
    },
  }
}
