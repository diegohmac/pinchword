import type { Hand, Landmark } from '../camera/gestures'
import type { Shape } from './shapes'

type Offset = readonly [number, number]
type MakeHandOptions = {
  shape?: Shape | 'one' | 'two' | 'three' | 'flat' | 'pinch'
  indexTip?: Offset
  pinchRatio?: number
  cx?: number
  cy?: number
  scale?: number
  rotation?: number
  handedness?: Hand['handedness']
}

const thumbOffsets: Record<'tucked' | 'pinch' | 'thumbsDown', readonly Offset[]> = {
  tucked: [[-0.25, -0.22], [-0.44, -0.44], [-0.36, -0.68], [-0.18, -0.9]],
  pinch: [[-0.25, -0.22], [-0.49, -0.47], [-0.8, -0.94], [-0.7, -1.37]],
  thumbsDown: [[-0.25, -0.05], [-0.4, 0.23], [-0.42, 0.76], [-0.39, 1.2]],
}

export function makeHand({
  shape = 'one',
  indexTip,
  pinchRatio,
  cx = 0.5,
  cy = 0.62,
  scale = 0.12,
  rotation = 0,
  handedness = 'Left',
}: MakeHandOptions = {}): Hand {
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  const mirror = handedness === 'Left' ? 1 : -1
  const at = (x: number, y: number): Landmark => ({
    x: cx + (x * mirror * cos - y * sin) * scale,
    y: cy + (x * mirror * sin + y * cos) * scale,
    z: 0,
  })

  const landmarks = Array.from({ length: 21 }, () => at(0, 0))
  const fingers = [[5, -0.33], [9, 0], [13, 0.24], [17, 0.48]] as const
  for (const [mcp, x] of fingers) {
    const extended = shape === 'flat'
      || (mcp === 5 && (shape === 'one' || shape === 'two' || shape === 'three'))
      || (mcp === 9 && (shape === 'two' || shape === 'three' || shape === 'none'))
      || (mcp === 13 && shape === 'three')
    landmarks[mcp] = at(x, -1)
    landmarks[mcp + 1] = at(x, -1.6)
    landmarks[mcp + 2] = at(x, extended ? -2.05 : -1.43)
    landmarks[mcp + 3] = at(x, extended ? -2.55 : -1.1)
  }
  if (shape === 'pinch') {
    landmarks[6] = at(-0.47, -1.62)
    landmarks[7] = at(-0.68, -1.66)
    landmarks[8] = at(-0.76, -1.42)
  }
  if (indexTip) landmarks[8] = at(...indexTip)

  const thumb = shape === 'pinch' || shape === 'thumbsDown' ? shape : 'tucked'
  thumbOffsets[thumb].forEach(([x, y], i) => { landmarks[i + 1] = at(x, y) })
  if (pinchRatio !== undefined) {
    const tip = landmarks[8]!
    const gap = pinchRatio * scale * mirror
    landmarks[4] = { x: tip.x + gap * cos, y: tip.y + gap * sin, z: tip.z }
  }
  return { landmarks, handedness, score: 1 }
}
