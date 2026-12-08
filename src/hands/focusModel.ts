import type { Tone } from '../../server/rewrite.ts'
import type { Variant } from '../lib/edit.ts'
import { replaceRange, type Range } from '../lib/segment.ts'

export type Kind = 'word' | 'sentence' | 'paragraph'
export type Unit = { kind: Kind; pid: string; range: Range }
export type Focus = {
  unit: Unit
  source: string // the paragraph's text when it was focused
  status: 'loading' | 'ready' | 'failed'
  requestId: number
  readyAt: number | null
  alts: string[]
  tones: Tone[]
  shorter: Variant[]
  longer: Variant[]
  // word: -1 for the original, otherwise the pick; sentence: -2..2; paragraph: -3..3, negative is shorter
  sel: number
}

export const isOriginal = (f: Focus, sel: number) => (f.unit.kind === 'word' ? sel < 0 : sel === 0)

export const TONE_STOPS = [-2, -1, 0, 1, 2] as const
export const TONE_LABELS: Record<number, string> = { [-2]: 'Colder', [-1]: 'Cold', 0: 'Original', 1: 'Warm', 2: 'Warmer' }

export function wordOptionOrder(alternatives: number): number[] {
  const middle = Math.floor(alternatives / 2)
  return Array.from({ length: alternatives + 1 }, (_, index) =>
    index === middle ? -1 : index < middle ? index : index - 1,
  )
}

export function optionOrder(f: Focus): readonly number[] {
  if (f.unit.kind === 'word') return wordOptionOrder(f.alts.length)
  if (f.unit.kind === 'sentence') return TONE_STOPS
  return [
    ...f.shorter.map(variant => -variant.stop).sort((a, b) => a - b),
    0,
    ...f.longer.map(variant => variant.stop).sort((a, b) => a - b),
  ]
}

/** The replacement for the focused unit at a selection, or null for the original. */
export function replacementFor(f: Focus, sel: number): string | null {
  if (f.status !== 'ready' || isOriginal(f, sel)) return null
  if (f.unit.kind === 'word') return f.alts[sel] ?? null
  if (f.unit.kind === 'sentence') return f.tones.find((t) => t.step === sel)?.text ?? null
  const list = sel < 0 ? f.shorter : f.longer
  return list.find((v) => v.stop === Math.abs(sel))?.text ?? null
}

/** The focused paragraph's text with the selection in place. */
export function previewFor(f: Focus, sel: number): string {
  const r = replacementFor(f, sel)
  if (r === null) return f.source
  return f.unit.kind === 'paragraph' ? r : replaceRange(f.source, f.unit.range, r)
}
