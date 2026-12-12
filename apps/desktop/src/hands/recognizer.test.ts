import { describe, expect, it } from 'vitest'
import { type Hand } from '../camera/gestures'
import { HandsRecognizer } from './recognizer'
import { HandPointer } from './pointer'
import { makeHand } from './testHands'

function setupOwner() {
  const pointer = new HandPointer()
  const recognizer = new HandsRecognizer()
  const send = (t: number, ...hands: Hand[]) => {
    const frame = { t, hands }
    pointer.update(frame)
    return recognizer.update(frame, pointer.pointingHand)
  }
  return { recognizer, send }
}

function setup(options?: ConstructorParameters<typeof HandsRecognizer>[0]) {
  const recognizer = new HandsRecognizer(options)
  return { recognizer, send: (t: number, ...hands: Hand[]) => recognizer.update({ t, hands }) }
}

function pinchPair(separation = 0.3) {
  return [
    makeHand({ shape: 'two', cx: 0.5 - separation / 2, pinchRatio: 0.08 }),
    makeHand({ shape: 'two', cx: 0.5 + separation / 2, pinchRatio: 0.16 }),
  ] as const
}

describe('pinchTap', () => {
  const closed = makeHand({ shape: 'two', pinchRatio: 0.16 })
  const partlyOpen = makeHand({ shape: 'two', pinchRatio: 0.3 })
  const open = makeHand({ shape: 'two', pinchRatio: 0.42 })

  it('uses hysteresis on a relaxed pinch and reports when it closed', () => {
    const { send } = setup()
    expect(send(0, partlyOpen)).toEqual([])
    expect(send(10, closed)).toEqual([])
    expect(send(50, makeHand({ shape: 'two', cx: 0.52, pinchRatio: 0.3 }))).toEqual([])
    expect(send(80, makeHand({ shape: 'two', cx: 0.53, pinchRatio: 0.42 }))).toEqual([
      { type: 'pinchTap', downAt: 10, pointing: false },
    ])
    expect(send(100, open)).toEqual([])
  })

  it.each([40, 1500])('accepts a still pinch lasting %i ms', duration => {
    const { send } = setup()
    send(0, closed)
    send(20, closed)
    expect(send(duration, open)).toMatchObject([{ type: 'pinchTap', downAt: 0 }])
  })

  it.each([39, 1501])('rejects a pinch lasting %i ms', duration => {
    const { send } = setup()
    send(0, closed)
    send(20, closed)
    expect(send(duration, open)).toEqual([])
  })

  it('ignores a single closed frame even if the release frame arrives late', () => {
    const { send } = setup()
    send(0, closed)
    expect(send(60, open)).toEqual([])
  })

  it('rejects a drag even if the hand returns to where the pinch started', () => {
    const { send } = setup()
    send(0, closed)
    send(20, makeHand({ shape: 'two', cx: 0.58, pinchRatio: 0.16 }))
    send(40, closed)
    expect(send(80, open)).toEqual([{ type: 'pinchDragEnd' }])
  })

  it('checks travel on the release frame as well', () => {
    const { send } = setup()
    send(0, closed)
    send(20, closed)
    expect(send(80, makeHand({ shape: 'two', cx: 0.58, pinchRatio: 0.42 }))).toEqual([])
  })

  it('requires a visible release and keeps the pinch through 150 ms of dropout', () => {
    const { send } = setup()
    send(0, closed)
    send(20, closed)
    expect(send(30)).toEqual([])
    expect(send(179)).toEqual([])
    expect(send(180, open)).toMatchObject([{ type: 'pinchTap', downAt: 0 }])
  })

  it('cancels a missing hand even if the first frame past the timeout shows it open', () => {
    const { send } = setup()
    send(0, closed)
    send(20, closed)
    expect(send(30)).toEqual([])
    expect(send(181, open)).toEqual([])
    send(200, closed)
    send(220, closed)
    expect(send(260, open)).toMatchObject([{ type: 'pinchTap', downAt: 200 }])
  })

  it('matches a returning pinch separately from the visible hand carrying the same label', () => {
    const { send } = setup()
    const [left] = pinchPair()
    const leftOpen = makeHand({ shape: 'two', cx: 0.35 })
    const rightOpen = makeHand({ shape: 'two', cx: 0.65 })
    send(0, left, rightOpen)
    send(20, rightOpen, left)
    expect(send(40, rightOpen)).toEqual([])
    expect(send(60, rightOpen, leftOpen)).toEqual([{ type: 'pinchTap', downAt: 0, pointing: false }])
  })

  it('uses threshold options', () => {
    const { send } = setup({ pinchDownRatio: 0.32, pinchUpRatio: 0.44 })
    send(0, partlyOpen)
    send(20, partlyOpen)
    expect(send(50, open)).toEqual([])
    expect(send(80, makeHand({ shape: 'two', pinchRatio: 0.5 }))).toMatchObject([{ type: 'pinchTap', downAt: 0 }])
  })

  it('rules out both taps even when the two pinches overlap for only one frame', () => {
    const { send } = setup()
    const [left, right] = pinchPair()
    const leftOpen = makeHand({ shape: 'two', cx: 0.35 })
    const rightOpen = makeHand({ shape: 'two', cx: 0.65 })
    send(0, left)
    send(20, left)
    expect(send(40, right, left)).toEqual([])
    expect(send(70, right, leftOpen)).toEqual([])
    expect(send(120, rightOpen)).toEqual([])
  })

  // The index tip in palm lengths from the wrist, with the thumb meeting it when `touching`.
  const index = (x: number, y: number, touching = false, shape: 'one' | 'flat' = 'one') =>
    makeHand({ shape, indexTip: [x, y], pinchRatio: touching ? 0.1 : undefined })

  it('does not start a pinch from a fist', () => {
    const { send } = setup()
    const fist = makeHand({ shape: 'fist', pinchRatio: 0.1 })
    send(0, fist)
    send(20, fist)
    expect(send(60, makeHand({ shape: 'fist' }))).toEqual([])
    expect(send(90, open)).toEqual([])
  })

  it('does not click when a pointing hand closes past its thumb and opens again', () => {
    const { send } = setup()
    const path = [
      index(-0.33, -2.5), index(-0.4, -2), index(-0.6, -1.6, true), index(-0.5, -1.4, true), index(-0.3, -1.1),
      ...Array.from({ length: 4 }, () => index(-0.3, -1.1)),
      index(-0.45, -1.35, true), index(-0.6, -1.6, true), index(-0.4, -2), index(-0.33, -2.5),
    ]
    expect(path.flatMap((hand, frame) => send(frame * 33, hand))).toEqual([])
  })

  it.each([
    ['one', 'pinch', undefined], ['two', 'pinchTwo', true], ['two', 'pinchFour', true], ['flat', 'pinchTwo', true], ['flat', 'pinchFour', true],
  ] as const)('clicks from %s with %s', (pointing, pinched, gathered) => {
    const { send } = setup()
    const [up, shut] = [makeHand({ shape: pointing }), makeHand({ shape: pinched })]
    expect([up, up, shut, shut, shut, up].flatMap((hand, frame) => send(frame * 33, hand)))
      .toEqual([{ type: 'pinchTap', downAt: 66, pointing: false, gathered }])
  })

  it('keeps one pinch when the other fingers join the index after it has met the thumb', () => {
    const { send } = setup()
    const path = [makeHand({ shape: 'two' }), makeHand({ shape: 'pinch' }), makeHand({ shape: 'pinch' }),
      ...Array.from({ length: 6 }, () => makeHand({ shape: 'pinchFour' })), makeHand({ shape: 'two' })]
    expect(path.flatMap((hand, frame) => send(frame * 33, hand))).toMatchObject([{ type: 'pinchTap', downAt: 33, gathered: true }])
  })

  it('does not click when the fingers go on past the thumb into a fist', () => {
    const { send } = setup()
    const path = ['flat', 'pinchFour', 'fist', 'fist', 'fist', 'fist', 'fist', 'pinchFour', 'flat'] as const
    expect(path.flatMap((shape, frame) => send(frame * 33, makeHand({ shape })))).toEqual([])
  })

  it('does not take a resting hand, which looks like a pinch, for one', () => {
    const { send } = setup()
    const [resting, up] = [makeHand({ shape: 'pinchFour' }), makeHand({ shape: 'flat' })]
    expect([resting, resting, resting, up].flatMap((hand, frame) => send(frame * 33, hand))).toEqual([])
    // Once it has pointed, the same shape is a pinch, unless it only comes a good while later.
    expect([resting, resting, up].flatMap((hand, frame) => send(200 + frame * 33, hand))).toHaveLength(1)
    const unsure = makeHand({ shape: 'three' })
    expect([up, ...Array.from({ length: 35 }, () => unsure), resting, resting, resting, up]
      .flatMap((hand, frame) => send(2000 + frame * 33, hand))).toEqual([])
  })

  it('clicks on an OK shape, where the index curls and the other fingers stay up', () => {
    const { send } = setup()
    const path = [
      index(-0.33, -2.5, false, 'flat'), index(-0.45, -1.8, false, 'flat'),
      index(-0.45, -1.35, true, 'flat'), index(-0.45, -1.35, true, 'flat'), index(-0.45, -1.35, true, 'flat'),
      makeHand({ shape: 'flat', indexTip: [-0.45, -1.6], pinchRatio: 0.5 }), index(-0.33, -2.5, false, 'flat'),
    ]
    expect(path.flatMap((hand, frame) => send(frame * 33, hand))).toMatchObject([{ type: 'pinchTap' }])
  })

  it('after reset(true), a hand still pinching must open before it can tap', () => {
    const { send, recognizer } = setup()
    send(0, closed)
    send(30, closed)
    recognizer.reset(true)
    send(60, closed)
    expect(send(90, open)).toEqual([])
    send(330, closed)
    send(360, closed)
    expect(send(400, open)).toMatchObject([{ type: 'pinchTap', downAt: 330 }])
  })
})

describe('pointing hand', () => {
  const pointer = (cx: number, pinchRatio?: number) => makeHand({ shape: 'one', cx, pinchRatio, handedness: 'Right' })
  const other = (pinchRatio?: number) => makeHand({ shape: 'one', cx: 0.25, pinchRatio })

  it('marks which hand tapped, so only the pointing hand clicks', () => {
    const { send } = setupOwner()
    send(0, pointer(0.6), other())
    send(20, pointer(0.6), other(0.1))
    send(40, pointer(0.6), other(0.1))
    expect(send(80, pointer(0.6), other())).toEqual([{ type: 'pinchTap', downAt: 20, pointing: false }])
    send(100, pointer(0.6, 0.1), other())
    send(120, pointer(0.6, 0.1), other())
    expect(send(160, pointer(0.6), other())).toEqual([{ type: 'pinchTap', downAt: 100, pointing: true }])
  })

  it('waits a second after a click before the pointing hand can click again', () => {
    const { send } = setupOwner()
    const tap = (t: number) => [
      ...send(t, pointer(0.6, 0.1)), ...send(t + 33, pointer(0.6, 0.1)), ...send(t + 66, pointer(0.6)),
    ]
    send(0, pointer(0.6))
    expect(tap(100)).toMatchObject([{ type: 'pinchTap', downAt: 100 }])
    expect(tap(300)).toEqual([])
    expect(tap(900)).toEqual([])
    // A pinch that starts too soon stays ignored, however late it lets go.
    send(1100, pointer(0.6, 0.1))
    send(1133, pointer(0.6, 0.1))
    expect(send(1500, pointer(0.6))).toEqual([])
    expect(tap(1600)).toMatchObject([{ type: 'pinchTap', downAt: 1600 }])
  })

  it('lets the pointing hand click right after the other hand pinched', () => {
    const { send } = setupOwner()
    send(0, pointer(0.6), other())
    send(20, pointer(0.6), other(0.1))
    send(40, pointer(0.6), other(0.1))
    send(80, pointer(0.6), other())
    send(100, pointer(0.6, 0.1), other())
    send(120, pointer(0.6, 0.1), other())
    expect(send(160, pointer(0.6), other())).toMatchObject([{ pointing: true }])
  })

  it('reports the pointing hand’s pinch as started at once and as down from its second frame', () => {
    const { send, recognizer } = setupOwner()
    send(0, pointer(0.6))
    send(20, pointer(0.6, 0.1))
    expect([recognizer.pointingPinchActive, recognizer.pointingPinch]).toEqual([true, false])
    send(40, pointer(0.6, 0.1))
    expect([recognizer.pointingPinchActive, recognizer.pointingPinch]).toEqual([true, true])
    send(80, pointer(0.6))
    expect([recognizer.pointingPinchActive, recognizer.pointingPinch]).toEqual([false, false])
  })
})

describe('pinch drag', () => {
  const closed = makeHand({ shape: 'two', pinchRatio: 0.1 })
  const open = makeHand({ shape: 'two' })
  const raised = makeHand({ shape: 'two', cy: 0.55, pinchRatio: 0.1 })
  const start = { type: 'pinchDragStart', downAt: 0 }
  const move = (hand: Hand) => ({ type: 'pinchDragMove', x: hand.landmarks[5]!.x, y: hand.landmarks[5]!.y })

  it('uses landmark 5 for travel and movement and only ends on release', () => {
    const { send } = setup()
    const bent = makeHand({ shape: 'two', pinchRatio: 0.1 })
    for (const index of [4, 8]) bent.landmarks[index]!.y += 0.08
    expect(send(0, closed)).toEqual([])
    expect(send(20, bent)).toEqual([])
    expect(send(40, raised)).toEqual([start, move(raised)])
    expect(send(60, closed)).toEqual([move(closed)])
    expect(send(100, open)).toEqual([{ type: 'pinchDragEnd' }])
    expect(send(120, open)).toEqual([])
  })

  it('ends on overlap with a second pinch', () => {
    const { send } = setup()
    const second = makeHand({ shape: 'two', handedness: 'Right', cx: 0.7, pinchRatio: 0.1 })
    send(0, closed)
    expect(send(20, raised)).toEqual([start, move(raised)])
    expect(send(40, raised, second)).toEqual([{ type: 'pinchDragEnd' }])
    expect(send(60, raised, second)).toEqual([])
    expect(send(80, raised, makeHand({ shape: 'two', handedness: 'Right', cx: 0.7 }))).toEqual([])
    expect(send(100, raised)).toEqual([])
    expect(send(120, open)).toEqual([])
  })

  it('ends once after the hand is lost', () => {
    const { send } = setup()
    send(0, closed)
    expect(send(20, raised)).toEqual([start, move(raised)])
    expect(send(30)).toEqual([])
    expect(send(180)).toEqual([])
    expect(send(181)).toEqual([{ type: 'pinchDragEnd' }])
    expect(send(200, open)).toEqual([])
  })
})

describe('thumbsDown', () => {
  const down = (cx = 0.3, handedness: Hand['handedness'] = 'Left') => makeHand({ shape: 'thumbsDown', cx, handedness })
  const open = makeHand({ shape: 'two', cx: 0.3 })

  it('fires once after a half second hold and again only after the thumb has gone', () => {
    const { send } = setup()
    const events = Array.from({ length: 40 }, (_, frame) => send(frame * 33, down()).map(() => frame * 33)).flat()
    expect(events).toEqual([528])
    send(1400, open)
    send(1600, open)
    const again = Array.from({ length: 20 }, (_, frame) => send(1700 + frame * 33, down())).flat()
    expect(again).toEqual([{ type: 'thumbsDown' }])
  })

  it('carries on through a misread or missing frame but not through a real pause', () => {
    const { send } = setup()
    for (const t of [0, 100, 200]) send(t, down())
    send(233, open)
    send(266)
    for (const t of [300, 400]) expect(send(t, down())).toEqual([])
    expect(send(500, down())).toEqual([{ type: 'thumbsDown' }])

    const { send: paused } = setup()
    for (const t of [0, 100, 200, 300]) paused(t, down())
    paused(400, open)
    for (const t of [500, 600, 700, 800, 900]) expect(paused(t, down())).toEqual([])
    expect(paused(1000, down())).toEqual([{ type: 'thumbsDown' }])
  })

  it('works with either hand while the other one is up', () => {
    const { send } = setupOwner()
    const pointing = makeHand({ shape: 'one', cx: 0.7, handedness: 'Right' })
    const events = Array.from({ length: 18 }, (_, frame) => send(frame * 33, pointing, down())).flat()
    expect(events).toEqual([{ type: 'thumbsDown' }])
  })

  it('does not click when a hand turns from a pinch shape into a thumbs down', () => {
    const { send } = setupOwner()
    const pinched = makeHand({ shape: 'two', cx: 0.3, pinchRatio: 0.1 })
    send(0, open)
    send(33, pinched)
    send(66, pinched)
    const events = Array.from({ length: 20 }, (_, frame) => send(100 + frame * 33, down())).flat()
    expect(events).toEqual([{ type: 'thumbsDown' }])
  })
})
