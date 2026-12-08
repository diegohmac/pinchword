import { describe, expect, it } from 'vitest'
import { heldAt, lengthAtClose, LENGTH_KEEP_LOOKBACK_MS } from './focus'

describe('heldAt', () => {
  const history = [
    { t: 100, value: 1 },
    { t: 500, value: 2 },
    { t: 800, value: 3 },
  ]
  it('returns what was showing when the hand closed', () => {
    expect(heldAt(600, 50, history, 3)).toBe(2)
  })
  it('ignores a hand that closed before the choices showed', () => {
    expect(heldAt(600, 650, history, 3)).toBeNull()
    expect(heldAt(600, null, history, 3)).toBeNull()
  })
  it('falls back to the current selection without history', () => {
    expect(heldAt(600, 50, [], 3)).toBe(3)
  })
})

describe('lengthAtClose', () => {
  const readyAt = 100
  const history = [{ t: readyAt, value: 0 }, { t: 200, value: -2 }, { t: 330, value: 1 }]

  it('keeps the selection that showed 200 ms before the fist began', () => {
    expect(LENGTH_KEEP_LOOKBACK_MS).toBe(200)
    expect(lengthAtClose(400, readyAt, history, 1)).toBe(-2)
    expect(lengthAtClose(530, readyAt, history, 1)).toBe(1)
  })

  it('uses the original if the options became ready within the lookback and ignores earlier fists', () => {
    expect(lengthAtClose(readyAt + 50, readyAt, history, -2)).toBe(0)
    expect(lengthAtClose(readyAt - 1, readyAt, history, 1)).toBeNull()
  })
})
