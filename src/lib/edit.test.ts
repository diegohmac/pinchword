import { describe, expect, it } from 'vitest'
import { joinScript, loadDraft, saveDraft, splitScript, targetWords } from './doc'

describe('doc', () => {
  it('splits on blank lines and joins back', () => {
    const ps = splitScript('One.\nstill one.\n\n\nTwo.\r\n\r\nThree.')
    expect(ps.map((p) => p.text)).toEqual(['One. still one.', 'Two.', 'Three.'])
    expect(joinScript(ps)).toBe('One. still one.\n\nTwo.\n\nThree.')
    expect(new Set(ps.map((p) => p.id)).size).toBe(3)
  })
  it('asks for steadily shorter or longer word counts', () => {
    const text = Array.from({ length: 40 }, () => 'word').join(' ')
    expect(targetWords(text, 'shorter')).toEqual([34, 28, 22])
    expect(targetWords(text, 'longer')).toEqual([46, 52, 58])
  })
  it('saves and loads a draft, and rejects broken storage', () => {
    const mem = new Map<string, string>()
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
    saveDraft({ paragraphs: [{ id: 'a', text: 'Hi.' }], goalSeconds: 45, wpm: 162 }, storage)
    expect(loadDraft(storage)).toEqual({ paragraphs: [{ id: 'a', text: 'Hi.' }], goalSeconds: 45, wpm: 162 })
    mem.set([...mem.keys()][0]!, '{bad')
    expect(loadDraft(storage)).toBeNull()
  })
})
