// The writer's text, kept exactly as typed and saved on this computer only. Paragraphs are read
// from it on the fly: runs of non-blank lines, separated by one or more blank lines.

export type Paragraph = { id: string; text: string; start: number }
export type Draft = { text: string }

const STORAGE_KEY = 'gestiq:draft:v1'
/** Where the text was kept before the app was named Gestiq, read once so it isn't lost. */
const OLD_STORAGE_KEY = 'gesture-writing:draft:v1'

/** The paragraphs in `text`, with their offsets. Ids follow position, so they hold while nothing above changes. */
export function paragraphsOf(text: string): Paragraph[] {
  const out: Paragraph[] = []
  for (const m of text.matchAll(/[^\n]*\S[^\n]*(?:\n[^\n]*\S[^\n]*)*/g)) out.push({ id: `p${out.length}`, text: m[0], start: m.index })
  return out
}

/** `text` with paragraph `id` replaced, or null when that paragraph no longer reads `before`. */
export function replaceParagraph(text: string, id: string, before: string, after: string): string | null {
  const p = paragraphsOf(text).find((x) => x.id === id)
  if (!p || p.text !== before) return null
  return text.slice(0, p.start) + after + text.slice(p.start + before.length)
}

/** Words as a writer counts them: anything with a letter or digit between spaces. */
export function wordCount(text: string): number {
  let n = 0
  for (const token of text.split(/\s+/)) if (/[\p{L}\p{N}]/u.test(token)) n++
  return n
}

export type Direction = 'shorter' | 'longer'
const STOP_FACTORS: Record<Direction, [number, number, number]> = {
  shorter: [0.85, 0.7, 0.55],
  longer: [1.15, 1.3, 1.45],
}

/** Word counts to ask the model for at stops 1 to 3. */
export function targetWords(text: string, direction: Direction): [number, number, number] {
  const words = Math.max(1, wordCount(text))
  const [a, b, c] = STOP_FACTORS[direction]
  return [a, b, c].map((f) => Math.max(1, Math.round(words * f))) as [number, number, number]
}

export function loadDraft(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Draft | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY) ?? storage?.getItem(OLD_STORAGE_KEY)
    if (!raw) return null
    const d = JSON.parse(raw) as { text?: unknown; paragraphs?: unknown }
    if (typeof d.text === 'string') return { text: d.text }
    // Drafts saved before the text was kept whole: a list of paragraphs.
    if (Array.isArray(d.paragraphs) && d.paragraphs.every((p) => typeof (p as { text?: unknown })?.text === 'string')) {
      return { text: (d.paragraphs as { text: string }[]).map((p) => p.text.trim()).filter(Boolean).join('\n\n') }
    }
    return null
  } catch {
    return null
  }
}

export function saveDraft(draft: Draft, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(draft))
  } catch {
    // Storage full or blocked: the draft still lives in memory for this session.
  }
}
