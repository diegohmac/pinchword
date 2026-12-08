import { describe, expect, it } from 'vitest'
import { type Hand } from '../camera/gestures'
import { HandsRecognizer, type HandsEvent } from './recognizer'
import { HandPointer } from './pointer'
import { makeHand } from './testHands'

// pinchDown and pinchEnd ride along with every pinch; most tests leave them out and the
// 'pinchDown and pinchEnd' block covers them.
const isEdge = (event: HandsEvent) => event.type === 'pinchDown' || event.type === 'pinchEnd'
const isGrab = (event: HandsEvent) => event.type === 'pointingPinchStart' || event.type === 'pointingPinchEnd'

function setupOwner() {
  const pointer = new HandPointer()
  const recognizer = new HandsRecognizer()
  return (t: number, ...hands: Hand[]) => {
    const frame = { t, hands }
    pointer.update(frame)
    return recognizer.update(frame, pointer.pointingHand)
  }
}

function setup(options?: ConstructorParameters<typeof HandsRecognizer>[0]) {
  const recognizer = new HandsRecognizer(options)
  const all = (t: number, ...hands: Hand[]) => recognizer.update({ t, hands })
  return { recognizer, all, send: (t: number, ...hands: Hand[]) => all(t, ...hands).filter(event => !isEdge(event)) }
}

function pinchPair(separation = 0.3) {
  return [
    makeHand({ shape: 'two', cx: 0.5 - separation / 2, pinchRatio: 0.08 }),
    makeHand({ shape: 'two', cx: 0.5 + separation / 2, pinchRatio: 0.16 }),
  ] as const
}

describe('pinchDown and pinchEnd', () => {
  const closed = makeHand({ shape: 'two', pinchRatio: 0.16 })
  const open = makeHand({ shape: 'two', pinchRatio: 0.42 })

  it('announces a pinch once on its second closed frame, and its release however long it lasted', () => {
    const { all } = setup()
    expect(all(0, open)).toEqual([])
    expect(all(10, closed)).toEqual([])
    expect(all(40, closed)).toEqual([{ type: 'pinchDown', downAt: 10, x: closed.landmarks[8]!.x, y: closed.landmarks[8]!.y }])
    expect(all(2000, closed)).toEqual([])
    expect(all(2040, open)).toEqual([{ type: 'pinchEnd', downAt: 10 }])
  })

  it('starts on knuckle reach near the wrist and stays down when that reach dips', () => {
    const { all } = setup()
    const reaching = makeHand({ shape: 'fist', indexTip: [0.16, -1.02], pinchRatio: 0.1 })
    const curled = makeHand({ shape: 'fist', pinchRatio: 0.3 })
    expect(all(0, reaching)).toEqual([])
    expect(all(20, curled)).toMatchObject([{ type: 'pinchDown', downAt: 0 }])
    expect(all(40, curled)).toEqual([])
    expect(all(800, open)).toEqual([{ type: 'pinchEnd', downAt: 0 }])
  })

  it('ignores a single closed frame and announces both pinches in a pair', () => {
    const { all } = setup()
    all(0, open)
    all(10, closed)
    expect(all(40, open)).toEqual([])
    const [left, right] = pinchPair()
    expect(all(100, left, right).filter(isEdge)).toEqual([])
    expect(all(140, left, right).filter(isEdge)).toEqual([
      { type: 'pinchDown', downAt: 100, x: left.landmarks[8]!.x, y: left.landmarks[8]!.y },
      { type: 'pinchDown', downAt: 100, x: right.landmarks[8]!.x, y: right.landmarks[8]!.y },
    ])
    const leftOpen = makeHand({ shape: 'two', cx: 0.35 })
    expect(all(180, leftOpen, right).filter(isEdge)).toEqual([{ type: 'pinchEnd', downAt: 100 }])
    expect(all(200, leftOpen).filter(isEdge)).toEqual([])
    expect(all(351, leftOpen).filter(isEdge)).toEqual([{ type: 'pinchEnd', downAt: 100 }])
    expect(all(400, leftOpen).filter(isEdge)).toEqual([])
  })

  it('expires a missing pinch independently of the visible pinch', () => {
    const { all } = setup()
    const [left, right] = pinchPair()
    all(0, left, right)
    all(20, left, right)
    all(30, left)
    expect(all(180, left)).toEqual([])
    expect(all(181, left)).toEqual([{ type: 'pinchEnd', downAt: 0 }])
    expect(all(220, left, right)).toEqual([])
    expect(all(240, left, right)).toMatchObject([{ type: 'pinchDown', downAt: 220 }])
    const rightOpen = makeHand({ shape: 'two', cx: 0.65 })
    expect(all(260, left, rightOpen)).toEqual([{ type: 'pinchEnd', downAt: 220 }])
  })

  it('after reset(true), a hand still pinching must open before it pinches again', () => {
    const { all, recognizer } = setup()
    all(0, closed)
    all(30, closed)
    recognizer.reset(true)
    expect(all(60, closed)).toEqual([])
    expect(all(90, closed)).toEqual([])
    expect(all(300, open)).toEqual([])
    all(330, closed)
    expect(all(360, closed)).toMatchObject([{ type: 'pinchDown', downAt: 330 }])
  })
})

describe('pinchTap', () => {
  const closed = makeHand({ shape: 'two', pinchRatio: 0.16 })
  const partlyOpen = makeHand({ shape: 'two', pinchRatio: 0.3 })
  const open = makeHand({ shape: 'two', pinchRatio: 0.42 })

  it('uses hysteresis on a relaxed pinch and reports the time and index tip from when it closed', () => {
    const { send } = setup()
    expect(send(0, partlyOpen)).toEqual([])
    expect(send(10, closed)).toEqual([])
    expect(send(50, makeHand({ shape: 'two', cx: 0.52, pinchRatio: 0.3 }))).toEqual([])
    expect(send(80, makeHand({ shape: 'two', cx: 0.53, pinchRatio: 0.42 }))).toEqual([
      { type: 'pinchTap', downAt: 10, x: closed.landmarks[8]!.x, y: closed.landmarks[8]!.y },
    ])
    expect(send(100, open)).toEqual([])
  })

  it.each([40, 700])('accepts a held pinch lasting %i ms', duration => {
    const { send } = setup()
    send(0, closed)
    send(20, closed)
    expect(send(duration, open)).toMatchObject([{ type: 'pinchTap', downAt: 0 }])
  })

  it.each([39, 701])('rejects a held pinch lasting %i ms', duration => {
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
    expect(send(60, rightOpen, leftOpen)).toMatchObject([{ type: 'pinchTap', downAt: 0, x: left.landmarks[8]!.x }])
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
})

describe('knob grab', () => {
  const ownerOpen = makeHand({ shape: 'one', cx: 0.3 })
  const ownerPinch = makeHand({ shape: 'pinch', cx: 0.3 })
  const otherPinch = makeHand({ shape: 'pinch', cx: 0.7, handedness: 'Right' })
  const grab = { type: 'pointingPinchStart' }
  const release = { type: 'pointingPinchEnd' }

  it('starts on the second closed frame of the owner only and ends on release', () => {
    const send = setupOwner()
    expect(send(0, ownerOpen)).toEqual([])
    expect(send(20, ownerOpen, otherPinch).filter(isGrab)).toEqual([])
    expect(send(40, ownerOpen, otherPinch).filter(isGrab)).toEqual([])
    expect(send(60, ownerPinch).filter(isGrab)).toEqual([])
    expect(send(240, ownerOpen).filter(isGrab)).toEqual([])
    expect(send(260, ownerPinch).filter(isGrab)).toEqual([])
    expect(send(280, ownerPinch).filter(isGrab)).toEqual([grab])
    expect(send(300, ownerPinch).filter(isGrab)).toEqual([])
    expect(send(320, ownerOpen).filter(isGrab)).toEqual([release])
  })

  it('ends a grab on overlap and requires another pinch before it can grab again', () => {
    const send = setupOwner()
    send(0, ownerPinch)
    expect(send(20, ownerPinch).filter(isGrab)).toEqual([grab])
    expect(send(40, ownerPinch, otherPinch).filter(isGrab)).toEqual([release])
    expect(send(60, ownerPinch, otherPinch).filter(isGrab)).toEqual([])
    const otherOpen = makeHand({ shape: 'one', cx: 0.7, handedness: 'Right' })
    expect(send(80, ownerPinch, otherOpen).filter(isGrab)).toEqual([])
    send(100, ownerOpen)
    send(120, ownerPinch)
    expect(send(140, ownerPinch).filter(isGrab)).toEqual([grab])
  })

  it('keeps the grab through a brief dropout and releases once when the pinch is lost', () => {
    const send = setupOwner()
    send(0, ownerPinch)
    expect(send(20, ownerPinch).filter(isGrab)).toEqual([grab])
    expect(send(40).filter(isGrab)).toEqual([])
    expect(send(140, ownerPinch).filter(isGrab)).toEqual([])
    expect(send(160).filter(isGrab)).toEqual([])
    expect(send(310).filter(isGrab)).toEqual([])
    expect(send(311).filter(isGrab)).toEqual([release])
    expect(send(350).filter(isGrab)).toEqual([])
  })
})

describe('thumbsDown', () => {
  it('fires once per hand after 500 ms, restarts on release, and ignores a fist', () => {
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

describe('fist', () => {
  const fist = makeHand({ shape: 'fist', cx: 0.3 })
  const released = makeHand({ shape: 'one', cx: 0.3 })

  function setupFist() {
    const send = setupOwner()
    return (t: number, ...hands: Hand[]) => send(t, ...hands).filter(event => !isEdge(event) && !isGrab(event))
  }

  it('fires at 300 ms and needs an observed release before firing again', () => {
    const send = setupFist()
    expect(send(10, fist)).toEqual([])
    expect(send(309, fist)).toEqual([])
    expect(send(310, fist)).toEqual([{ type: 'fist', closedAt: 10, pointing: true }])
    expect(send(400)).toEqual([])
    expect(send(600, fist)).toEqual([])
    expect(send(900, fist)).toEqual([])
    expect(send(950, released)).toEqual([])
    expect(send(1000, fist)).toEqual([])
    expect(send(1300, fist)).toEqual([{ type: 'fist', closedAt: 1000, pointing: true }])
  })

  it('does not confirm again when the pointing hand is lost and comes back closed', () => {
    const send = setupFist()
    expect(send(0, fist)).toEqual([])
    expect(send(300, fist)).toEqual([{ type: 'fist', closedAt: 0, pointing: true }])
    expect(send(400)).toEqual([])
    expect(send(1000)).toEqual([]) // past the pointer's loss window, so the hand is no longer owned
    expect(send(1100, fist)).toEqual([])
    expect(send(1500, fist)).toEqual([])
  })

  it('gives thumbs down its own hold and ignores a pinch held for longer than a fist', () => {
    const send = setupFist()
    const down = makeHand({ shape: 'thumbsDown', cx: 0.3 })
    const pinch = makeHand({ shape: 'pinch', cx: 0.3 })
    expect(send(0, down)).toEqual([])
    expect(send(300, down)).toEqual([])
    expect(send(500, down)).toEqual([{ type: 'thumbsDown' }])
    expect(send(600, pinch)).toEqual([])
    expect(send(900, pinch)).toEqual([])
  })

  it('marks the other hand’s fist separately even when the hands share a label', () => {
    const send = setupFist()
    const other = makeHand({ shape: 'fist', cx: 0.7 })
    send(0, released)
    expect(send(20, other, released)).toEqual([])
    expect(send(320, released, other)).toEqual([{ type: 'fist', closedAt: 20, pointing: false }])
    expect(send(400, other, fist)).toEqual([])
    expect(send(700, fist, other)).toEqual([{ type: 'fist', closedAt: 400, pointing: true }])
  })

  it('prefers the pointing hand when both fists reach the hold together', () => {
    const send = setupFist()
    const other = makeHand({ shape: 'fist', cx: 0.7, handedness: 'Right' })
    send(0, released)
    expect(send(20, other, fist)).toEqual([])
    expect(send(320, fist, other)).toEqual([{ type: 'fist', closedAt: 20, pointing: true }])
    expect(send(340, other, fist)).toEqual([])
  })

  it('does not drag when the thumb and index touch inside a moving fist', () => {
    const send = setupFist()
    const closed = makeHand({ shape: 'fist', cx: 0.3, pinchRatio: 0.1 })
    const moved = makeHand({ shape: 'fist', cx: 0.3, cy: 0.5, pinchRatio: 0.1 })
    expect(send(0, closed)).toEqual([])
    expect(send(40, moved)).toEqual([])
    expect(send(300, moved)).toEqual([{ type: 'fist', closedAt: 0, pointing: true }])
  })

  it('does not count a curled index toward a fist hold until its ongoing pinch releases', () => {
    const send = setupFist()
    const pinch = makeHand({ shape: 'pinch', cx: 0.3 })
    const curled = makeHand({ shape: 'fist', cx: 0.3, pinchRatio: 0.3 })
    const releasedFist = makeHand({ shape: 'fist', cx: 0.3, pinchRatio: 0.5 })
    send(0, pinch)
    expect(send(20, curled)).toEqual([])
    expect(send(320, curled)).toEqual([])
    expect(send(800, releasedFist)).toEqual([])
    expect(send(1099, releasedFist)).toEqual([])
    expect(send(1100, releasedFist)).toEqual([{ type: 'fist', closedAt: 800, pointing: true }])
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

  it('ends on overlap before the second pinch is announced', () => {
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

  it('ends an announced pinch and drag once after loss', () => {
    const { all, send } = setup()
    send(0, closed)
    expect(send(20, raised)).toEqual([start, move(raised)])
    expect(all(30)).toEqual([])
    expect(all(180)).toEqual([])
    expect(all(181)).toEqual([{ type: 'pinchEnd', downAt: 0 }, { type: 'pinchDragEnd' }])
    expect(all(200, open)).toEqual([])
  })
})
