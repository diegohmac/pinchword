import { describe, expect, it } from 'vitest'
import { classifyShape, type Shape } from './shapes'
import { makeHand } from './testHands'

const shapes = ['one', 'two', 'three', 'flat', 'pinch', 'L', 'fist', 'thumbsDown', 'none'] as const satisfies readonly Shape[]

describe('classifyShape', () => {
  it.each(shapes)('recognizes %s when scaled, turned and mirrored', shape => {
    expect(classifyShape(makeHand({ shape, scale: 0.07, rotation: 0.31 }))).toBe(shape)
    expect(classifyShape(makeHand({ shape, scale: 0.15, rotation: -0.4, handedness: 'Right' }))).toBe(shape)
  })

  it('leaves room between a tucked thumb and a thumb extended to the side', () => {
    for (const scale of [0.07, 0.15]) {
      expect(classifyShape(makeHand({ scale, thumb: 'tucked' }))).toBe('one')
      expect(classifyShape(makeHand({ scale, thumb: 'borderlineTucked', rotation: 0.8 }))).toBe('none')
      expect(classifyShape(makeHand({ scale, thumb: 'borderlineExtended', rotation: -0.7 }))).toBe('none')
      expect(classifyShape(makeHand({ scale, thumb: 'extended' }))).toBe('L')
    }
  })

  it('reads three fingers only with the pinky clearly folded, and a short pinky as an open hand', () => {
    const hand = makeHand({ shape: 'three' })
    expect(classifyShape(hand)).toBe('three')
    // A pinky that is up but short in the image: it fails the extended test without being folded.
    const at = (p: { x: number; y: number }, dy: number) => ({ ...p, y: p.y + dy * 0.12, z: 0 })
    const mcp = hand.landmarks[17]!
    hand.landmarks[18] = at(mcp, -0.3)
    hand.landmarks[19] = at(mcp, -0.42)
    hand.landmarks[20] = at(mcp, -0.5)
    expect(classifyShape(hand)).toBe('flat')
  })

  it('does not read a thumb bent back toward the palm as an L', () => {
    expect(classifyShape(makeHand({ thumb: 'bentOut' }))).toBe('none')
  })

  it('accepts a tucked or extended thumb for a flat hand and for two or three fingers', () => {
    for (const shape of ['flat', 'two', 'three'] as const) {
      expect(classifyShape(makeHand({ shape, thumb: 'tucked' }))).toBe(shape)
      expect(classifyShape(makeHand({ shape, thumb: 'extended' }))).toBe(shape)
    }
  })

  it('distinguishes an index tip held away from the palm from touching tips on a fist', () => {
    const fist = makeHand({ shape: 'fist' })
    fist.landmarks[4] = { ...fist.landmarks[8]! }
    expect(classifyShape(fist)).toBe('fist')

    const pinch = makeHand({ shape: 'pinch' })
    expect(classifyShape(pinch)).toBe('pinch')
    pinch.landmarks[4] = { ...pinch.landmarks[4]!, x: pinch.landmarks[4]!.x + 0.03 }
    expect(classifyShape(pinch)).toBe('fist')
  })

  it('only reads thumbs down when the thumb hangs below every other landmark', () => {
    const down = makeHand({ shape: 'thumbsDown', rotation: Math.PI })
    expect(classifyShape(down)).toBe('fist')
  })

  it('returns none for missing landmarks or a collapsed palm', () => {
    const hand = makeHand()
    hand.landmarks[9] = { ...hand.landmarks[0]! }
    expect(classifyShape(hand)).toBe('none')
    hand.landmarks.pop()
    expect(classifyShape(hand)).toBe('none')
  })
})
