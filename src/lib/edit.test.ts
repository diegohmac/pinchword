import { describe, expect, it } from 'vitest'
import { joinScript, loadDraft, saveDraft, scriptTitle, splitScript, targetWords } from './doc'
import { canUndo, editReducer, idle, keepable, previewText, type EditState, type Variant } from './edit'

const variants: Variant[] = [
  { stop: 1, text: 'a bit shorter' },
  { stop: 2, text: 'shorter' },
  { stop: 3, text: 'short' },
]
const open = (requestId = 1, revision = 5): EditState =>
  editReducer(idle, { type: 'open', paragraphId: 'p1', direction: 'shorter', sourceText: 'original text', revision, requestId })

describe('editReducer', () => {
  it('opens in loading at the original stop, and the stop moves before versions arrive', () => {
    let s = open()
    expect(s.status).toBe('loading')
    s = editReducer(s, { type: 'move', stop: 2 })
    expect(s.status === 'loading' && s.stop).toBe(2)
    s = editReducer(s, { type: 'received', requestId: 1, variants })
    expect(s.status).toBe('ready')
    expect(previewText(s)).toBe('shorter')
  })

  it('ignores replies for another request and replies after close', () => {
    let s = open(2)
    s = editReducer(s, { type: 'received', requestId: 1, variants })
    expect(s.status).toBe('loading')
    s = editReducer(s, { type: 'close' })
    s = editReducer(s, { type: 'received', requestId: 2, variants })
    expect(s.status).toBe('idle')
    s = editReducer(s, { type: 'failed', requestId: 2, error: 'x' })
    expect(s.status).toBe('idle')
  })

  it('goes stale on any change to the script while loading or previewing', () => {
    let s = editReducer(open(), { type: 'docChanged', revision: 6 })
    expect(s.status).toBe('stale')
    s = editReducer(open(), { type: 'received', requestId: 1, variants })
    s = editReducer(s, { type: 'docChanged', revision: 6 })
    expect(s.status).toBe('stale')
    expect(previewText(s)).toBeNull()
  })

  it('does not go stale for the same revision', () => {
    const s = editReducer(open(), { type: 'docChanged', revision: 5 })
    expect(s.status).toBe('loading')
  })

  it('records failures for the current request only', () => {
    const s = editReducer(open(), { type: 'failed', requestId: 1, error: 'boom' })
    expect(s.status).toBe('failed')
  })

  it('shows the original while toggled', () => {
    let s = editReducer(open(), { type: 'received', requestId: 1, variants })
    s = editReducer(s, { type: 'move', stop: 1 })
    s = editReducer(s, { type: 'toggleOriginal' })
    expect(previewText(s)).toBeNull()
    s = editReducer(s, { type: 'toggleOriginal' })
    expect(previewText(s)).toBe('a bit shorter')
  })
})

describe('keepable', () => {
  const ready = editReducer(editReducer(open(), { type: 'received', requestId: 1, variants }), { type: 'move', stop: 3 })
  it('returns the chosen version when nothing changed', () => {
    expect(keepable(ready, 'original text', 5)).toBe('short')
  })
  it('refuses at the original stop, after a revision change, or if the paragraph text differs', () => {
    expect(keepable(editReducer(ready, { type: 'move', stop: 0 }), 'original text', 5)).toBeNull()
    expect(keepable(ready, 'original text', 6)).toBeNull()
    expect(keepable(ready, 'edited text', 5)).toBeNull()
    expect(keepable(open(), 'original text', 5)).toBeNull()
  })
})

describe('canUndo', () => {
  const entry = { paragraphId: 'p1', before: 'long', after: 'short', deltaSeconds: -3, direction: 'shorter' as const }
  it('only undoes while the paragraph still reads as the kept text', () => {
    expect(canUndo(entry, 'short')).toBe(true)
    expect(canUndo(entry, 'short, then typed')).toBe(false)
    expect(canUndo(undefined, 'short')).toBe(false)
  })
})

describe('doc', () => {
  it('splits on blank lines and joins back', () => {
    const ps = splitScript('One.\nstill one.\n\n\nTwo.\r\n\r\nThree.')
    expect(ps.map((p) => p.text)).toEqual(['One. still one.', 'Two.', 'Three.'])
    expect(joinScript(ps)).toBe('One. still one.\n\nTwo.\n\nThree.')
    expect(new Set(ps.map((p) => p.id)).size).toBe(3)
  })
  it('titles a script from its first sentence', () => {
    expect(scriptTitle(splitScript('Why I stopped posting every day. More here.'))).toBe('Why I stopped posting every day')
    expect(scriptTitle([])).toBe('Untitled script')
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
