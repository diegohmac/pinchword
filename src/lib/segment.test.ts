import { describe, expect, it } from 'vitest'
import { occurrenceIn, replaceRange, segment } from './segment'

const slice = (text: string, r: { start: number; end: number }) => text.slice(r.start, r.end)

describe('segment', () => {
  const text = 'I used to replace my phone. "That\'s a trip to Japan!" And it\'s well-known, right? No end'
  const { sentences, words } = segment(text)

  it('splits sentences at closing punctuation, keeping closing quotes', () => {
    expect(sentences.map((s) => slice(text, s))).toEqual([
      'I used to replace my phone.',
      '"That\'s a trip to Japan!"',
      "And it's well-known, right?",
      'No end',
    ])
  })

  it('keeps apostrophes and inner hyphens inside words, and leaves punctuation out', () => {
    expect(words.map((w) => slice(text, w))).toContain("That's")
    expect(words.map((w) => slice(text, w))).toContain('well-known')
    expect(words.map((w) => slice(text, w))).toContain('phone')
  })

  it('knows which sentence each word is in', () => {
    const japan = words.find((w) => slice(text, w) === 'Japan')!
    expect(japan.sentence).toBe(1)
    expect(words.at(-1)!.sentence).toBe(3)
  })

  it('handles empty text, and keeps decimals inside a sentence', () => {
    expect(segment('')).toEqual({ sentences: [], words: [] })
    const t = 'It costs 4.5 dollars. Fine.'
    expect(segment(t).sentences.map((s) => slice(t, s))).toEqual(['It costs 4.5 dollars.', 'Fine.'])
  })
})

describe('replaceRange', () => {
  it('swaps only the range', () => {
    expect(replaceRange('the old one look basically broken', { start: 17, end: 26 }, 'practically')).toBe(
      'the old one look practically broken',
    )
  })
})

describe('occurrenceIn', () => {
  it('counts earlier whole word matches the way the server does', () => {
    const s = 'that is that, and that-thing'
    expect(occurrenceIn(s, 'that', 0)).toBe(0)
    expect(occurrenceIn(s, 'that', 8)).toBe(1)
    // "that-thing" is one word here, but the server's whole word match still sees "that" in it.
    expect(occurrenceIn(s, 'that', 18)).toBe(2)
  })
})
