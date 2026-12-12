// Splits a paragraph into sentences and words, as character ranges into the paragraph's text,
// so the hands mode can highlight, focus and replace one unit without touching the rest.

export type Range = { start: number; end: number }
export type WordRange = Range & { sentence: number }
export type Segments = { sentences: Range[]; words: WordRange[] }

// A word is letters or digits, with inner apostrophes or hyphens ("don't", "well-known").
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu
// A sentence runs to closing punctuation (and any closing quotes or brackets) followed by a space
// or the end, so "4.5" and "U.S." stay inside it.
const SENTENCE = /[\s\S]*?(?:[.!?]+["'”’)\]]*(?=\s|$)|$)/g

export function segment(text: string): Segments {
  const sentences: Range[] = []
  for (const m of text.matchAll(SENTENCE)) {
    let start = m.index
    let end = start + m[0].length
    while (start < end && /\s/.test(text[start]!)) start++
    while (end > start && /\s/.test(text[end - 1]!)) end--
    if (end > start) sentences.push({ start, end })
  }
  const words: WordRange[] = []
  for (const m of text.matchAll(WORD)) {
    const start = m.index
    const sentence = Math.max(0, sentences.findIndex((s) => start >= s.start && start < s.end))
    words.push({ start, end: start + m[0].length, sentence })
  }
  return { sentences, words }
}

/** Replaces one range of a paragraph's text. */
export function replaceRange(text: string, range: Range, replacement: string): string {
  return text.slice(0, range.start) + replacement + text.slice(range.end)
}

/**
 * Which occurrence of `word` this is in its sentence, counted the way the server finds it:
 * whole word matches, case sensitive, from zero.
 */
export function occurrenceIn(sentence: string, word: string, offsetInSentence: number): number {
  const literal = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])${literal}(?![\\p{L}\\p{M}\\p{N}_])`, 'gu')
  let n = 0
  for (const m of sentence.matchAll(re)) {
    if (m.index >= offsetInSentence) break
    n++
  }
  return n
}
