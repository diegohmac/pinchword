import { describe, expect, it } from 'vitest'
import { isOriginal, optionOrder, previewFor, replacementFor, wordOptionOrder, type Focus } from './focusModel.ts'

const source = 'One cat. It naps.'
const word: Focus = {
  unit: { kind: 'word', pid: 'p1', range: { start: 4, end: 7 } },
  source,
  status: 'ready',
  requestId: 1,
  readyAt: 100,
  alts: ['dog', 'bird'],
  tones: [],
  shorter: [],
  longer: [],
  sel: -1,
}
const sentence: Focus = {
  ...word,
  unit: { ...word.unit, kind: 'sentence', range: { start: 9, end: source.length } },
  alts: [],
  tones: [{ step: 2, text: 'It snoozes.' }, { step: -1, text: 'It sleeps.' }],
  sel: 0,
}
const paragraph: Focus = {
  ...word,
  unit: { ...word.unit, kind: 'paragraph', range: { start: 0, end: source.length } },
  alts: [],
  shorter: [{ stop: 1, text: 'A cat naps.' }, { stop: 2, text: 'Cat naps.' }],
  longer: [{ stop: 1, text: 'One cat. It naps soundly.' }],
  sel: 0,
}

describe('isOriginal', () => {
  it('uses a negative selection for words and zero for sentences and paragraphs', () => {
    expect(isOriginal(word, -1)).toBe(true)
    expect(isOriginal(word, 0)).toBe(false)
    expect(isOriginal(sentence, -1)).toBe(false)
    expect(isOriginal(sentence, 0)).toBe(true)
    expect(isOriginal(paragraph, 0)).toBe(true)
    expect(isOriginal(paragraph, 1)).toBe(false)
  })
})

describe('replacementFor and previewFor', () => {
  it('replaces only the selected word', () => {
    expect(replacementFor(word, 1)).toBe('bird')
    expect(previewFor(word, 1)).toBe('One bird. It naps.')
  })

  it('uses the requested tone step and leaves surrounding sentences intact', () => {
    expect(replacementFor(sentence, -1)).toBe('It sleeps.')
    expect(previewFor(sentence, 2)).toBe('One cat. It snoozes.')
  })

  it('uses signed stops to replace the entire paragraph', () => {
    expect(replacementFor(paragraph, -2)).toBe('Cat naps.')
    expect(previewFor(paragraph, -1)).toBe('A cat naps.')
    expect(previewFor(paragraph, 1)).toBe('One cat. It naps soundly.')
  })

  it('keeps the source for original or unavailable selections', () => {
    expect(replacementFor(word, -1)).toBeNull()
    expect(previewFor(word, 2)).toBe(source)
    expect(previewFor(sentence, 1)).toBe(source)
    expect(previewFor(paragraph, -3)).toBe(source)
    expect(previewFor(paragraph, 0)).toBe(source)
  })

  it('keeps the source while choices load or when a request fails', () => {
    expect(replacementFor({ ...word, status: 'loading' }, 0)).toBeNull()
    expect(previewFor({ ...paragraph, status: 'failed' }, 1)).toBe(source)
  })
})

describe('wordOptionOrder', () => {
  it('keeps the original between the two halves without renumbering alternatives', () => {
    expect(wordOptionOrder(4)).toEqual([0, 1, -1, 2, 3])
    expect(wordOptionOrder(5)).toEqual([0, 1, -1, 2, 3, 4])
    expect(wordOptionOrder(6)).toEqual([0, 1, 2, -1, 3, 4, 5])
  })
})

describe('optionOrder', () => {
  it('orders only the available length stops around the original', () => {
    expect(optionOrder(paragraph)).toEqual([-2, -1, 0, 1])
    expect(optionOrder({ ...paragraph, shorter: [] })).toEqual([0, 1])
  })
})
