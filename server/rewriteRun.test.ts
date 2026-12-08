import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { generateWords } from './rewrite.ts'

const dir = mkdtempSync(join(tmpdir(), 'gestiq-fake-cli-'))
const path = process.env.PATH
afterAll(() => {
  process.env.PATH = path
  rmSync(dir, { recursive: true, force: true })
})

describe('reading a CLI reply', () => {
  it('keeps a character that arrives split across two chunks', async () => {
    // "é" is the two bytes c3 a9; the fake CLI writes them in separate chunks with a pause between.
    const fake = join(dir, 'claude')
    writeFileSync(fake, [
      '#!/bin/sh',
      'cat > /dev/null',
      "printf '{\"structured_output\":{\"alternatives\":[\"caf\\303'",
      'sleep 0.1',
      "printf '\\251\",\"na\\303\\257ve\",\"r\\303\\251sum\\303\\251\",\"d\\303\\251j\\303\\240 vu\"]}}'",
      '',
    ].join('\n'))
    chmodSync(fake, 0o755)
    // The fake comes first on PATH, so the real CLI never runs.
    process.env.PATH = `${dir}:${path}`
    const words = await generateWords(
      { script: 'It was basically fine.', sentence: 'It was basically fine.', word: 'basically', occurrence: 0 },
      { settings: { cli: 'claude', model: 'claude-haiku-5-5', effort: 'low', fast: false } },
    )
    expect(words).toEqual(['café', 'naïve', 'résumé', 'déjà vu'])
  })
})
