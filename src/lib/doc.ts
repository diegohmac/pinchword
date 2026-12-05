// The script as a list of paragraphs, saved in this browser only.
import { DEFAULT_WPM, spokenWordCount } from './duration.ts'

export type Paragraph = { id: string; text: string }
export type Draft = { paragraphs: Paragraph[]; goalSeconds: number; wpm: number }

const STORAGE_KEY = 'gesture-writing:draft:v1'
let nextId = 0
export const newId = () => `p${Date.now().toString(36)}${(nextId++).toString(36)}`

export function splitScript(text: string): Paragraph[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((t) => t.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
    .map((t) => ({ id: newId(), text: t }))
}

export const joinScript = (paragraphs: Paragraph[]) => paragraphs.map((p) => p.text.trim()).filter(Boolean).join('\n\n')

/** A short title from the script's first sentence. */
export function scriptTitle(paragraphs: Paragraph[]): string {
  const first = paragraphs.find((p) => p.text.trim())?.text.trim() ?? ''
  const sentence = first.split(/(?<=[.!?])\s/)[0] ?? ''
  const clean = sentence.replace(/[.!?]+$/, '')
  if (!clean) return 'Untitled script'
  return clean.length > 48 ? `${clean.slice(0, 47).replace(/\s+\S*$/, '')}…` : clean
}

export type Direction = 'shorter' | 'longer'
export const STOP_FACTORS: Record<Direction, [number, number, number]> = {
  shorter: [0.85, 0.7, 0.55],
  longer: [1.15, 1.3, 1.45],
}

/** Word counts to ask the model for at stops 1 to 3. */
export function targetWords(text: string, direction: Direction): [number, number, number] {
  const words = Math.max(1, spokenWordCount(text))
  const [a, b, c] = STOP_FACTORS[direction]
  return [a, b, c].map((f) => Math.max(1, Math.round(words * f))) as [number, number, number]
}

export function loadDraft(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Draft | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    if (!raw) return null
    const d = JSON.parse(raw) as Partial<Draft>
    if (!Array.isArray(d.paragraphs) || !d.paragraphs.every((p) => typeof p?.id === 'string' && typeof p?.text === 'string')) {
      return null
    }
    return {
      paragraphs: d.paragraphs,
      goalSeconds: typeof d.goalSeconds === 'number' && d.goalSeconds > 0 ? d.goalSeconds : 45,
      wpm: typeof d.wpm === 'number' && d.wpm > 0 ? d.wpm : DEFAULT_WPM,
    }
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
