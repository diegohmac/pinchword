import { describe, expect, it } from 'vitest'
import type { Hand } from '../camera/gestures.ts'
import { HandPointer, POINTER_LOSS_MS, toScreen } from './pointer.ts'
import type { LevelShape } from './shapes.ts'
import { makeHand } from './testHands.ts'

function setup() {
  const pointer = new HandPointer()
  return { pointer, send: (t: number, ...hands: Hand[]) => pointer.update({ t, hands }) }
}

const left = makeHand({ handedness: 'Left', cx: 0.3 })
const right = makeHand({ handedness: 'Right', cx: 0.7 })
const point = (t: number, hand: Hand, shape: LevelShape = 'one', pinching = false, closed = false) => ({
  type: 'point', t, ...toScreen(hand.landmarks[8]!), shape, pinching, closed,
})

describe('hand pointer', () => {
  it('maps the camera box to the viewport and clamps points beyond it', () => {
    expect(toScreen({ x: 0.2, y: 0.25 })).toEqual({ x: 0, y: 0 })
    expect(toScreen({ x: 0.5, y: 0.5 })).toEqual({ x: 0.5, y: 0.5 })
    expect(toScreen({ x: 0.8, y: 0.75 })).toEqual({ x: 1, y: 1 })
    expect(toScreen({ x: 1, y: 0 })).toEqual({ x: 1, y: 0 })
    expect(toScreen({ x: 0, y: 1 })).toEqual({ x: 0, y: 1 })
  })

  it('uses the index tip of the first hand while the second enters or reorders', () => {
    const { send } = setup()
    expect(send(0, left)).toEqual([point(0, left)])
    expect(send(20, right, left)).toEqual([point(20, left)])
    expect(send(40, left, right)).toEqual([point(40, left)])
  })

  it('reports the pointing hand’s finger count and suppresses counts inside the pinch release threshold', () => {
    const { send } = setup()
    const open = makeHand({ handedness: 'Left', cx: 0.3, shape: 'two' })
    const closing = makeHand({ handedness: 'Left', cx: 0.3, shape: 'two', pinchRatio: 0.3 })
    const other = makeHand({ handedness: 'Right', cx: 0.7, shape: 'flat', pinchRatio: 0.1 })
    expect(send(0, open)).toEqual([point(0, open, 'two')])
    expect(send(20, other, closing)).toEqual([point(20, closing, 'two', true)])
    expect(send(40, open, other)).toEqual([point(40, open, 'two')])
  })

  it('keeps ownership when the same hand returns within the loss window', () => {
    const { send } = setup()
    send(0, left)
    expect(send(20, right)).toEqual([])
    expect(send(20 + POINTER_LOSS_MS, right, left)).toEqual([point(20 + POINTER_LOSS_MS, left)])
  })

  it('reports the pointing hand closing and ignores the other hand closing', () => {
    const { pointer, send } = setup()
    const otherFist = makeHand({ shape: 'fist', handedness: 'Right', cx: 0.7 })
    const fist = makeHand({ shape: 'fist', cx: 0.3, pinchRatio: 0.1 })
    send(0, left)
    expect(send(20, otherFist, left)).toEqual([point(20, left)])
    expect(send(40, otherFist, fist)).toMatchObject([{ shape: null, pinching: false, closed: true }])
    expect(pointer.pointingHand).toBe(fist)
  })

  it('does not let a second hand with the same label inherit ownership during a dropout', () => {
    const { send } = setup()
    const other = makeHand({ handedness: 'Left', cx: 0.7 })
    send(0, left)
    expect(send(20, other, left)).toEqual([point(20, left)])
    expect(send(40, other)).toEqual([])
    expect(send(60, other)).toEqual([])
    expect(send(80, other, left)).toEqual([point(80, left)])
  })

  it('emits loss once and resets the filters for the new owner', () => {
    const { send } = setup()
    send(0, left)
    expect(send(20, right)).toEqual([])
    expect(send(20 + POINTER_LOSS_MS, right)).toEqual([])
    expect(send(21 + POINTER_LOSS_MS, right)).toEqual([{ type: 'lost', t: 21 + POINTER_LOSS_MS }])
    expect(send(22 + POINTER_LOSS_MS, right)).toEqual([point(22 + POINTER_LOSS_MS, right)])
  })

  it('reports loss only once while no hands are visible', () => {
    const { send } = setup()
    send(0, left)
    expect(send(20)).toEqual([])
    expect(send(21 + POINTER_LOSS_MS)).toEqual([{ type: 'lost', t: 21 + POINTER_LOSS_MS }])
    expect(send(22 + POINTER_LOSS_MS)).toEqual([])
  })

  it('prefers the right hand when both arrive together or after reset', () => {
    const { pointer, send } = setup()
    expect(send(0, left, right)).toEqual([point(0, right)])
    pointer.reset()
    expect(send(10, left)).toEqual([point(10, left)])
    pointer.reset()
    expect(send(20, left, right)).toEqual([point(20, right)])
    pointer.reset()
    // Labels can be swapped on raw webcam frames, so position decides.
    const swapped = makeHand({ handedness: 'Left', cx: 0.7 })
    expect(send(30, makeHand({ handedness: 'Right', cx: 0.3 }), swapped)).toEqual([point(30, swapped)])
  })
})
