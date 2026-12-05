import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WPM,
  formatClock,
  numberWordCount,
  paceFromRead,
  paragraphSeconds,
  pauseSeconds,
  scriptSeconds,
  spokenWordCount,
} from './duration'

describe('numberWordCount', () => {
  it.each([
    [0, 1], [7, 1], [20, 1], [21, 2], [40, 1], [100, 2], [125, 4], [1000, 2], [1500, 4], [2026, 4], [1_000_000, 2],
  ])('%i takes %i words', (n, words) => expect(numberWordCount(n)).toBe(words))
})

describe('spokenWordCount', () => {
  it('counts plain words and ignores punctuation', () => {
    expect(spokenWordCount('I posted every single day, for a year.')).toBe(8)
  })
  it('expands money, percentages and decimals', () => {
    expect(spokenWordCount('$12')).toBe(2) // twelve dollars
    expect(spokenWordCount('50%')).toBe(2) // fifty percent
    expect(spokenWordCount('3.5')).toBe(3) // three point five
    expect(spokenWordCount('10k')).toBe(2) // ten thousand
  })
  it('counts symbols and spoken abbreviations', () => {
    expect(spokenWordCount('you & me')).toBe(3)
    expect(spokenWordCount('tools, e.g. lists')).toBe(4)
  })
  it('skips emoji and bare punctuation', () => {
    expect(spokenWordCount('nice 🔥 — really')).toBe(2)
  })
})

describe('pauses', () => {
  it('adds sentence and clause pauses but not after the last sentence', () => {
    expect(pauseSeconds('One. Two, three. Four.')).toBeCloseTo(0.25 + 0.1 + 0.25)
  })
  it('does not treat Dr. as a sentence end', () => {
    expect(pauseSeconds('Ask Dr. Lee today.')).toBe(0)
  })
})

describe('estimates', () => {
  it('uses words over pace plus pauses', () => {
    const p = 'one two three four five six seven eight nine ten'
    expect(paragraphSeconds(p, 150)).toBeCloseTo(4)
  })
  it('adds a pause between paragraphs and ignores empty ones', () => {
    const a = 'one two three'
    expect(scriptSeconds([a, '', a], 60)).toBeCloseTo(6 + 0.4)
  })
  it('estimates the sample script at about a minute at the default pace', () => {
    const script = [
      "I posted every single day for a year. My views went up. My ideas got worse. And by month eight I couldn't tell you what my channel was even about anymore.",
      "So here's what I changed. I stopped asking what I could post today and started asking what I actually wanted to say this month. That one question cut my output in half, and honestly it was the scariest thing I've done since I started this channel.",
      'Three things happened. My videos got longer to make but shorter to watch. My comments turned into real conversations instead of fire emojis. And for the first time in a long time, I was excited to hit record.',
      "If you're burning out on daily posting, try one month of posting less. Tell me how it goes in the comments, and follow if you want to see what month two looks like.",
    ]
    const s = scriptSeconds(script, DEFAULT_WPM)
    expect(s).toBeGreaterThan(58)
    expect(s).toBeLessThan(70)
  })
})

describe('paceFromRead', () => {
  const paragraphs = ['one two three four five six seven eight nine ten']
  it('recovers the pace of a read', () => {
    expect(paceFromRead(paragraphs, 4)).toBe(150)
  })
  it('rejects reads that are empty, too short or implausible', () => {
    expect(paceFromRead([''], 10)).toBeNull()
    expect(paceFromRead(paragraphs, 0)).toBeNull()
    expect(paceFromRead(paragraphs, 0.5)).toBeNull() // 1200 wpm
    expect(paceFromRead(paragraphs, 60)).toBeNull() // 10 wpm
  })
})

describe('formatClock', () => {
  it.each([[62, '1:02'], [45, '0:45'], [59.6, '1:00'], [-3, '0:00']])('%d -> %s', (s, out) =>
    expect(formatClock(s)).toBe(out),
  )
})
