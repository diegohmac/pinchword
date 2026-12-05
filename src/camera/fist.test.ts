import { describe, expect, it } from 'vitest'
import { fistKeepStop } from './fist'

const base = { requestId: 2, currentStop: 3 as const }

describe('fistKeepStop', () => {
  it('ignores a fist that closed before the versions arrived', () => {
    expect(fistKeepStop({ ...base, closedAt: 700, ready: { requestId: 2, t: 800 }, history: [] })).toBeNull()
  })
  it('ignores a fist that closed just before the versions arrived, even if its event came late', () => {
    // The hand closed at 790, versions showed at 800, and the event arrived at 1120.
    expect(fistKeepStop({ ...base, closedAt: 790, ready: { requestId: 2, t: 800 }, history: [] })).toBeNull()
  })
  it('ignores a fist meant for an earlier request', () => {
    expect(fistKeepStop({ ...base, closedAt: 1700, ready: { requestId: 1, t: 100 }, history: [] })).toBeNull()
  })
  it('keeps the stop showing when the hand closed, not one nudged during the hold', () => {
    const history = [
      { t: 500, stop: 2 as const },
      { t: 900, stop: 3 as const }, // shown when the hand closed at 1000
      { t: 1150, stop: 2 as const }, // fingertip moved while closing
    ]
    expect(fistKeepStop({ ...base, closedAt: 1000, ready: { requestId: 2, t: 100 }, history, currentStop: 2 })).toBe(3)
  })
  it('falls back to the current stop without history, and never keeps the original', () => {
    expect(fistKeepStop({ ...base, closedAt: 1700, ready: { requestId: 2, t: 100 }, history: [] })).toBe(3)
    expect(fistKeepStop({ ...base, closedAt: 1700, ready: { requestId: 2, t: 100 }, history: [], currentStop: 0 })).toBeNull()
  })
})
