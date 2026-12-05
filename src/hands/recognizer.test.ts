import { describe, expect, it } from 'vitest'
import { type Hand } from '../camera/gestures'
import { HandsRecognizer } from './recognizer'
import { makeHand } from './testHands'

function setup(options?: ConstructorParameters<typeof HandsRecognizer>[0]) {
  const recognizer = new HandsRecognizer(options)
  return { recognizer, send: (t: number, ...hands: Hand[]) => recognizer.update({ t, hands }) }
}

function pair(separation = 0.5) {
  return [
    makeHand({ shape: 'L', cx: 0.5 - separation / 2 }),
    makeHand({ shape: 'L', cx: 0.5 + separation / 2 }),
  ] as const
}

describe('browse', () => {
  it.each([
    ['one', 'word', 8],
    ['two', 'sentence', 8],
    ['three', 'paragraph', 12],
  ] as const)('uses %s to browse by %s after three stable frames', (shape, unit, tipIndex) => {
    const { send } = setup({ entryMs: 0 })
    const hand = makeHand({ shape })
    const tip = hand.landmarks[tipIndex]!
    const moved = makeHand({ shape, cx: 0.7, cy: 0.42 })
    const movedTip = moved.landmarks[tipIndex]!
    expect(send(0, moved)).toEqual([])
    expect(send(10, moved)).toEqual([])
    expect(send(30, hand)).toEqual([{ type: 'browse', unit, x: tip.x, y: tip.y, heldMs: 30 }])
    const [browse] = send(47, moved)
    expect(browse).toMatchObject({ type: 'browse', unit, heldMs: 47 })
    if (browse?.type !== 'browse') throw new Error('Expected browse')
    expect(browse.x).toBeCloseTo(tip.x + 0.4 * (movedTip.x - tip.x))
    expect(browse.y).toBeCloseTo(tip.y + 0.4 * (movedTip.y - tip.y))
  })

  it('pauses through one missed frame and restarts the hold and filter after two', () => {
    const { send } = setup({ entryMs: 0 })
    const one = makeHand()
    const moved = makeHand({ cx: 0.7 })
    const other = makeHand({ shape: 'none', handedness: 'Right' })
    send(0, one)
    send(10, one)
    send(20, one)
    expect(send(30, one, other)).toEqual([])
    expect(send(40, one)).toMatchObject([{ type: 'browse', heldMs: 40 }])
    expect(send(50)).toEqual([])
    expect(send(60, other)).toEqual([])
    expect(send(70, moved)).toEqual([])
    expect(send(80, moved)).toEqual([])
    expect(send(90, moved)).toEqual([
      { type: 'browse', unit: 'word', x: moved.landmarks[8]!.x, y: moved.landmarks[8]!.y, heldMs: 20 },
    ])
  })

  it('waits for a shape to hold 150 ms, so shapes passed through on the way never browse', () => {
    const { send } = setup()
    const one = makeHand()
    const three = makeHand({ shape: 'three' })
    for (const t of [0, 30, 60, 90, 120]) expect(send(t, one)).toEqual([])
    expect(send(150, one)).toMatchObject([{ type: 'browse', unit: 'word' }])
    for (const t of [180, 210, 240]) expect(send(t, three)).toEqual([])
    expect(send(270, makeHand({ shape: 'flat' }))).toEqual([])
  })

  it('requires consecutive entry frames and starts a separate hold when switching units', () => {
    const { send } = setup({ entryMs: 0 })
    const one = makeHand()
    const two = makeHand({ shape: 'two' })
    send(0, one)
    send(10, one)
    expect(send(20, two)).toEqual([])
    expect(send(30, one)).toEqual([])
    expect(send(40, one)).toEqual([])
    expect(send(50, one)).toMatchObject([{ type: 'browse', unit: 'word', heldMs: 50 }])
    expect(send(70, two)).toEqual([])
    expect(send(80, two)).toEqual([])
    expect(send(100, two)).toMatchObject([{ type: 'browse', unit: 'sentence', heldMs: 30 }])
  })
})

describe('pinch', () => {
  it('fires at the midpoint after 150 ms, then waits for the hand to open', () => {
    const { send } = setup()
    const pinch = makeHand({ shape: 'pinch' })
    const moved = makeHand({ shape: 'pinch', cx: 0.66 })
    const index = moved.landmarks[8]!
    const thumb = moved.landmarks[4]!
    expect(send(10, pinch)).toEqual([])
    expect(send(159, pinch)).toEqual([])
    expect(send(160, moved)).toEqual([{ type: 'pinch', x: (index.x + thumb.x) / 2, y: (index.y + thumb.y) / 2 }])
    const other = makeHand({ shape: 'none', handedness: 'Right' })
    expect(send(500, moved, other)).toEqual([])
    expect(send(510, other)).toEqual([])
    expect(send(800, moved)).toEqual([])
    expect(send(950, moved)).toEqual([])
    expect(send(960, makeHand({ shape: 'none' }))).toEqual([])
    expect(send(970, moved, other)).toEqual([])
    expect(send(1119, moved, other)).toEqual([])
    expect(send(1120, moved, other)).toMatchObject([{ type: 'pinch' }])
  })

  it('starts the timer again when the pinch opens before it fires', () => {
    const { send } = setup()
    const pinch = makeHand({ shape: 'pinch' })
    send(0, pinch)
    send(149, makeHand({ shape: 'none' }))
    expect(send(150, pinch)).toEqual([])
    expect(send(299, pinch)).toEqual([])
    expect(send(300, pinch)).toMatchObject([{ type: 'pinch' }])
  })
})

describe('pointL', () => {
  it('requires three solo frames and smooths both position and direction', () => {
    const { send } = setup()
    const up = makeHand({ shape: 'L' })
    const right = makeHand({ shape: 'L', cx: 0.6, cy: 0.5, rotation: Math.PI / 2 })
    expect(send(0, up)).toEqual([])
    expect(send(10, up)).toEqual([])
    expect(send(20, up, makeHand({ shape: 'none', handedness: 'Right' }))).toEqual([])
    expect(send(30, up)).toEqual([])
    expect(send(40, up)).toEqual([])
    const tip = up.landmarks[8]!
    expect(send(50, up)).toEqual([{ type: 'pointL', angle: Math.PI / 2, x: tip.x, y: tip.y }])
    const [point] = send(60, right)
    if (point?.type !== 'pointL') throw new Error('Expected pointL')
    expect(point.angle).toBeCloseTo(Math.atan2(0.6, 0.4))
    expect(point.x).toBeCloseTo(0.6 * tip.x + 0.4 * right.landmarks[8]!.x)
    expect(point.y).toBeCloseTo(0.6 * tip.y + 0.4 * right.landmarks[8]!.y)
    expect(send(70, makeHand({ shape: 'none' }))).toEqual([])
    expect(send(80, right)).toEqual([])
    expect(send(90, right)).toEqual([])
    const [enteredAgain] = send(100, right)
    if (enteredAgain?.type !== 'pointL') throw new Error('Expected pointL')
    expect(enteredAgain.angle).toBeCloseTo(0)
  })

  it('carries on through a loose L, but a loose L alone never starts one', () => {
    const { send } = setup()
    const loose = makeHand({ thumb: 'borderlineExtended' })
    const up = makeHand({ shape: 'L' })
    for (const t of [0, 10, 20, 30]) expect(send(t, loose)).toEqual([])
    expect(send(40, up)).toEqual([])
    expect(send(50, loose)).toEqual([])
    expect(send(60, up)).toEqual([])
    expect(send(70, up)).toMatchObject([{ type: 'pointL' }])
    expect(send(80, loose)).toMatchObject([{ type: 'pointL' }])
    expect(send(90, loose)).toMatchObject([{ type: 'pointL' }])
    // One finger (the thumb drifting in) carries it on too; another shape ends it.
    expect(send(100, makeHand())).toMatchObject([{ type: 'pointL' }])
    expect(send(110, makeHand({ shape: 'two' }))).toEqual([])
    expect(send(120, loose)).toEqual([])
  })

  it('smooths across the angle wrap instead of sweeping toward zero', () => {
    const { send } = setup({ entryFrames: 1 })
    const delta = 0.08
    const before = makeHand({ shape: 'L', rotation: -Math.PI / 2 + delta })
    const after = makeHand({ shape: 'L', rotation: -Math.PI / 2 - delta })
    const [first] = send(0, before)
    const [second] = send(10, after)
    const [third] = send(20, after)
    if (first?.type !== 'pointL' || second?.type !== 'pointL' || third?.type !== 'pointL') {
      throw new Error('Expected pointL')
    }
    expect(first.angle).toBeCloseTo(Math.PI - delta)
    expect(second.angle).toBeCloseTo(Math.atan2(0.2 * Math.sin(delta), -Math.cos(delta)))
    expect(third.angle).toBeCloseTo(Math.atan2(-0.28 * Math.sin(delta), -Math.cos(delta)))
  })
})

describe('span', () => {
  // Hands from makeHand are 0.12 long (wrist to middle knuckle), so 0.3 apart is 2.5 hand lengths.
  const opts = {}
  const handsApart = (events: ReturnType<HandsRecognizer['update']>) => {
    const move = events.find((e) => e.type === 'spanMove')
    if (move?.type !== 'spanMove') throw new Error('Expected spanMove')
    return move.hands
  }

  it('measures the fingertips in hand lengths, after four frames, smoothed', () => {
    const { send } = setup(opts)
    expect(send(0, ...pair(0.3))).toEqual([])
    expect(send(10, ...[...pair(0.3)].reverse())).toEqual([])
    expect(send(20, ...pair(0.3))).toEqual([])
    const started = send(30, ...pair(0.3))
    expect(started).toMatchObject([{ type: 'spanStart' }, { type: 'spanMove' }])
    expect(handsApart(started)).toBeCloseTo(2.5)
    expect(handsApart(send(40, ...pair(0.6)))).toBeCloseTo(3.5)
  })

  it('reads the same with hands nearer the camera', () => {
    const { send } = setup({ ...opts, spanEntryFrames: 1 })
    const near = [makeHand({ shape: 'L', cx: 0.2, scale: 0.24 }), makeHand({ shape: 'L', cx: 0.8, scale: 0.24 })]
    expect(handsApart(send(0, ...near))).toBeCloseTo(2.5)
  })

  it('requires two measuring hands throughout entry', () => {
    const { send } = setup(opts)
    for (const t of [0, 10, 20]) expect(send(t, ...pair())).toEqual([])
    expect(send(30, pair()[0], makeHand({ shape: 'fist', cx: 0.75 }))).toEqual([])
    for (const t of [40, 50, 60]) expect(send(t, ...pair(0.3))).toEqual([])
    expect(send(70, ...pair(0.3))).toMatchObject([{ type: 'spanStart' }, { type: 'spanMove' }])
  })

  it('measures any two hands that are not a fist or thumbs down', () => {
    const { send } = setup(opts)
    const loose = makeHand({ thumb: 'borderlineExtended', cx: 0.75 })
    const open = makeHand({ shape: 'flat', cx: 0.25 })
    const one = makeHand({ cx: 0.25 })
    expect(send(0, open, loose)).toEqual([])
    expect(send(10, one, loose)).toEqual([])
    expect(send(20, open, makeHand({ shape: 'two', cx: 0.75 }))).toEqual([])
    expect(send(30, one, loose)).toMatchObject([{ type: 'spanStart' }, { type: 'spanMove' }])
    expect(send(40, one, makeHand({ shape: 'thumbsDown', cx: 0.75 }))).toEqual([])
  })

  it('pauses while a hand closes into a fist and then resumes', () => {
    const { send } = setup({ ...opts, spanEntryFrames: 1 })
    send(0, ...pair(0.3))
    const fist = makeHand({ shape: 'fist', cx: 0.75 })
    const [left] = pair()
    expect(send(10, left, fist)).toEqual([])
    expect(send(309, left, fist)).toEqual([])
    expect(send(310, left, fist)).toEqual([{ type: 'fist', closedAt: 10 }])
    const resumed = send(320, ...pair(0.24))
    expect(resumed.map((e) => e.type)).toEqual(['spanMove'])
    expect(handsApart(resumed)).toBeCloseTo(2.3)
  })

  it('keeps the span through 250 ms of dropout and ends before a new span starts', () => {
    const { send } = setup({ ...opts, spanEntryFrames: 1 })
    send(0, ...pair(0.3))
    expect(send(10)).toEqual([])
    expect(send(260)).toEqual([])
    expect(send(260, ...pair(0.3)).map((e) => e.type)).toEqual(['spanMove'])
    expect(send(280)).toEqual([])
    expect(send(531, ...pair(0.3)).map((e) => e.type)).toEqual(['spanEnd', 'spanStart', 'spanMove'])
    expect(send(540)).toEqual([])
    expect(send(791)).toEqual([{ type: 'spanEnd' }])
    expect(send(800)).toEqual([])
  })
})

describe('open', () => {
  it('keeps its hold through a frame that reads as three fingers', () => {
    const { send } = setup()
    const flat = makeHand({ shape: 'flat' })
    send(0, flat)
    send(200, makeHand({ shape: 'three' }))
    expect(send(500, flat)).toEqual([{ type: 'open', openedAt: 0 }])
  })

  it('fires once after 500 ms with when the hand opened, and never browses', () => {
    const { send } = setup()
    const flat = makeHand({ shape: 'flat' })
    expect(send(0, flat)).toEqual([])
    expect(send(20, flat)).toEqual([])
    expect(send(40, flat)).toEqual([])
    expect(send(499, flat)).toEqual([])
    expect(send(500, flat)).toEqual([{ type: 'open', openedAt: 0 }])
    expect(send(900, flat)).toEqual([])
    expect(send(910, makeHand({ shape: 'fist' }))).toEqual([])
    expect(send(920, flat)).toEqual([])
    expect(send(1420, flat)).toEqual([{ type: 'open', openedAt: 920 }])
  })

  it('ignores open hands while two hands are in view', () => {
    const { send } = setup()
    const left = makeHand({ shape: 'flat', cx: 0.25 })
    const right = makeHand({ shape: 'flat', cx: 0.75, handedness: 'Right' })
    expect(send(0, left, right)).toEqual([])
    expect(send(600, left, right)).toEqual([])
    expect(send(610, left)).toEqual([])
    expect(send(1110, left)).toEqual([{ type: 'open', openedAt: 610 }])
  })
})

describe('fist and thumbsDown', () => {
  it('keeps separate closure times when hands with the same label enter, reorder and leave', () => {
    const { send } = setup()
    const left = makeHand({ shape: 'fist', cx: 0.25 })
    const right = makeHand({ shape: 'fist', cx: 0.75 })
    expect(send(0, left)).toEqual([])
    expect(send(100, right, left)).toEqual([])
    expect(send(299, right, left)).toEqual([])
    expect(send(300, left, right)).toEqual([{ type: 'fist', closedAt: 0 }])
    expect(send(400, right)).toEqual([{ type: 'fist', closedAt: 100 }])
    expect(send(700, right)).toEqual([])
    expect(send(710, makeHand({ shape: 'none', cx: 0.75 }))).toEqual([])
    expect(send(720, right)).toEqual([])
    expect(send(1020, right)).toEqual([{ type: 'fist', closedAt: 720 }])
  })

  it('fires once per hand after 500 ms, restarts on release, and never reports thumbs down as a fist', () => {
    const { send } = setup()
    const left = makeHand({ shape: 'thumbsDown', cx: 0.25 })
    const right = makeHand({ shape: 'thumbsDown', cx: 0.75, handedness: 'Right' })
    const released = makeHand({ shape: 'none', cx: 0.25 })
    const fist = makeHand({ shape: 'fist', cx: 0.25 })
    send(0, fist)
    expect(send(200, left)).toEqual([])
    expect(send(400, right, left)).toEqual([])
    expect(send(699, right, left)).toEqual([])
    expect(send(700, left, right)).toEqual([{ type: 'thumbsDown' }])
    expect(send(899, released, right)).toEqual([])
    expect(send(900, right, left)).toEqual([{ type: 'thumbsDown' }])
    expect(send(1399, left, right)).toEqual([])
    expect(send(1400, right, left)).toEqual([{ type: 'thumbsDown' }])
    expect(send(1600, left, right)).toEqual([])
  })
})

it('clears active spans and pinch latches on reset', () => {
  const { recognizer, send } = setup({ spanEntryFrames: 1, pinchHoldMs: 10 })
  const pinch = makeHand({ shape: 'pinch' })
  send(0, ...pair())
  send(10, pinch)
  expect(send(20, pinch)).toMatchObject([{ type: 'pinch' }])
  recognizer.reset()
  expect(send(500, pinch)).toEqual([])
  expect(send(510, pinch)).toMatchObject([{ type: 'pinch' }])
  expect(send(520, ...pair()).map((e) => e.type)).toEqual(['spanStart', 'spanMove'])
})
