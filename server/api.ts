// The local model endpoints. `pnpm dev` adds them to Vite, and the installed app serves them itself.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { checkSettings } from '../src/lib/engines.ts'
import { claudeFastAvailable, CliProblem } from './cli.ts'
import {
  defaultSettings, generateTones, generateVariants, generateWords, parseRequest, parseToneRequest, parseWordsRequest,
} from './rewrite.ts'

function readBody(req: IncomingMessage, limit = 100_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.setEncoding('utf8')
    req.on('data', (c: string) => {
      if (data.length > limit) return reject(new Error('Request too large.'))
      data += c
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

export function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

const POSTS = ['/api/variants', '/api/words', '/api/tone', '/api/claude-fast']

/** Answers a model request. False when the address isn't one of these. */
export async function rewriteApi(req: IncomingMessage, res: ServerResponse, warn: (message: string) => void): Promise<boolean> {
  const url = req.url?.split('?')[0] ?? ''
  const settingsAsked = url === '/api/settings' && req.method === 'GET'
  if (!settingsAsked && (req.method !== 'POST' || !POSTS.includes(url))) return false
  const { host = '', origin } = req.headers
  // Only this page may start a CLI run. Another site can't, also not through a name it points at this computer.
  const local = /^(127\.0\.0\.1|localhost):\d+$/.test(host)
  if (!local || (!settingsAsked && (!req.headers['content-type']?.startsWith('application/json') || (origin && origin !== `http://${host}`)))) {
    send(res, 403, { error: 'Requests must come from this page.' })
    return true
  }
  if (settingsAsked) {
    send(res, 200, { defaults: defaultSettings() })
    return true
  }
  const abort = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) abort.abort()
  })
  try {
    if (url === '/api/claude-fast') {
      send(res, 200, { available: await claudeFastAvailable() })
      return true
    }
    const body: unknown = JSON.parse(await readBody(req))
    const raw = (body as { settings?: unknown } | null)?.settings
    const settings = raw === undefined ? defaultSettings() : checkSettings(raw)
    if (!settings) {
      send(res, 400, { error: 'Those model settings aren’t available. Pick others in Settings.' })
      return true
    }
    const opts = { settings, signal: abort.signal }
    if (url === '/api/words') send(res, 200, { alternatives: await generateWords(parseWordsRequest(body), opts) })
    else if (url === '/api/tone') send(res, 200, { tones: await generateTones(parseToneRequest(body), opts) })
    else send(res, 200, { variants: await generateVariants(parseRequest(body), opts) })
  } catch (e) {
    if (abort.signal.aborted) return true
    const message = e instanceof Error ? e.message : String(e)
    warn(`[rewrite] ${message}`)
    // What a CLI said stays in the terminal. The page only needs to know which kind of problem it is.
    const problem = e instanceof CliProblem ? e.problem : 'failed'
    send(res, 502, { error: problem, problem })
  }
  return true
}
