// The edits Pinchword can ask for: what each request must look like, the prompt it becomes, and the checks
// on what comes back. server/cli.ts runs the CLI.
import { wordCount } from '../src/lib/doc.ts'
import { DEFAULT_SETTINGS, MODELS, type Cli, type EngineSettings } from '../src/lib/engines.ts'
import { askCli, resolveCli, type RunOptions } from './cli.ts'

export type Direction = 'shorter' | 'longer'
export type Target = { stop: 1 | 2 | 3; words: number }
export type VariantsRequest = { script: string; paragraph: string; direction: Direction; targets: Target[] }
export type Variant = { stop: 1 | 2 | 3; text: string }
export type ToneRequest = { script: string; sentence: string }
export type WordsRequest = ToneRequest & { word: string; occurrence: number }
const TONE_STEPS = [-2, -1, 1, 2] as const
export type Tone = { step: (typeof TONE_STEPS)[number]; text: string }

export const VARIANTS_SCHEMA = {
  type: 'object',
  properties: {
    variants: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          stop: { type: 'integer', enum: [1, 2, 3] },
          text: { type: 'string' },
        },
        required: ['stop', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['variants'],
  additionalProperties: false,
} as const

export const WORDS_SCHEMA = {
  type: 'object',
  properties: { alternatives: { type: 'array', items: { type: 'string' } } },
  required: ['alternatives'],
  additionalProperties: false,
} as const

const TONE_SCHEMA = {
  type: 'object',
  properties: {
    tones: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          step: { type: 'integer', enum: TONE_STEPS },
          text: { type: 'string' },
        },
        required: ['step', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['tones'],
  additionalProperties: false,
} as const

const MAX_CHARS = 20_000

/**
 * Settings used until the writer picks their own: Claude Code, or Codex when it's the only one installed.
 * REWRITE_CLI and REWRITE_MODEL can change them, but only to values from the allowlist in src/lib/engines.ts.
 */
export function defaultSettings(env: NodeJS.ProcessEnv = process.env): EngineSettings {
  const onlyCodex = env.REWRITE_CLI !== 'claude' && !resolveCli('claude', env) && resolveCli('codex', env) !== null
  const cli: Cli = env.REWRITE_CLI === 'codex' || onlyCodex ? 'codex' : 'claude'
  const models = MODELS[cli]
  const model = models.find((m) => m.id === env.REWRITE_MODEL) ?? (cli === 'claude' ? models.find((m) => m.id === DEFAULT_SETTINGS.model) : undefined) ?? models[0]!
  return { cli, model: model.id, effort: DEFAULT_SETTINGS.effort, fast: false }
}

export function parseRequest(body: unknown): VariantsRequest {
  const b = body as Partial<VariantsRequest> | null
  if (!b || typeof b.script !== 'string' || typeof b.paragraph !== 'string') throw new Error('Missing text or paragraph.')
  if (b.direction !== 'shorter' && b.direction !== 'longer') throw new Error('Direction must be shorter or longer.')
  if (!Array.isArray(b.targets) || b.targets.length !== 3) throw new Error('Expected three targets.')
  const targets = b.targets.map((t, i) => {
    const words = Math.round(Number(t?.words))
    if (!Number.isFinite(words) || words < 1 || words > 2000) throw new Error('Bad target word count.')
    return { stop: (i + 1) as 1 | 2 | 3, words }
  })
  if (!b.paragraph.trim()) throw new Error('The paragraph is empty.')
  if (b.script.length > MAX_CHARS || b.paragraph.length > MAX_CHARS) throw new Error('The text is too long for this demo.')
  return { script: b.script, paragraph: b.paragraph, direction: b.direction, targets }
}

export function parseToneRequest(body: unknown): ToneRequest {
  const b = body as Partial<ToneRequest> | null
  if (!b || typeof b.script !== 'string' || typeof b.sentence !== 'string') throw new Error('Missing text or sentence.')
  if (!b.sentence.trim()) throw new Error('The sentence is empty.')
  if (b.script.length > MAX_CHARS) throw new Error('The text is too long for this demo.')
  if (b.sentence.length > MAX_CHARS) throw new Error('The sentence is too long for this demo.')
  return { script: b.script, sentence: b.sentence }
}

function findWord({ sentence, word, occurrence }: WordsRequest): number {
  const literal = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matches = sentence.matchAll(new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])${literal}(?![\\p{L}\\p{M}\\p{N}_])`, 'gu'))
  for (const match of matches) {
    if (occurrence === 0) return match.index
    occurrence--
  }
  throw new Error('The selected word could not be found at that spot in the sentence.')
}

export function parseWordsRequest(body: unknown): WordsRequest {
  const { script, sentence } = parseToneRequest(body)
  const { word, occurrence } = body as Partial<WordsRequest>
  if (typeof word !== 'string' || !word.trim()) throw new Error('Missing word.')
  if (word.length > 60) throw new Error('The word is too long for this demo.')
  if (typeof occurrence !== 'number' || !Number.isInteger(occurrence) || occurrence < 0) {
    throw new Error('The word position must be a whole number starting at zero.')
  }
  const req = { script, sentence, word, occurrence }
  findWord(req)
  return req
}

export function buildPrompt(req: VariantsRequest): string {
  const verb = req.direction === 'shorter' ? 'shorter' : 'longer'
  const how =
    req.direction === 'shorter'
      ? 'Cut repetition and filler first. Keep the strongest line and the point the rest of the text relies on.'
      : "Add a concrete detail or example in the author's voice. Do not add claims the text can't support."
  const sizes = req.targets.map((t) => `stop ${t.stop}: about ${t.words} words`).join('; ')
  const words = wordCount(req.paragraph)
  return [
    'Here is the whole text, for context only:',
    '<text>',
    req.script,
    '</text>',
    '',
    'Rewrite only this paragraph from it:',
    '<paragraph>',
    req.paragraph,
    '</paragraph>',
    '',
    `Write three ${verb} versions of the paragraph, one per stop (${sizes}).`,
    // Short paragraphs leave little room, and models then return near copies; say the rule outright.
    `The paragraph has ${words} words. Every version must have ${req.direction === 'shorter' ? 'fewer' : 'more'} words than that, and the three versions must all differ from each other and from the paragraph.`,
    'Each version must make the same point, fit back into the text in the same place, and stay one paragraph.',
    how,
  ].join('\n')
}

export function buildWordsPrompt(req: WordsRequest): string {
  const index = findWord(req)
  const marked = `${req.sentence.slice(0, index)}⟦${req.word}⟧${req.sentence.slice(index + req.word.length)}`
  return [
    'Here is the whole text, for context only:',
    '<text>',
    req.script,
    '</text>',
    '',
    'Here is the sentence with the target word marked in place:',
    '<sentence>',
    marked,
    '</sentence>',
    '',
    'Write exactly 6 alternatives for the marked word. Return only the replacement words or phrases.',
    "Each alternative must fit grammatically in that spot, keep the sentence's meaning close, and keep the author's voice.",
    'Use a single word or a phrase of at most 3 words. Leave out surrounding punctuation unless the original word had it.',
  ].join('\n')
}

export function buildTonePrompt(req: ToneRequest): string {
  return [
    'Here is the whole text, for context only:',
    '<text>',
    req.script,
    '</text>',
    '',
    'Rewrite only this sentence from it:',
    '<sentence>',
    req.sentence,
    '</sentence>',
    '',
    'Write four versions of the sentence, one for each step:',
    'Step -2 is colder. State the facts as plainly and impersonally as possible.',
    'Step -1 is cold. Be factual and detached, with no feelings.',
    'Step 1 is warm. Be personal and open, as if talking to a friend.',
    'Step 2 is warmer. Sound even more personal and open, as if talking to a close friend.',
    "Every version must stay in the author's voice, make the same point, and keep about the same length.",
    'Keep each version to one sentence. If the original is long, you may use two short sentences.',
  ].join('\n')
}

/** Checks the model's reply and returns exactly one usable version per stop, ordered by length. */
export function validateVariants(raw: unknown, req: VariantsRequest): Variant[] {
  const list = (raw as { variants?: unknown })?.variants
  if (!Array.isArray(list)) throw new Error('The reply had no versions.')
  const original = req.paragraph.trim()
  const originalWords = wordCount(original)
  const texts: string[] = []
  const dropped: string[] = []
  for (const v of list) {
    const text = typeof v?.text === 'string' ? v.text.replace(/\s+/g, ' ').trim() : ''
    if (!text || text.length > MAX_CHARS) {
      dropped.push('empty or too long')
      continue
    }
    if (text === original || texts.includes(text)) {
      dropped.push('a repeat')
      continue
    }
    // A "shorter" version must actually be shorter, and a "longer" one longer.
    const words = wordCount(text)
    if (req.direction === 'shorter' ? words >= originalWords : words <= originalWords) {
      dropped.push(`${words} words against the original's ${originalWords}`)
      continue
    }
    texts.push(text)
  }
  if (texts.length < 3) {
    const why = dropped.length ? ` Dropped: ${dropped.join('; ')}.` : ''
    throw new Error(`The reply had fewer than three distinct versions (${list.length} sent, ${texts.length} usable).${why}`)
  }
  // Stops must get steadily shorter (or longer), whatever order the model used.
  const sorted = texts
    .slice(0, 3)
    .sort((a, b) => (req.direction === 'shorter' ? wordCount(b) - wordCount(a) : wordCount(a) - wordCount(b)))
  return sorted.map((text, i) => ({ stop: (i + 1) as 1 | 2 | 3, text }))
}

export function validateWords(raw: unknown, req: WordsRequest): string[] {
  const list = (raw as { alternatives?: unknown })?.alternatives
  if (!Array.isArray(list)) throw new Error('The reply had too few alternatives.')
  const seen = new Set([req.word.trim().toLowerCase()])
  const alternatives: string[] = []
  for (const entry of list) {
    if (typeof entry !== 'string' || /[\r\n\u0085\u2028\u2029]/.test(entry)) continue
    const text = entry.trim()
    const lower = text.toLowerCase()
    if (!text || text.length > 40 || seen.has(lower)) continue
    seen.add(lower)
    alternatives.push(text)
    if (alternatives.length === 6) break
  }
  if (alternatives.length < 4) throw new Error('The reply had too few alternatives.')
  return alternatives
}

export function validateTones(raw: unknown, req: ToneRequest): Tone[] {
  const list = (raw as { tones?: unknown })?.tones
  if (!Array.isArray(list)) throw new Error('The reply was missing a tone.')
  const seen = new Set([req.sentence.replace(/\s+/g, ' ').trim()])
  const tones = new Map<Tone['step'], string>()
  for (const entry of list) {
    const step = TONE_STEPS.find((step) => step === entry?.step)
    if (step === undefined || tones.has(step) || typeof entry.text !== 'string') continue
    const text = entry.text.replace(/\s+/g, ' ').trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    tones.set(step, text)
  }
  return TONE_STEPS.map((step) => {
    const text = tones.get(step)
    if (!text) throw new Error('The reply was missing a tone.')
    return { step, text }
  })
}

type Runner = (prompt: string, schema: object, opts: RunOptions) => Promise<unknown>

/** Asks once more, saying what was wrong, when a reply can't be used. */
export async function generateVariants(req: VariantsRequest, opts: RunOptions, run: Runner = askCli): Promise<Variant[]> {
  const prompt = buildPrompt(req)
  try {
    return validateVariants(await run(prompt, VARIANTS_SCHEMA, opts), req)
  } catch (e) {
    if (opts.signal?.aborted || !(e instanceof Error) || !e.message.startsWith('The reply')) throw e
    const retry = `${prompt}\n\nYour last reply could not be used: ${e.message} Write all three versions again.`
    return validateVariants(await run(retry, VARIANTS_SCHEMA, opts), req)
  }
}

export async function generateWords(req: WordsRequest, opts: RunOptions): Promise<string[]> {
  return validateWords(await askCli(buildWordsPrompt(req), WORDS_SCHEMA, opts), req)
}

export async function generateTones(req: ToneRequest, opts: RunOptions): Promise<Tone[]> {
  return validateTones(await askCli(buildTonePrompt(req), TONE_SCHEMA, opts), req)
}
