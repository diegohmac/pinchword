import { describe, expect, it } from 'vitest'
import {
  fingerOut, fingersReach, fingersTucked, handFist, handFolded, levelShape, pinchApart, pinchClosing, pinchProgress, pinchRatio, PINCH_APART, PINCH_DOWN_RATIO, PINCH_OPEN_RATIO, PINCH_TOGETHER,
} from './shapes'
import { curledFist, makeHand, tilted, turned } from './testHands'

describe('pinchRatio', () => {
  it('measures open and closed hands in palm lengths', () => {
    expect(pinchRatio(makeHand({ shape: 'flat' }))).toBeCloseTo(Math.hypot(0.15, 1.65))
    expect(pinchRatio(makeHand({ shape: 'pinch' }))).toBeCloseTo(Math.hypot(0.06, 0.05))
  })

  it('measures a relaxed pinch regardless of scale, rotation, or handedness', () => {
    const hand = makeHand({ shape: 'three', pinchRatio: 0.16, rotation: 0.7, scale: 0.24, handedness: 'Right' })
    expect(pinchRatio(hand)).toBeCloseTo(0.16)
  })

  it('tells a pinch with the index alone by where the middle finger is', () => {
    for (const shape of ['pinch', 'one', 'two'] as const) {
      const hand = makeHand({ shape, pinchRatio: 0.1 })
      expect(pinchApart(hand)).toBeGreaterThan(PINCH_APART)
      expect(handFolded(hand)).toBe(false)
    }
    // An "OK": the index curls to the thumb while the other fingers stay up.
    const ok = makeHand({ shape: 'flat', indexTip: [-0.45, -1.35], pinchRatio: 0.1 })
    expect(pinchApart(ok)).toBeGreaterThan(PINCH_APART)
    expect(handFolded(ok)).toBe(false)
    const fist = makeHand({ shape: 'fist', indexTip: [-0.2, -1.1], pinchRatio: 0.1 })
    expect(pinchApart(fist)).toBeLessThan(PINCH_TOGETHER)
    expect(handFolded(fist)).toBe(true)
    expect(pinchProgress(fist)).toBe(0)
  })

  it('tells a pinch with more fingers from a fist by how far the fingertips reach', () => {
    for (const shape of ['pinchTwo', 'pinchFour'] as const) {
      const hand = makeHand({ shape })
      expect(pinchApart(hand)).toBeLessThan(PINCH_TOGETHER)
      expect(fingersReach(hand)).toBe(true)
      expect(pinchClosing(hand)).toBe(true)
      expect(pinchProgress(hand)).toBe(1)
      expect(levelShape(hand)).toBeNull()
    }
    const fist = makeHand({ shape: 'fist', indexTip: [-0.2, -1.1], pinchRatio: 0.1 })
    expect(fingersReach(fist)).toBe(false)
    expect(pinchClosing(fist)).toBe(false)
  })

  it('returns undefined without a measurable palm and fingertips', () => {
    const collapsed = makeHand({ scale: 0 })
    const incomplete = makeHand()
    incomplete.landmarks.length = 8
    expect(pinchRatio(collapsed)).toBeUndefined()
    expect(pinchRatio(incomplete)).toBeUndefined()
  })
})

describe('levelShape', () => {
  it.each([
    ['one', 'one'],
    ['two', 'two'],
    ['flat', 'four'],
  ] as const)('reads %s with the thumb in or out', (shape, expected) => {
    const hand = makeHand({ shape, handedness: 'Right', rotation: 0.3 })
    expect(levelShape(hand)).toBe(expected)
    hand.landmarks[4] = { x: 0.9, y: 0.6, z: 0 }
    expect(levelShape(hand)).toBe(expected)
  })

  it('counts a short pinky that is past its middle joint', () => {
    const hand = makeHand({ shape: 'three' })
    const joint = hand.landmarks[18]!
    hand.landmarks[20] = { ...joint, y: joint.y - 0.005 }
    expect(levelShape(hand)).toBe('four')
  })

  it.each(['three', 'fist', 'thumbsDown', 'pinch', 'none'] as const)('ignores %s', shape => {
    expect(levelShape(makeHand({ shape }))).toBeNull()
  })

  it('ignores incomplete and collapsed finger samples', () => {
    const hand = makeHand()
    hand.landmarks.pop()
    expect(levelShape(hand)).toBeNull()
    expect(levelShape(makeHand({ scale: 0 }))).toBeNull()
  })
})

describe('pinchProgress', () => {
  it('runs from 0 with thumb and index apart to 1 when they touch', () => {
    expect(pinchProgress(makeHand({ shape: 'flat' }))).toBe(0)
    expect(pinchProgress(makeHand({ shape: 'one', pinchRatio: PINCH_OPEN_RATIO }))).toBeCloseTo(0)
    expect(pinchProgress(makeHand({ shape: 'one', pinchRatio: (PINCH_OPEN_RATIO + PINCH_DOWN_RATIO) / 2 }))).toBeCloseTo(0.5)
    expect(pinchProgress(makeHand({ shape: 'pinch', pinchRatio: PINCH_DOWN_RATIO }))).toBeCloseTo(1)
    expect(pinchProgress(makeHand({ shape: 'pinch', pinchRatio: 0.05 }))).toBe(1)
  })

  it('reads an unmeasurable hand as open', () => {
    expect(pinchProgress(makeHand({ scale: 0 }))).toBe(0)
  })
})

describe('handFist', () => {
  it('reads a closed hand, and not a thumbs down, a pinch or raised fingers', () => {
    expect(handFist(makeHand({ shape: 'fist' }))).toBe(true)
    expect(handFist(makeHand({ shape: 'fist', rotation: Math.PI }))).toBe(true)
    for (const shape of ['thumbsDown', 'one', 'two', 'flat', 'pinch', 'pinchTwo', 'pinchFour', 'grab'] as const) {
      expect(handFist(makeHand({ shape })), shape).toBe(false)
    }
  })

  it('reads a fist turned every way, and never a turned pinch or half closed hand', () => {
    for (const roll of [-60, -30, 0, 30, 60]) for (const yaw of [-50, -25, 0, 25, 50]) for (const pitch of [-40, -20, 0, 20, 40]) {
      const turn = (hand: ReturnType<typeof makeHand>) => tilted(turned(hand, roll), yaw, pitch)
      const label = `roll ${roll}, yaw ${yaw}, pitch ${pitch}`
      expect(handFist(turn(curledFist())), label).toBe(true)
      expect(fingersTucked(turn(curledFist())), label).toBe(true)
      expect(handFist(turn(makeHand({ shape: 'fist' }))), label).toBe(true)
      for (const shape of ['pinch', 'pinchTwo', 'pinchFour', 'grab'] as const) {
        expect(handFist(turn(makeHand({ shape }))), `${shape}, ${label}`).toBe(false)
      }
    }
  })

  it('reads a fist with the thumb resting on the index, which looks like a pinch', () => {
    const fist = makeHand({ shape: 'fist', indexTip: [-0.33, -1.45], pinchRatio: 0.1 })
    expect(pinchClosing(fist)).toBe(true)
    expect(handFist(fist)).toBe(true)
  })
})

describe('fingerOut', () => {
  it('sees any finger held out, and none in a fist or a pinch', () => {
    for (const shape of ['one', 'two', 'flat', 'none'] as const) expect(fingerOut(makeHand({ shape })), shape).toBe(true)
    for (const shape of ['fist', 'thumbsDown', 'pinch'] as const) expect(fingerOut(makeHand({ shape })), shape).toBe(false)
    expect(fingerOut(curledFist())).toBe(false)
  })
})
