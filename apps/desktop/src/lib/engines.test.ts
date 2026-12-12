import { describe, expect, it } from 'vitest'
import { adjustSettings, checkSettings, DEFAULT_SETTINGS } from './engines'

describe('checkSettings', () => {
  it('accepts settings from the lists', () => {
    expect(checkSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS)
    expect(checkSettings({ cli: 'codex', model: 'gpt-6-luna', effort: 'xhigh', fast: true })).not.toBeNull()
  })
  it.each([
    [{ ...DEFAULT_SETTINGS, cli: 'bash' }],
    [{ ...DEFAULT_SETTINGS, model: 'gpt-6.2-sol' }], // a Codex model under Claude
    [{ ...DEFAULT_SETTINGS, model: '--dangerously-skip-permissions' }],
    [{ ...DEFAULT_SETTINGS, effort: 'ultra' }],
    [{ ...DEFAULT_SETTINGS, fast: 'yes' }],
    [{ ...DEFAULT_SETTINGS, fast: true }], // Haiku has no fast mode
    [null],
  ])('rejects anything outside the lists %#', (raw) => expect(checkSettings(raw)).toBeNull())
})

describe('adjustSettings', () => {
  it('switching CLI picks that CLI’s first model and keeps the reasoning level', () => {
    const s = adjustSettings({ ...DEFAULT_SETTINGS, effort: 'high' }, { cli: 'codex' })
    expect(s).toEqual({ cli: 'codex', model: 'gpt-6.2-sol', effort: 'high', fast: false })
  })
  it('turns Fast off when the new model has no fast mode', () => {
    const opus = { cli: 'claude' as const, model: 'claude-opus-5-5', effort: 'low' as const, fast: true }
    expect(adjustSettings(opus, { model: 'claude-sonnet-5-5' }).fast).toBe(false)
    expect(adjustSettings(opus, { model: 'claude-fable-5-2' }).fast).toBe(true)
  })
})
