import type { Hand, Landmark } from '../camera/gestures'
import type { Shape } from './shapes'

type Thumb = 'tucked' | 'extended' | 'borderlineTucked' | 'borderlineExtended' | 'bentOut'
type Offset = readonly [number, number]
type MakeHandOptions = {
  shape?: Shape
  thumb?: Thumb
  cx?: number
  cy?: number
  scale?: number
  rotation?: number
  handedness?: Hand['handedness']
}

const thumbOffsets: Record<Thumb | 'pinch' | 'thumbsDown', readonly Offset[]> = {
  tucked: [[-0.25, -0.22], [-0.44, -0.44], [-0.36, -0.68], [-0.18, -0.9]],
  extended: [[-0.26, -0.3], [-0.42, -0.49], [-0.75, -0.53], [-1, -0.56]],
  borderlineTucked: [[-0.26, -0.3], [-0.4, -0.49], [-0.56, -0.6], [-0.49, -0.68]],
  borderlineExtended: [[-0.26, -0.3], [-0.29, -0.45], [-0.47, -0.55], [-0.66, -0.64]],
  bentOut: [[-0.26, -0.3], [-0.42, -0.49], [-1.17, -0.55], [-0.81, -0.63]],
  pinch: [[-0.25, -0.22], [-0.49, -0.47], [-0.8, -0.94], [-0.7, -1.37]],
  thumbsDown: [[-0.25, -0.05], [-0.4, 0.23], [-0.42, 0.76], [-0.39, 1.2]],
}

export function makeHand({
  shape = 'one',
  thumb,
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
      || (mcp === 5 && (shape === 'one' || shape === 'L' || shape === 'two' || shape === 'three'))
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

  const defaultThumb = shape === 'L' ? 'extended'
    : shape === 'pinch' || shape === 'thumbsDown' ? shape : 'tucked'
  thumbOffsets[thumb ?? defaultThumb].forEach(([x, y], i) => { landmarks[i + 1] = at(x, y) })
  return { landmarks, handedness, score: 1 }
}
