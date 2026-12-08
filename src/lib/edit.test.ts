import { describe, expect, it } from 'vitest'
import { loadDraft, paragraphsOf, replaceParagraph, saveDraft, targetWords, wordCount } from './doc'

describe('doc', () => {
  it('reads paragraphs between blank lines, keeping offsets and inner line breaks', () => {
    const text = '  One.\nstill one.\n\n \n\nTwo.\n\nThree.\n'
    const ps = paragraphsOf(text)
    expect(ps.map((p) => p.text)).toEqual(['  One.\nstill one.', 'Two.', 'Three.'])
    expect(ps.map((p) => text.slice(p.start, p.start + p.text.length))).toEqual(ps.map((p) => p.text))
    expect(ps.map((p) => p.id)).toEqual(['p0', 'p1', 'p2'])
    expect(paragraphsOf(' \n\n')).toEqual([])
  })
  it('replaces one paragraph in place, only if it still reads the same', () => {
    const text = 'One.\n\nTwo.\n\nThree.'
    expect(replaceParagraph(text, 'p1', 'Two.', 'Two, longer.')).toBe('One.\n\nTwo, longer.\n\nThree.')
    expect(replaceParagraph(text, 'p1', 'Changed.', 'x')).toBeNull()
    expect(replaceParagraph(text, 'p9', 'Two.', 'x')).toBeNull()
  })
  it('counts words with a letter or digit', () => {
    expect(wordCount('')).toBe(0)
    expect(wordCount(' It cost $5 — 10% off, e.g. today. ')).toBe(7)
  })
  it('asks for steadily shorter or longer word counts', () => {
    const text = Array.from({ length: 40 }, () => 'word').join(' ')
    expect(targetWords(text, 'shorter')).toEqual([34, 28, 22])
    expect(targetWords(text, 'longer')).toEqual([46, 52, 58])
  })
  it('saves and loads a draft, reads old paragraph drafts, and rejects broken storage', () => {
    const mem = new Map<string, string>()
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
    saveDraft({ text: 'Hi.\n\nThere.' }, storage)
    expect(loadDraft(storage)).toEqual({ text: 'Hi.\n\nThere.' })
    const key = [...mem.keys()][0]!
    mem.set(key, JSON.stringify({ paragraphs: [{ id: 'a', text: 'Hi.' }, { id: 'b', text: ' There. ' }], goalSeconds: 45 }))
    expect(loadDraft(storage)).toEqual({ text: 'Hi.\n\nThere.' })
    mem.set(key, '{bad')
    expect(loadDraft(storage)).toBeNull()
  })
  it('loads a draft saved before the rename to Gestiq', () => {
    const mem = new Map([['gesture-writing:draft:v1', JSON.stringify({ text: 'Old.' })]])
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
    expect(loadDraft(storage)).toEqual({ text: 'Old.' })
    saveDraft({ text: 'New.' }, storage)
    expect(mem.get('gestiq:draft:v1')).toBe(JSON.stringify({ text: 'New.' }))
    expect(loadDraft(storage)).toEqual({ text: 'New.' })
  })
})
