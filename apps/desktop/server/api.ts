// What the page can ask for. Electron answers these addresses in the app, and Vite answers them in `pnpm dev`
// and the browser tests, so neither knows how a version is made.
import { checkSettings } from '../src/lib/engines.ts'
import { claudeFastAvailable, CliProblem, resolveCli } from './cli.ts'
import {
  defaultSettings, generateTones, generateVariants, generateWords, parseRequest, parseToneRequest, parseWordsRequest,
} from './rewrite.ts'

export type Ask = { method: string; path: string; type: string | null; body: () => Promise<string> }
export type Answer = { status: number; body: unknown }

const POSTS = ['/api/variants', '/api/words', '/api/tone', '/api/claude-fast']
const BODY_LIMIT = 100_000

/** Answers one request. A cancelled one stops its CLI first, and its answer goes nowhere. */
export async function answer({ method, path, type, body }: Ask, signal: AbortSignal, warn: (message: string) => void): Promise<Answer> {
  if (method === 'GET' && path === '/api/settings') {
    const installed = { claude: resolveCli('claude') !== null, codex: resolveCli('codex') !== null }
    return { status: 200, body: { defaults: defaultSettings(), installed } }
  }
  if (method !== 'POST' || !POSTS.includes(path)) return { status: 404, body: { error: 'Not found.' } }
  if (!type?.startsWith('application/json')) return { status: 403, body: { error: 'Requests must come from this page.' } }
  try {
    if (path === '/api/claude-fast') return { status: 200, body: { available: await claudeFastAvailable() } }
    const text = await body()
    if (text.length > BODY_LIMIT) throw new Error('Request too large.')
    const asked: unknown = JSON.parse(text)
    const raw = (asked as { settings?: unknown } | null)?.settings
    const settings = raw === undefined ? defaultSettings() : checkSettings(raw)
    if (!settings) return { status: 400, body: { error: 'Those model settings aren’t available. Pick others in Settings.' } }
    const opts = { settings, signal }
    if (path === '/api/words') return { status: 200, body: { alternatives: await generateWords(parseWordsRequest(asked), opts) } }
    if (path === '/api/tone') return { status: 200, body: { tones: await generateTones(parseToneRequest(asked), opts) } }
    return { status: 200, body: { variants: await generateVariants(parseRequest(asked), opts) } }
  } catch (e) {
    if (!signal.aborted) warn(`[rewrite] ${e instanceof Error ? e.message : String(e)}`)
    // What a CLI said stays in the log. The page only needs to know which kind of problem it is.
    const problem = e instanceof CliProblem ? e.problem : 'failed'
    return { status: 502, body: { error: problem, problem } }
  }
}
