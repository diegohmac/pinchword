import { describe, expect, it } from 'vitest'
import { dialPick, dialPos, heldAt, lengthSel, ringAngle, ringRadii, steadyHighlight, toneFromTilt } from './focus'

const deg = (d: number) => (d * Math.PI) / 180

describe('dialPos and dialPick', () => {
  it('turns one item per step clockwise, and back counterclockwise', () => {
    expect(dialPos(0, Math.PI / 2, Math.PI / 2 - deg(30), deg(30))).toBeCloseTo(1)
    expect(dialPos(2, Math.PI / 2, Math.PI / 2 + deg(45), deg(30))).toBeCloseTo(0.5)
  })
  it('turns across the angle wrap without jumping', () => {
    expect(dialPos(0, deg(-170), deg(170), deg(30))).toBeCloseTo(20 / 30)
  })
  it('keeps the current item until the turn is clearly past it, and wraps around the ring', () => {
    expect(dialPick(0.55, 7, 0)).toBe(0)
    expect(dialPick(0.65, 7, 0)).toBe(1)
    expect(dialPick(7.1, 7, 0)).toBe(0)
    expect(dialPick(-1, 7, 0)).toBe(6)
    expect(dialPick(6.6, 7, 0)).toBe(0) // 0.4 of an item from 0 the short way round
  })
  it('puts the item under the turn at the top marker', () => {
    expect(ringAngle(3, 7, 3)).toBeCloseTo(Math.PI / 2)
    expect(ringAngle(4, 7, 3)).toBeCloseTo(Math.PI / 2 + (2 * Math.PI) / 7)
  })
})

describe('toneFromTilt', () => {
  const start = deg(70) // an L that starts tilted, as real hands do
  it('starts on the current tone wherever the L starts, warmer to the right and colder to the left', () => {
    expect(toneFromTilt(start, start, 0, 0, deg(20))).toEqual({ pos: 0, sel: 0 })
    expect(toneFromTilt(start - deg(20), start, 0, 0, deg(20)).sel).toBe(1)
    expect(toneFromTilt(start + deg(45), start, 0, 0, deg(20)).sel).toBe(-2)
    expect(toneFromTilt(start - deg(90), start, 0, 0, deg(20)).pos).toBe(2)
    expect(toneFromTilt(start + deg(20), start, 1, 1, deg(20)).sel).toBe(0)
  })
  it('holds the current tone until the tilt is clearly past it', () => {
    expect(toneFromTilt(start - deg(11), start, 0, 0, deg(20)).sel).toBe(0)
    expect(toneFromTilt(start - deg(13), start, 0, 0, deg(20)).sel).toBe(1)
    expect(toneFromTilt(start - deg(9), start, 0, 1, deg(20)).sel).toBe(1)
  })
})

describe('lengthSel', () => {
  const both = { shorter: true, longer: true }
  it('is the original between 2 and 2.6 hand lengths, a step per quarter hand length either way', () => {
    expect(lengthSel(2.3, 0, both)).toBe(0)
    expect(lengthSel(1.9, 0, both)).toBe(-1)
    expect(lengthSel(1.6, 0, both)).toBe(-2)
    expect(lengthSel(1.4, 0, both)).toBe(-3)
    expect(lengthSel(0.5, 0, both)).toBe(-3)
    expect(lengthSel(2.7, 0, both)).toBe(1)
    expect(lengthSel(3.0, 0, both)).toBe(2)
    expect(lengthSel(3.2, 0, both)).toBe(3)
    expect(lengthSel(6, 0, both)).toBe(3)
  })
  it('needs a margin past an edge to move out, and forgives it to stay', () => {
    expect(lengthSel(1.95, 0, both)).toBe(0)
    expect(lengthSel(2.05, -1, both)).toBe(-1)
    expect(lengthSel(2.55, 1, both)).toBe(1)
    expect(lengthSel(2.65, 0, both)).toBe(0)
  })
  it('crosses the original without starting over', () => {
    expect(lengthSel(1.9, 2, both)).toBe(-1)
    expect(lengthSel(2.7, -3, both)).toBe(1)
  })
  it('stays on the original for a side that has no versions', () => {
    expect(lengthSel(1.4, 0, { shorter: false, longer: true })).toBe(0)
  })
})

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

describe('ringRadii', () => {
  const overlaps = (sizes: { w: number; h: number }[], rx: number, ry: number) => {
    for (let s = 0; s < 20; s++) {
      const pts = sizes.map((z, k) => {
        const a = ringAngle(k, sizes.length, s / 20)
        return { x: Math.cos(a) * rx, y: -Math.sin(a) * ry, ...z }
      })
      for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++) {
          const p = pts[i]!
          const q = pts[j]!
          if (Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.abs(p.y - q.y) < (p.h + q.h) / 2) return true
        }
    }
    return false
  }
  it('keeps the minimum for short words', () => {
    const sizes = Array.from({ length: 7 }, () => ({ w: 60, h: 24 }))
    expect(ringRadii(sizes, 190, 120, 300)).toEqual({ rx: 190, ry: 120 })
  })
  it('grows until long phrases no longer touch at any turn', () => {
    const sizes = [40, 180, 230, 170, 260, 150, 200].map((w) => ({ w, h: 44 }))
    expect(overlaps(sizes, 190, 120)).toBe(true)
    const { rx, ry } = ringRadii(sizes, 190, 120, 400)
    expect(overlaps(sizes, rx, ry)).toBe(false)
  })
  it('widens instead of growing past the height it has', () => {
    const sizes = [40, 180, 230, 170, 260, 150, 200].map((w) => ({ w, h: 44 }))
    expect(ringRadii(sizes, 190, 120, 150).ry).toBe(150)
  })
})

describe('steadyHighlight', () => {
  const h = [
    { t: 0, kind: 'word', unit: 'a' },
    { t: 500, kind: 'word', unit: 'b' },
    { t: 1000, kind: 'sentence', unit: 'S' },
    { t: 1080, kind: 'paragraph', unit: 'P' },
  ]
  it('skips kinds that only flashed by while the hand opened', () => {
    expect(steadyHighlight(h, 1200, 300)).toBe('b')
  })
  it('takes a kind held long enough', () => {
    expect(steadyHighlight(h, 1500, 300)).toBe('P')
  })
  it('ignores highlights after the hand opened, and returns null with nothing steady', () => {
    expect(steadyHighlight(h, 600, 300)).toBe('b')
    expect(steadyHighlight(h.slice(2), 1200, 300)).toBeNull()
  })
})
