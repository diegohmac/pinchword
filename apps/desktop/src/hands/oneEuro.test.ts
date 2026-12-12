import { describe, expect, it } from 'vitest'
import { OneEuro } from './oneEuro.ts'

describe('OneEuro', () => {
  it('keeps constant input unchanged', () => {
    const filter = new OneEuro()
    for (const t of [0, 33, 66, 100, 105, 300]) expect(filter.update(0.25, t)).toBe(0.25)
  })

  it('settles within 300 ms after a large step', () => {
    const filter = new OneEuro()
    filter.update(0, 0)
    const first = filter.update(0.8, 33)
    expect(first).toBeGreaterThan(0.3)
    expect(first).toBeLessThan(0.8)
    let value = first
    for (let t = 66; t <= 333; t += 33) value = filter.update(0.8, t)
    expect(value).toBeGreaterThan(0.76)
  })

  it('reduces resting jitter by at least five times', () => {
    const filter = new OneEuro()
    filter.update(0.5, 0)
    const outputs = Array.from({ length: 100 }, (_, i) => filter.update(0.5 + (-1) ** i * 0.015, 33 * (i + 1)))
    expect(Math.max(...outputs.slice(50).map(value => Math.abs(value - 0.5)))).toBeLessThan(0.003)
  })

  it('uses actual elapsed time and ignores timestamps that do not advance', () => {
    const rapid = new OneEuro()
    const slow = new OneEuro()
    rapid.update(0, 0)
    slow.update(0, 0)
    const rapidStep = rapid.update(0.3, 17)
    expect(slow.update(0.3, 100)).toBeGreaterThan(rapidStep)
    expect(rapid.update(0.9, 17)).toBe(rapidStep)
    expect(rapid.update(0.9, 5)).toBe(rapidStep)
    expect(rapid.update(0.3, 119)).toBeGreaterThan(rapidStep)
  })

  it('resets the point and velocity', () => {
    const filter = new OneEuro()
    filter.update(0.1, 0)
    filter.update(0.8, 30)
    filter.reset()
    expect(filter.update(-0.5, 1)).toBe(-0.5)
    expect(filter.update(-0.5, 20)).toBe(-0.5)
  })
})
