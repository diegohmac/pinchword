import { describe, expect, it } from 'vitest'
import { LEVEL_HOLD_MS, levelFromShape, type LevelHold } from './level.ts'

describe('level hold', () => {
  it.each([
    ['one', 'paragraph', 'word'],
    ['two', 'word', 'sentence'],
    ['four', 'sentence', 'paragraph'],
  ] as const)('picks the level for %s only after the full hold', (shape, current, wanted) => {
    const start: LevelHold = { wanted: current, hold: null }
    const holding = levelFromShape(start, shape, false, 10)
    expect(start.hold).toBeNull()
    expect(holding.wanted).toBe(current)
    expect(levelFromShape(holding, shape, false, 10 + LEVEL_HOLD_MS - 1).wanted).toBe(current)
    expect(levelFromShape(holding, shape, false, 10 + LEVEL_HOLD_MS).wanted).toBe(wanted)
  })

  it.each([[null, false], ['one', true]] as const)('keeps the wanted level and restarts the hold for %s with pinching %s', (shape, pinching) => {
    const start: LevelHold = { wanted: 'sentence', hold: null }
    const holding = levelFromShape(start, 'one', false, 0)
    const reset = levelFromShape(holding, shape, pinching, LEVEL_HOLD_MS)
    expect(reset).toEqual(start)
    const retry = levelFromShape(reset, 'one', false, 200)
    expect(levelFromShape(retry, 'one', false, 200 + LEVEL_HOLD_MS - 1).wanted).toBe('sentence')
    expect(levelFromShape(retry, 'one', false, 200 + LEVEL_HOLD_MS).wanted).toBe('word')
  })

  it('restarts the timer when the finger count changes', () => {
    const first = levelFromShape({ wanted: 'paragraph', hold: null }, 'one', false, 0)
    const second = levelFromShape(first, 'two', false, 100)
    expect(levelFromShape(second, 'two', false, LEVEL_HOLD_MS).wanted).toBe('paragraph')
    expect(levelFromShape(second, 'two', false, 100 + LEVEL_HOLD_MS).wanted).toBe('sentence')
  })
})
