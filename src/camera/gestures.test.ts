import { describe, expect, it } from 'vitest'
import {
  fingerExtended,
  GestureRecognizer,
  isFist,
  isOpenPalm,
  isPointing,
  isThumbsDown,
  lockDirection,
  ratioToStop,
  slideToStop,
} from './gestures'
import type { Hand, Landmark } from './gestures'

type Pose = 'open' | 'point' | 'fist' | 'thumbsDown'

function makeHand({
  pose = 'point',
  cx = 0.5,
  cy = 0.7,
  scale = 0.12,
  handedness = 'Left',
}: {
  pose?: Pose
  cx?: number
  cy?: number
  scale?: number
  handedness?: Hand['handedness']
} = {}): Hand {
  const at = (x: number, y: number): Landmark => ({ x: cx + x * scale, y: cy + y * scale, z: 0 })
  const landmarks = Array.from({ length: 21 }, () => at(0, 0))
  const fingerOffsets = [[5, -0.26], [9, -0.08], [13, 0.1], [17, 0.28]] as const
  for (const [mcp, x] of fingerOffsets) {
    const extended = pose === 'open' || (pose === 'point' && mcp === 5)
    landmarks[mcp] = at(x, -1)
    landmarks[mcp + 1] = at(x, -1.6)
    landmarks[mcp + 2] = at(x, extended ? -2.1 : -1.4)
    landmarks[mcp + 3] = at(x, extended ? -2.6 : -1.15)
  }
  if (pose === 'thumbsDown') {
    // Fingers stay curled; the thumb hangs below the hand.
    landmarks[1] = at(-0.3, 0.1)
    landmarks[2] = at(-0.32, 0.4)
    landmarks[3] = at(-0.34, 0.9)
    landmarks[4] = at(-0.35, 1.4)
  }
  return { landmarks, handedness, score: 1 }
}

function makePair(separation = 0.5, rightPose: Pose = 'open'): Hand[] {
  return [
    makeHand({ pose: rightPose, cx: 0.5 + separation / 2, handedness: 'Right' }),
    makeHand({ pose: 'open', cx: 0.5 - separation / 2, handedness: 'Left' }),
  ]
}

describe('finger and pose classification', () => {
  it.each([0.06, 0.18])('classifies an open hand, a point and a fist at scale %s', scale => {
    const fingers = ['index', 'middle', 'ring', 'pinky'] as const
    const open = makeHand({ pose: 'open', scale })
    const point = makeHand({ pose: 'point', scale })
    const fist = makeHand({ pose: 'fist', scale })

    expect(fingers.map(finger => fingerExtended(open, finger))).toEqual([true, true, true, true])
    expect(fingers.map(finger => fingerExtended(point, finger))).toEqual([true, false, false, false])
    expect(fingers.map(finger => fingerExtended(fist, finger))).toEqual([false, false, false, false])
    expect([open, point, fist].map(isPointing)).toEqual([false, true, false])
    expect([open, point, fist].map(isFist)).toEqual([false, false, true])
  })

  it('requires both extension checks in the image plane', () => {
    const hand = makeHand({ pose: 'open', cx: 0, cy: 0 })
    hand.landmarks[8] = { x: 0.03, y: -0.18, z: 1 }
    expect(fingerExtended(hand, 'index')).toBe(false)

    hand.landmarks[6] = { x: 0, y: -0.12, z: 0 }
    hand.landmarks[8] = { x: 0, y: -0.16, z: 1 }
    expect(fingerExtended(hand, 'index')).toBe(false)
  })
})

describe('point recognition', () => {
  it('requires consecutive entry frames and smooths both coordinates from the entry frame', () => {
    const recognizer = new GestureRecognizer()
    const first = makeHand({ cx: 0.3 })
    const entry = makeHand({ cx: 0.5 })
    const next = makeHand({ cx: 0.8, cy: 0.8 })

    expect(recognizer.update({ t: 0, hands: [first] })).toEqual([])
    expect(recognizer.update({ t: 10, hands: [first] })).toEqual([])
    expect(recognizer.update({ t: 20, hands: [makeHand({ pose: 'open' })] })).toEqual([])
    expect(recognizer.update({ t: 30, hands: [first] })).toEqual([])
    expect(recognizer.update({ t: 40, hands: [first] })).toEqual([])
    expect(recognizer.update({ t: 50, hands: [entry] })).toEqual([
      { type: 'point', x: entry.landmarks[8]?.x, y: entry.landmarks[8]?.y },
    ])
    const [point] = recognizer.update({ t: 60, hands: [next] })
    expect(point?.type).toBe('point')
    if (point?.type !== 'point') throw new Error('Expected a point event')
    expect(point.x).toBeCloseTo(0.5 - 0.26 * 0.12 + 0.4 * 0.3)
    expect(point.y).toBeCloseTo(0.7 - 2.6 * 0.12 + 0.4 * 0.1)
  })

  it('survives two missed frames and resets the filter after three consecutive misses', () => {
    const recognizer = new GestureRecognizer({ entryFrames: 2 })
    const first = makeHand({ cx: 0.3 })
    const second = makeHand({ cx: 0.8 })

    expect(recognizer.update({ t: 0, hands: [first] })).toEqual([])
    expect(recognizer.update({ t: 10, hands: [first] })).toHaveLength(1)
    expect(recognizer.update({ t: 20, hands: [] })).toEqual([])
    expect(recognizer.update({ t: 30, hands: [] })).toEqual([])

    const [resumed] = recognizer.update({ t: 40, hands: [second] })
    expect(resumed?.type).toBe('point')
    if (resumed?.type !== 'point') throw new Error('Expected a resumed point event')
    expect(resumed.x).toBeCloseTo(0.3 - 0.26 * 0.12 + 0.4 * 0.5)

    for (const t of [50, 60, 70]) {
      expect(recognizer.update({ t, hands: [] })).toEqual([])
    }
    expect(recognizer.update({ t: 80, hands: [second] })).toEqual([])
    expect(recognizer.update({ t: 90, hands: [second] })).toEqual([
      { type: 'point', x: second.landmarks[8]?.x, y: second.landmarks[8]?.y },
    ])
  })

  it('suppresses pointing as soon as a second hand is visible', () => {
    const recognizer = new GestureRecognizer({ entryFrames: 1 })
    const point = makeHand()
    const fist = makeHand({ pose: 'fist', cx: 0.75, handedness: 'Right' })

    expect(recognizer.update({ t: 0, hands: [point] })).toHaveLength(1)
    expect(recognizer.update({ t: 10, hands: [point, fist] })).toEqual([])
  })
})

describe('span recognition', () => {
  it('captures the filtered distance after four qualifying frames and follows it as hands move', () => {
    const recognizer = new GestureRecognizer()
    expect(recognizer.update({ t: 0, hands: makePair(0.5) })).toEqual([])
    expect(recognizer.update({ t: 10, hands: makePair(0.4).reverse() })).toEqual([])
    expect(recognizer.update({ t: 20, hands: makePair(0.3) })).toEqual([])
    const sameLabels = makePair(0.2).map(hand => ({ ...hand, handedness: 'Left' as const }))
    expect(recognizer.update({ t: 30, hands: sameLabels })).toEqual([
      { type: 'spanStart' },
      { type: 'spanMove', ratio: 1 },
    ])
    const [move] = recognizer.update({ t: 40, hands: makePair(0.2) })
    expect(move?.type).toBe('spanMove')
    if (move?.type !== 'spanMove') throw new Error('Expected a span move')
    expect(move.ratio).toBeCloseTo(0.27056 / 0.3176)
  })

  it('clears the entry window when either index curls before the span starts', () => {
    const recognizer = new GestureRecognizer()
    for (const t of [0, 10, 20]) {
      expect(recognizer.update({ t, hands: makePair() })).toEqual([])
    }
    expect(recognizer.update({ t: 30, hands: makePair(0.5, 'fist') })).toEqual([])
    for (const t of [40, 50, 60]) {
      expect(recognizer.update({ t, hands: makePair(0.3) })).toEqual([])
    }
    expect(recognizer.update({ t: 70, hands: makePair(0.3) })).toEqual([
      { type: 'spanStart' },
      { type: 'spanMove', ratio: 1 },
    ])
  })

  it('pauses movement during a fist, fires the fist, and resumes the same span', () => {
    const recognizer = new GestureRecognizer({ spanEntryFrames: 1 })
    recognizer.update({ t: 0, hands: makePair() })

    for (const t of [10, 20, 30, 309]) {
      expect(recognizer.update({ t, hands: makePair(0.1, 'fist') })).toEqual([])
    }
    expect(recognizer.update({ t: 310, hands: makePair(0.1, 'fist') })).toEqual([{ type: 'fist', closedAt: 10 }])
    const [move, extra] = recognizer.update({ t: 320, hands: makePair(0.25) })
    expect(extra).toBeUndefined()
    expect(move?.type).toBe('spanMove')
    if (move?.type !== 'spanMove') throw new Error('Expected a resumed span move')
    expect(move.ratio).toBeCloseTo(0.8)
  })

  it('keeps the span through a brief dropout and ends it after more than 250 ms of loss', () => {
    const recognizer = new GestureRecognizer({ spanEntryFrames: 1 })
    recognizer.update({ t: 0, hands: makePair() })
    const single = [makeHand({ pose: 'open' })]
    expect(recognizer.update({ t: 10, hands: single })).toEqual([])
    expect(recognizer.update({ t: 260, hands: single })).toEqual([])
    expect(recognizer.update({ t: 260, hands: makePair() })).toEqual([{ type: 'spanMove', ratio: 1 }])
    expect(recognizer.update({ t: 280, hands: single })).toEqual([])
    expect(recognizer.update({ t: 531, hands: single })).toEqual([{ type: 'spanEnd' }])
    expect(recognizer.update({ t: 600, hands: single })).toEqual([])
  })

  it('orders a lost span before a replacement start and move when hands return after the grace period', () => {
    const recognizer = new GestureRecognizer({ spanEntryFrames: 1 })
    recognizer.update({ t: 0, hands: makePair() })
    recognizer.update({ t: 10, hands: [] })
    expect(recognizer.update({ t: 261, hands: makePair(0.3) })).toEqual([
      { type: 'spanEnd' },
      { type: 'spanStart' },
      { type: 'spanMove', ratio: 1 },
    ])
  })

  it('does not start a span with a filtered baseline below 0.02', () => {
    const recognizer = new GestureRecognizer()
    for (const t of [0, 10, 20, 30, 40]) {
      expect(recognizer.update({ t, hands: makePair(0.01) })).toEqual([])
    }
    expect(recognizer.update({ t: 50, hands: makePair(0.025) })).toEqual([])
    expect(recognizer.update({ t: 60, hands: makePair(0.04) })).toEqual([
      { type: 'spanStart' },
      { type: 'spanMove', ratio: 1 },
    ])
  })
})

describe('fist recognition', () => {
  it('fires once after 300 ms and rearms when the hand opens or disappears', () => {
    const recognizer = new GestureRecognizer()
    const fist = [makeHand({ pose: 'fist' })]
    const open = [makeHand({ pose: 'open' })]
    expect(recognizer.update({ t: 0, hands: fist })).toEqual([])
    expect(recognizer.update({ t: 299, hands: fist })).toEqual([])
    expect(recognizer.update({ t: 300, hands: fist })).toEqual([{ type: 'fist', closedAt: 0 }])
    expect(recognizer.update({ t: 400, hands: fist })).toEqual([])

    expect(recognizer.update({ t: 410, hands: open })).toEqual([])
    expect(recognizer.update({ t: 420, hands: fist })).toEqual([])
    expect(recognizer.update({ t: 720, hands: fist })).toEqual([{ type: 'fist', closedAt: 420 }])

    expect(recognizer.update({ t: 730, hands: [] })).toEqual([])
    expect(recognizer.update({ t: 740, hands: fist })).toEqual([])
    expect(recognizer.update({ t: 1040, hands: fist })).toEqual([{ type: 'fist', closedAt: 740 }])
  })

  it('keeps separate closure timers even when both hands have the same label', () => {
    const recognizer = new GestureRecognizer()
    const left = makeHand({ pose: 'fist', cx: 0.25 })
    const right = makeHand({ pose: 'fist', cx: 0.75 })
    recognizer.update({ t: 0, hands: [left] })
    recognizer.update({ t: 100, hands: [right, left] })

    expect(recognizer.update({ t: 300, hands: [left, right] })).toEqual([{ type: 'fist', closedAt: 0 }])
    expect(recognizer.update({ t: 400, hands: [right] })).toEqual([{ type: 'fist', closedAt: 100 }])
    expect(recognizer.update({ t: 500, hands: [right] })).toEqual([])
  })

  it('keeps a closure with the same hand when wrists sharing a label move together', () => {
    const recognizer = new GestureRecognizer()
    const first = [makeHand({ pose: 'fist', cx: 0.25 }), makeHand({ pose: 'open', cx: 0.45 })]
    const shifted = [makeHand({ pose: 'open', cx: 0.59 }), makeHand({ pose: 'fist', cx: 0.39 })]
    recognizer.update({ t: 0, hands: first })
    expect(recognizer.update({ t: 300, hands: shifted })).toEqual([{ type: 'fist', closedAt: 0 }])
  })
})

describe('hands lowered and reset', () => {
  it('fires once after 500 ms without hands and rearms when a hand reappears', () => {
    const recognizer = new GestureRecognizer()
    expect(recognizer.update({ t: 0, hands: [] })).toEqual([])
    expect(recognizer.update({ t: 500, hands: [] })).toEqual([])
    const open = [makeHand({ pose: 'open' })]
    recognizer.update({ t: 510, hands: open })
    expect(recognizer.update({ t: 520, hands: [] })).toEqual([])
    expect(recognizer.update({ t: 1019, hands: [] })).toEqual([])
    expect(recognizer.update({ t: 1020, hands: [] })).toEqual([{ type: 'handsLowered' }])
    expect(recognizer.update({ t: 1500, hands: [] })).toEqual([])

    recognizer.update({ t: 1510, hands: open })
    expect(recognizer.update({ t: 1520, hands: [] })).toEqual([])
    expect(recognizer.update({ t: 2020, hands: [] })).toEqual([{ type: 'handsLowered' }])
  })

  it('ends a span before reporting hands lowered even when the loss timer has not elapsed', () => {
    const recognizer = new GestureRecognizer({ spanEntryFrames: 1, spanLossMs: 1000 })
    recognizer.update({ t: 0, hands: makePair() })
    expect(recognizer.update({ t: 10, hands: [] })).toEqual([])
    expect(recognizer.update({ t: 510, hands: [] })).toEqual([
      { type: 'spanEnd' },
      { type: 'handsLowered' },
    ])
  })

  it('clears the span and hand visibility on reset', () => {
    const recognizer = new GestureRecognizer({ spanEntryFrames: 2 })
    recognizer.update({ t: 0, hands: makePair() })
    recognizer.update({ t: 10, hands: makePair() })
    recognizer.reset()
    expect(recognizer.update({ t: 1000, hands: [] })).toEqual([])
    expect(recognizer.update({ t: 1500, hands: [] })).toEqual([])
    expect(recognizer.update({ t: 1510, hands: makePair() })).toEqual([])
    expect(recognizer.update({ t: 1520, hands: makePair() })).toEqual([
      { type: 'spanStart' },
      { type: 'spanMove', ratio: 1 },
    ])
  })

  it('requires a new hold after resetting a fist in progress', () => {
    const recognizer = new GestureRecognizer()
    const fist = [makeHand({ pose: 'fist' })]
    recognizer.update({ t: 0, hands: fist })
    recognizer.update({ t: 299, hands: fist })
    recognizer.reset()
    expect(recognizer.update({ t: 300, hands: fist })).toEqual([])
    expect(recognizer.update({ t: 600, hands: fist })).toEqual([{ type: 'fist', closedAt: 300 }])
  })

  it('requires point entry again after resetting an active point', () => {
    const recognizer = new GestureRecognizer({ entryFrames: 2 })
    const hands = [makeHand()]
    recognizer.update({ t: 0, hands })
    expect(recognizer.update({ t: 10, hands })).toHaveLength(1)
    recognizer.reset()
    expect(recognizer.update({ t: 20, hands })).toEqual([])
    expect(recognizer.update({ t: 30, hands })).toHaveLength(1)
  })
})

describe('span stops', () => {
  it.each([
    ['shorter', [0.84, 0.70, 0.56], -1],
    ['longer', [1.18, 1.36, 1.54], 1],
  ] as const)('uses the %s thresholds plus the outward margin', (direction, edges, sign) => {
    for (const [index, threshold] of edges.entries()) {
      expect(ratioToStop(threshold, direction, 0)).toBe(index)
      expect(ratioToStop(threshold + sign * 0.001, direction, 0)).toBe(index + 1)
    }
  })

  it.each([
    ['shorter', [0.92, 0.78, 0.64], 1],
    ['longer', [1.10, 1.28, 1.46], -1],
  ] as const)('uses the %s thresholds plus the inward margin', (direction, edges, sign) => {
    for (const [index, threshold] of edges.entries()) {
      expect(ratioToStop(threshold, direction, 3)).toBe(index + 1)
      expect(ratioToStop(threshold + sign * 0.001, direction, 3)).toBe(index)
    }
  })

  it('does not flip between Original and the first shorter stop under 0.02 jitter', () => {
    for (const previous of [0, 1]) {
      expect(ratioToStop(0.88 - 0.02, 'shorter', previous)).toBe(previous)
      expect(ratioToStop(0.88 + 0.02, 'shorter', previous)).toBe(previous)
    }
    expect(ratioToStop(0.55, 'shorter', 0)).toBe(3)
    expect(ratioToStop(1, 'shorter', 3)).toBe(0)
    expect(ratioToStop(1.55, 'longer', 0)).toBe(3)
    expect(ratioToStop(1, 'longer', 3)).toBe(0)
  })

  it('locks a direction only outside the neutral range', () => {
    expect(lockDirection(0.899)).toBe('shorter')
    expect(lockDirection(0.9)).toBeNull()
    expect(lockDirection(1)).toBeNull()
    expect(lockDirection(1.1)).toBeNull()
    expect(lockDirection(1.101)).toBe('longer')
  })
})

describe('open hand and thumbs down', () => {
  it('tells an open hand, a fist and a thumbs down apart', () => {
    const [open, fist, down] = (['open', 'fist', 'thumbsDown'] as const).map(pose => makeHand({ pose }))
    expect([open, fist, down].map(h => isOpenPalm(h!))).toEqual([true, false, false])
    expect([open, fist, down].map(h => isFist(h!))).toEqual([false, true, false])
    expect([open, fist, down].map(h => isThumbsDown(h!))).toEqual([false, false, true])
  })

  it('fires an open hand once after 500 ms, only when it is the only hand in view', () => {
    const recognizer = new GestureRecognizer()
    const open = [makeHand({ pose: 'open' })]
    expect(recognizer.update({ t: 0, hands: open })).toEqual([])
    expect(recognizer.update({ t: 499, hands: open })).toEqual([])
    expect(recognizer.update({ t: 500, hands: open })).toEqual([{ type: 'palm' }])
    expect(recognizer.update({ t: 900, hands: open })).toEqual([])
  })

  it('never fires an open hand while two open hands make a span', () => {
    const recognizer = new GestureRecognizer({ spanEntryFrames: 1 })
    for (const t of [0, 300, 600, 900]) {
      expect(recognizer.update({ t, hands: makePair() }).map(e => e.type)).not.toContain('palm')
    }
  })

  it('fires a thumbs down once after 500 ms, and never as a fist', () => {
    const recognizer = new GestureRecognizer()
    const down = [makeHand({ pose: 'thumbsDown' })]
    expect(recognizer.update({ t: 0, hands: down })).toEqual([])
    expect(recognizer.update({ t: 300, hands: down })).toEqual([])
    expect(recognizer.update({ t: 500, hands: down })).toEqual([{ type: 'thumbsDown' }])
    expect(recognizer.update({ t: 800, hands: down })).toEqual([])
  })

  it('restarts the hold when the pose changes', () => {
    const recognizer = new GestureRecognizer()
    recognizer.update({ t: 0, hands: [makeHand({ pose: 'fist' })] })
    expect(recognizer.update({ t: 200, hands: [makeHand({ pose: 'thumbsDown' })] })).toEqual([])
    expect(recognizer.update({ t: 600, hands: [makeHand({ pose: 'thumbsDown' })] })).toEqual([])
    expect(recognizer.update({ t: 700, hands: [makeHand({ pose: 'thumbsDown' })] })).toEqual([{ type: 'thumbsDown' }])
  })
})

describe('slideToStop', () => {
  it('moves one stop for each tenth of the frame, from where the slide began', () => {
    expect(slideToStop(0.5, 1, 0.5, 1)).toBe(1)
    expect(slideToStop(0.5, 1, 0.61, 1)).toBe(2)
    expect(slideToStop(0.5, 1, 0.4, 1)).toBe(0)
    expect(slideToStop(0.5, 1, 0.75, 1)).toBe(3)
  })

  it('stays between the original and the last stop', () => {
    expect(slideToStop(0.5, 0, 0.1, 0)).toBe(0)
    expect(slideToStop(0.5, 3, 0.95, 3)).toBe(3)
  })

  it("doesn't flip on jitter around the halfway point", () => {
    expect(slideToStop(0.5, 1, 0.555, 1)).toBe(1)
    expect(slideToStop(0.5, 1, 0.545, 2)).toBe(2)
  })
})
