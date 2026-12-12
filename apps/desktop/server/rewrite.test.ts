import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildPrompt, buildTonePrompt, buildWordsPrompt, parseRequest, parseToneRequest, parseWordsRequest,
  defaultSettings, generateVariants, validateTones, validateVariants, validateWords, type VariantsRequest,
} from './rewrite'

const req: VariantsRequest = {
  script: 'Hook line.\n\nThe paragraph we edit has quite a few words in it.\n\nOutro.',
  paragraph: 'The paragraph we edit has quite a few words in it.',
  direction: 'shorter',
  targets: [
    { stop: 1, words: 9 },
    { stop: 2, words: 7 },
    { stop: 3, words: 5 },
  ],
}

describe('parseRequest', () => {
  it('accepts a well formed request and renumbers stops', () => {
    expect(parseRequest({ ...req, targets: [{ words: 9 }, { words: 7 }, { words: 5 }] }).targets.map((t) => t.stop)).toEqual([1, 2, 3])
  })
  it.each([
    [{ ...req, direction: 'sideways' }],
    [{ ...req, paragraph: '   ' }],
    [{ ...req, targets: [] }],
    [{ ...req, targets: [{ words: -1 }, { words: 2 }, { words: 3 }] }],
    [{ ...req, script: 'x'.repeat(20_001) }],
    [null],
  ])('rejects %#', (body) => expect(() => parseRequest(body)).toThrow())
})

describe('buildPrompt', () => {
  it('includes the whole text, the paragraph, and each target', () => {
    const p = buildPrompt(req)
    expect(p).toContain('<text>\nHook line.')
    expect(p).toContain('<paragraph>\nThe paragraph we edit')
    expect(p).toContain('stop 1: about 9 words; stop 2: about 7 words; stop 3: about 5 words')
    expect(p).toContain('three shorter versions')
  })
  it('states the word count every version must stay under', () => {
    expect(buildPrompt(req)).toMatch(/The paragraph has \d+ words\. Every version must have fewer words than that/)
    expect(buildPrompt({ ...req, direction: 'longer' })).toContain('must have more words than that')
  })
})

describe('generateVariants', () => {
  const good = { variants: [{ stop: 1, text: 'Short one.' }, { stop: 2, text: 'A medium one here.' }, { stop: 3, text: 'Tiny.' }] }
  const bad = { variants: [{ stop: 1, text: req.paragraph }, { stop: 2, text: 'Short one.' }, { stop: 3, text: 'Short one.' }] }
  const opts = { settings: { cli: 'claude' as const, model: 'claude-haiku-5-5', effort: 'low' as const, fast: false } }
  it('asks once more, saying what was wrong, when a reply has too few usable versions', async () => {
    const prompts: string[] = []
    const replies = [bad, good]
    const out = await generateVariants(req, opts, async (prompt) => {
      prompts.push(prompt)
      return replies.shift()
    })
    expect(out).toHaveLength(3)
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('Your last reply could not be used: The reply had fewer than three distinct versions (3 sent, 1 usable). Dropped: a repeat; a repeat.')
  })
  it('gives up after the second bad reply, and never retries a failed CLI', async () => {
    let calls = 0
    await expect(generateVariants(req, opts, async () => (calls++, bad))).rejects.toThrow(/fewer than three/)
    expect(calls).toBe(2)
    calls = 0
    await expect(generateVariants(req, opts, async () => { calls++; throw new Error('claude exited with code 1') })).rejects.toThrow(/exited/)
    expect(calls).toBe(1)
  })
})

describe('validateVariants', () => {
  it('orders versions from least to most changed regardless of reply order', () => {
    const out = validateVariants(
      { variants: [{ stop: 1, text: 'Short one.' }, { stop: 2, text: 'A medium length one here.' }, { stop: 3, text: 'The longest of the three versions here.' }] },
      req,
    )
    expect(out.map((v) => v.stop)).toEqual([1, 2, 3])
    expect(out[0]!.text).toBe('The longest of the three versions here.')
    expect(out[2]!.text).toBe('Short one.')
  })
  it('orders longer versions from shortest to longest', () => {
    const out = validateVariants(
      { variants: [{ stop: 1, text: 'c '.repeat(30) }, { stop: 2, text: 'a '.repeat(12) }, { stop: 3, text: 'b '.repeat(20) }] },
      { ...req, direction: 'longer' },
    )
    expect(out.map((v) => v.text.split(' ').length)).toEqual([12, 20, 30])
  })
  it('collapses line breaks and drops empty, duplicate and unchanged versions', () => {
    expect(() =>
      validateVariants({ variants: [{ stop: 1, text: 'x' }, { stop: 2, text: ' x ' }, { stop: 3, text: req.paragraph }] }, req),
    ).toThrow(/fewer than three/)
    const out = validateVariants({ variants: [{ stop: 1, text: 'a\nb' }, { stop: 2, text: 'c' }, { stop: 3, text: 'd e f' }] }, req)
    expect(out.map((v) => v.text)).toContain('a b')
  })
  it('drops versions that go the wrong way', () => {
    const longer = 'The paragraph we edit has quite a few words in it, and then some more words.'
    expect(() =>
      validateVariants({ variants: [{ stop: 1, text: longer }, { stop: 2, text: longer + ' Yes.' }, { stop: 3, text: 'Short.' }] }, req),
    ).toThrow(/fewer than three distinct versions \(3 sent, 1 usable\)\. Dropped: \d+ words against the original's \d+; \d+ words against the original's \d+\./)
  })
  it('rejects replies without a list', () => {
    expect(() => validateVariants({}, req)).toThrow()
    expect(() => validateVariants('nope', req)).toThrow()
  })
})

const wordsReq = {
  script: 'Hook line. Somehow, some people like some change. Outro.',
  sentence: 'Somehow, some people like some change.',
  word: 'some',
  occurrence: 1,
}
const toneReq = { script: 'Hook line. This change is hard. Outro.', sentence: 'This change is hard.' }

describe('parseWordsRequest', () => {
  it('accepts a word that occurs at the requested position', () => {
    expect(parseWordsRequest(wordsReq)).toEqual(wordsReq)
    expect(parseWordsRequest({ ...wordsReq, occurrence: 0 }).occurrence).toBe(0)
  })
  it.each([-1, 0.5, '1', undefined])('rejects a word position of %s', (occurrence) => {
    expect(() => parseWordsRequest({ ...wordsReq, occurrence })).toThrow(/whole number starting at zero/)
  })
  it('only counts whole occurrences of the word', () => {
    expect(() => parseWordsRequest({ ...wordsReq, sentence: 'Somehow, some people like something.' })).toThrow(/could not be found/)
    expect(() => parseWordsRequest({ ...wordsReq, word: 'other' })).toThrow(/could not be found/)
  })
  it('requires a nonempty word at most 60 characters long', () => {
    const word = 'a'.repeat(60)
    expect(parseWordsRequest({ ...wordsReq, word, sentence: word, occurrence: 0 }).word).toBe(word)
    expect(() => parseWordsRequest({ ...wordsReq, word: ' ' })).toThrow('Missing word.')
    expect(() => parseWordsRequest({ ...wordsReq, word: `${word}a` })).toThrow(/word is too long/)
  })
})

describe('buildWordsPrompt', () => {
  it('includes the text and marks only the requested word in the sentence', () => {
    const prompt = buildWordsPrompt(wordsReq)
    expect(prompt).toContain(`<text>\n${wordsReq.script}\n</text>`)
    expect(prompt).toContain('<sentence>\nSomehow, some people like ⟦some⟧ change.\n</sentence>')
    expect(prompt).toContain('exactly 6 alternatives')
    expect(prompt).toContain('at most 3 words')
  })
  it('matches punctuation in the target literally', () => {
    const request = parseWordsRequest({ ...wordsReq, sentence: 'Some? Yes, some.', word: 'some.', occurrence: 0 })
    expect(buildWordsPrompt(request)).toContain('Some? Yes, ⟦some.⟧')
  })
})

describe('validateWords', () => {
  it('trims and keeps four distinct alternatives after dropping unusable entries', () => {
    const alternatives = ['  a little ', ' SOME ', '', '   ', null, 'a LITTLE', 'a\nbit of', 'a touch of\n', 'x'.repeat(41), 'a bit of', 'a few', 'enough']
    expect(validateWords({ alternatives }, wordsReq)).toEqual(['a little', 'a bit of', 'a few', 'enough'])
  })
  it('returns at most six alternatives', () => {
    const alternatives = ['one', 'two', 'three', 'four', 'five', 'six', 'seven']
    expect(validateWords({ alternatives }, wordsReq)).toEqual(alternatives.slice(0, 6))
  })
  it('rejects replies with fewer than four usable alternatives', () => {
    expect(() => validateWords({ alternatives: ['one', 'two', 'three', 'ONE'] }, wordsReq)).toThrow('The reply had too few alternatives.')
    expect(() => validateWords({}, wordsReq)).toThrow('The reply had too few alternatives.')
  })
})

describe('parseToneRequest', () => {
  it('accepts the script and sentence up to the size limit', () => {
    const text = 'x'.repeat(20_000)
    expect(parseToneRequest({ script: text, sentence: text })).toEqual({ script: text, sentence: text })
  })
  it.each([
    [null, 'Missing text or sentence.'],
    [{ ...toneReq, script: undefined }, 'Missing text or sentence.'],
    [{ ...toneReq, sentence: '   ' }, 'The sentence is empty.'],
    [{ ...toneReq, script: 'x'.repeat(20_001) }, 'The text is too long for this demo.'],
    [{ ...toneReq, sentence: 'x'.repeat(20_001) }, 'The sentence is too long for this demo.'],
  ])('rejects %#', (body, error) => {
    expect(() => parseToneRequest(body)).toThrow(error)
    expect(() => parseWordsRequest(body && { ...wordsReq, ...body })).toThrow(error)
  })
})

describe('buildTonePrompt', () => {
  it('includes the text and sentence and describes the four steps', () => {
    const prompt = buildTonePrompt(toneReq)
    expect(prompt).toContain(`<text>\n${toneReq.script}\n</text>`)
    expect(prompt).toContain(`<sentence>\n${toneReq.sentence}\n</sentence>`)
    expect(prompt).toContain('Step -2 is colder.')
    expect(prompt).toContain('Step -1 is cold.')
    expect(prompt).toContain('Step 1 is warm.')
    expect(prompt).toContain('Step 2 is warmer.')
    expect(prompt).toContain('If the original is long, you may use two short sentences.')
  })
})

describe('validateTones', () => {
  const tones = [
    { step: -2, text: 'The change presents difficulties.' },
    { step: -1, text: 'The change has been difficult.' },
    { step: 1, text: 'I find this change hard.' },
    { step: 2, text: "I've been struggling with this change." },
  ]

  it('collapses whitespace and returns one version per step in order', () => {
    const reply = [
      { step: 0, text: 'Out of range.' },
      { step: 2, text: ' This\n change\t is hard. ' },
      { step: 1, text: '   ' },
      { step: -1, text: 123 },
      { step: -2, text: '  The change\n presents  difficulties.  ' },
      { step: 2, text: 'The change presents difficulties.' },
      ...tones.slice(1).reverse(),
      { step: -2, text: 'A second version at the same step.' },
    ]
    expect(validateTones({ tones: reply }, toneReq)).toEqual(tones)
  })
  it.each(['', toneReq.sentence, tones[0]!.text, null])('rejects a reply if an unusable version leaves a step missing', (text) => {
    const reply = [...tones.slice(0, 3), { step: 2, text }]
    expect(() => validateTones({ tones: reply }, toneReq)).toThrow('The reply was missing a tone.')
  })
  it('rejects replies without a tone list', () => {
    expect(() => validateTones({}, toneReq)).toThrow('The reply was missing a tone.')
  })
})

describe('defaultSettings', () => {
  it('defaults to Claude Haiku 5.5 at low reasoning, standard speed', () => {
    expect(defaultSettings({})).toEqual({ cli: 'claude', model: 'claude-haiku-5-5', effort: 'low', fast: false })
  })
  it('accepts the CLI and model from the environment, but only from the allowlist', () => {
    expect(defaultSettings({ REWRITE_CLI: 'codex' }).model).toBe('gpt-6.2-sol')
    expect(defaultSettings({ REWRITE_CLI: 'codex', REWRITE_MODEL: 'gpt-6-luna' }).model).toBe('gpt-6-luna')
    expect(defaultSettings({ REWRITE_MODEL: '--dangerous' }).model).toBe('claude-haiku-5-5')
    expect(defaultSettings({ REWRITE_CLI: 'rm -rf' }).cli).toBe('claude')
  })
  it('starts with Codex when it’s the only one installed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pinchword-path-'))
    writeFileSync(join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex'), '')
    expect(defaultSettings({ PATH: dir }).cli).toBe('codex')
    expect(defaultSettings({ PATH: dir, REWRITE_CLI: 'claude' }).cli).toBe('claude')
    writeFileSync(join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude'), '')
    expect(defaultSettings({ PATH: dir }).cli).toBe('claude')
    rmSync(dir, { recursive: true })
  })
})
