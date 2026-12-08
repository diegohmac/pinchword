import { describe, expect, it } from 'vitest'
import { classifyShape, indexReaches, levelShape, pinchRatio } from './shapes'
import { makeHand } from './testHands'

describe('pinchRatio', () => {
  it('measures open and closed hands in palm lengths', () => {
    expect(pinchRatio(makeHand({ shape: 'flat' }))).toBeCloseTo(Math.hypot(0.15, 1.65))
    expect(pinchRatio(makeHand({ shape: 'pinch' }))).toBeCloseTo(Math.hypot(0.06, 0.05))
  })

  it('measures a relaxed pinch regardless of scale, rotation, or handedness', () => {
    const hand = makeHand({ shape: 'three', pinchRatio: 0.16, rotation: 0.7, scale: 0.24, handedness: 'Right' })
    expect(classifyShape(hand)).toBe('none')
    expect(pinchRatio(hand)).toBeCloseTo(0.16)
  })

  it('measures a curled index touching the thumb without treating it as a pinch candidate', () => {
    const fist = makeHand({ shape: 'fist', pinchRatio: 0.1 })
    expect(pinchRatio(fist)).toBeCloseTo(0.1)
    expect(indexReaches(fist)).toBe(false)
    expect(classifyShape(fist)).toBe('fist')
  })

  it('accepts index reach from the knuckle even near the wrist', () => {
    const hand = makeHand({ shape: 'fist', indexTip: [0.16, -1.02], pinchRatio: 0.1 })
    expect(pinchRatio(hand)).toBeCloseTo(0.1)
    expect(indexReaches(hand)).toBe(true)
    expect(classifyShape(hand)).toBe('none')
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

describe('classifyShape', () => {
  it.each(['thumbsDown', 'fist', 'none'] as const)('recognizes %s when scaled, turned and mirrored', shape => {
    expect(classifyShape(makeHand({ shape, scale: 0.07, rotation: 0.31 }))).toBe(shape)
    expect(classifyShape(makeHand({ shape, scale: 0.15, rotation: -0.4, handedness: 'Right' }))).toBe(shape)
  })

  it.each(['one', 'two', 'three', 'pinch'] as const)('leaves the %s pose unclassified', shape => {
    expect(classifyShape(makeHand({ shape }))).toBe('none')
  })

  it.each(['pinch', 'two'] as const)('does not confirm a %s pinch with the index reaching out', shape => {
    const hand = makeHand({ shape, pinchRatio: 0.16 })
    expect(pinchRatio(hand)).toBeCloseTo(0.16)
    expect(classifyShape(hand)).toBe('none')
  })

  it('only reads thumbs down when the thumb hangs below every other landmark', () => {
    const down = makeHand({ shape: 'thumbsDown', rotation: Math.PI })
    expect(classifyShape(down)).toBe('fist')
  })

  it('ignores a relaxed finger that has not folded toward the wrist', () => {
    const hand = makeHand({ shape: 'fist' })
    hand.landmarks[8] = { ...hand.landmarks[6]!, y: hand.landmarks[6]!.y - 0.005 }
    expect(classifyShape(hand)).toBe('none')
  })

  it('returns none for missing landmarks or a collapsed palm', () => {
    const hand = makeHand()
    hand.landmarks[9] = { ...hand.landmarks[0]! }
    expect(classifyShape(hand)).toBe('none')
    hand.landmarks.pop()
    expect(classifyShape(hand)).toBe('none')
  })
})
