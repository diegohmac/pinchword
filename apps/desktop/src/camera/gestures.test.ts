import { describe, expect, it } from 'vitest'
import { fingerExtended, isThumbsDown } from './gestures'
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

describe('finger and pose classification', () => {
  it.each([0.06, 0.18])('classifies an open hand, a point and a fist at scale %s', scale => {
    const fingers = ['index', 'middle', 'ring', 'pinky'] as const
    const open = makeHand({ pose: 'open', scale })
    const point = makeHand({ pose: 'point', scale })
    const fist = makeHand({ pose: 'fist', scale })

    expect(fingers.map(finger => fingerExtended(open, finger))).toEqual([true, true, true, true])
    expect(fingers.map(finger => fingerExtended(point, finger))).toEqual([true, false, false, false])
    expect(fingers.map(finger => fingerExtended(fist, finger))).toEqual([false, false, false, false])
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

describe('thumbs down', () => {
  it('tells a thumbs down from an open hand, a pointing hand and a fist', () => {
    const [open, point, fist, down] = (['open', 'point', 'fist', 'thumbsDown'] as const).map(pose => makeHand({ pose }))
    expect([open, point, fist, down].map(hand => isThumbsDown(hand!))).toEqual([false, false, false, true])
  })
})
