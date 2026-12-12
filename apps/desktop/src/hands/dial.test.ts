import { describe, expect, it } from 'vitest'
import { Dial } from './dial.ts'
import { makeHand, turned } from './testHands.ts'

const FRAME_MS = 33

type Pose = { shape?: 'flat' | 'grab' | 'fist' | 'one'; angle?: number; x?: number; y?: number; pinching?: boolean }

function setup() {
  const dial = new Dial()
  let t = 0
  let angle = 0
  let x = 0.5
  let y = 0.62
  let shape: NonNullable<Pose['shape']> = 'flat'
  const frame = (pinching = false) => {
    t += FRAME_MS
    const hand = turned(makeHand({ shape, cx: x, cy: y }), angle)
    return dial.update(hand, t, pinching)
  }
  /** Takes the new shape at once and moves evenly to the new place and angle. Returns the steps on the way. */
  const go = (pose: Pose, ms = 300) => {
    const from = { angle, x, y }
    const to = { angle, x, y, ...pose }
    if (pose.shape) shape = pose.shape
    const frames = Math.round(ms / FRAME_MS)
    const seen: number[] = []
    for (let i = 1; i <= frames; i++) {
      angle = from.angle + (to.angle - from.angle) * i / frames
      x = from.x + (to.x - from.x) * i / frames
      y = from.y + (to.y - from.y) * i / frames
      const step = frame(pose.pinching)
      if (step) seen.push(step)
    }
    return seen
  }
  return { dial, go }
}

function grabbed() {
  const hand = setup()
  hand.go({ shape: 'flat' })
  expect(hand.dial.turned).toBeNull()
  expect(hand.go({ shape: 'grab' })).toEqual([])
  expect(hand.dial.turned).toBeCloseTo(0)
  return hand
}

describe('grab and turn', () => {
  it.each([[20, [1]], [-20, [-1]], [50, [1, 1, 1]], [-50, [-1, -1, -1]], [10, []]])('turning %i degrees steps %j', (angle, expected) => {
    expect(grabbed().go({ angle }, 400)).toEqual(expected)
  })

  it('catches up when a fast turn passes several options between two frames', () => {
    const { go } = grabbed()
    expect(go({ angle: 46 }, 66).reduce((sum, step) => sum + step, 0)).toBe(3)
  })

  it('turning back to where it started comes back to the first option', () => {
    const { go } = grabbed()
    expect(go({ angle: 35 }, 400)).toEqual([1, 1])
    expect(go({ angle: 0 }, 400)).toEqual([-1, -1])
    expect(go({ angle: -20 }, 400)).toEqual([-1])
  })

  it('holds still on the edge between two options', () => {
    const { go } = grabbed()
    expect(go({ angle: 16 })).toEqual([1])
    for (let i = 0; i < 5; i++) expect([...go({ angle: 13 }, 66), ...go({ angle: 17 }, 66)]).toEqual([])
  })

  it('straight fingers let go, and turning the open hand does nothing', () => {
    const { dial, go } = grabbed()
    go({ angle: 35 }, 400)
    expect(go({ shape: 'flat' }, 100)).toEqual([])
    expect(dial.turned).toBeNull()
    expect(go({ angle: 0 }, 600)).toEqual([])
  })

  it('grabbing again goes on from there', () => {
    const { go } = grabbed()
    expect(go({ angle: 35 }, 400)).toEqual([1, 1])
    expect([...go({ shape: 'flat' }, 100), ...go({ angle: 0 }, 250), ...go({ shape: 'grab' })]).toEqual([])
    expect(go({ angle: 35 }, 400)).toEqual([1, 1])
  })

  it('locks only after an open hand, and never for a fist or one finger', () => {
    const curled = setup()
    curled.go({ shape: 'grab' }, 600)
    expect(curled.dial.turned).toBeNull()
    for (const shape of ['fist', 'one'] as const) {
      const hand = setup()
      hand.go({ shape: 'flat' })
      hand.go({ shape }, 600)
      expect(hand.dial.turned).toBeNull()
    }
  })

  it('a hand that closes into a fist lets go', () => {
    const { dial, go } = grabbed()
    go({ shape: 'fist' }, 66)
    expect(dial.turned).toBeNull()
  })

  it('does not turn while pinching, nor jump afterwards', () => {
    const { go } = grabbed()
    expect(go({ angle: 40, pinching: true })).toEqual([])
    expect(go({})).toEqual([])
    expect(go({ angle: 60 })).toEqual([1])
  })

  it('moving sideways does nothing, with an open hand or while holding the dial', () => {
    const open = setup()
    open.go({ shape: 'flat' })
    expect([...open.go({ x: 0.66 }, 200), ...open.go({ x: 0.5 }, 200)]).toEqual([])
    const { dial, go } = grabbed()
    expect([...go({ x: 0.64 }, 200), ...go({ x: 0.5 }, 200)]).toEqual([])
    expect(dial.turned).toBeCloseTo(0)
  })

  it('lowering the hand lets go without stepping', () => {
    const { dial, go } = grabbed()
    expect(go({ y: 0.95, angle: 14 }, 250)).toEqual([])
    expect(dial.turned).toBeNull()
    expect(go({ angle: 90 }, 250)).toEqual([])
  })
})
