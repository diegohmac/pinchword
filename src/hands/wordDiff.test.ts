import { describe, expect, it } from 'vitest'
import { wordDiff } from './wordDiff.ts'

const changed = (original: string, revised: string) => wordDiff(original, revised).map(({ start, end }) => revised.slice(start, end))

describe('wordDiff', () => {
  it('finds no changes for the original or for spacing alone', () => {
    expect(wordDiff('It still works.', 'It still works.')).toEqual([])
    expect(wordDiff('It still works.', '  It\tstill  works. ')).toEqual([])
  })

  it('marks insertions and substitutions together without marking words just because they moved', () => {
    const original = 'My old phone still worked, and I liked it.'
    const revised = 'Honestly, my old phone still did everything I cared about, and I loved it.'
    expect(changed(original, revised)).toEqual(['Honestly, my', 'did everything I cared about,', 'loved'])
  })

  it('has nothing to mark when the only change deletes words', () => {
    expect(wordDiff('It really still works.', 'It works.')).toEqual([])
    expect(wordDiff('One word.', '')).toEqual([])
  })

  it('uses a longest subsequence even when words repeat', () => {
    expect(changed('I know you know me', 'I know I know you know me')).toEqual(['I know'])
    expect(changed('a b c d', 'd a b c')).toEqual(['d'])
  })

  it('returns offsets that preserve the revision’s spaces and punctuation', () => {
    expect(wordDiff('', '  One\t two!  ')).toEqual([{ start: 2, end: 11 }])
    expect(changed('It works.', 'It works!')).toEqual(['works!'])
  })
})
