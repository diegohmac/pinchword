import type { Hand, Landmark } from '../camera/gestures'
import { CAMERA_ASPECT } from '../camera/size'

type Offset = readonly [number, number]
type MakeHandOptions = {
  shape?: 'fist' | 'thumbsDown' | 'none' | 'one' | 'two' | 'three' | 'flat' | 'grab' | 'pinch' | 'pinchTwo' | 'pinchFour'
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
  const at = (x: number, y: number, z = 0): Landmark => ({
    x: cx + (x * mirror * cos - y * sin) * scale,
    y: cy + (x * mirror * sin + y * cos) * scale,
    z: z * scale,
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
    // Two raised fingers spread apart, as in a V.
    landmarks[mcp + 3] = at(shape === 'two' && mcp === 9 ? x + 0.2 : x, extended ? -2.55 : -1.1)
  }
  // Semi closed, with the fingertips coming toward the camera.
  if (shape === 'grab') for (const [mcp, x] of fingers) {
    landmarks[mcp + 1] = at(x, -1.5, -0.2)
    landmarks[mcp + 2] = at(x, -1.7, -0.45)
    landmarks[mcp + 3] = at(x, -1.75, -0.65)
  }
  // The thumb meets two or all four fingertips, with the fingers bent out in front of the palm.
  if (shape === 'pinchTwo' || shape === 'pinchFour') for (const [mcp, x, tip] of [[5, -0.33, -0.2], [9, 0, -0.12], [13, 0.24, -0.02], [17, 0.48, 0.08]] as const) {
    if (shape === 'pinchTwo' && mcp > 9) continue
    landmarks[mcp + 1] = at(x, -1.5, -0.3)
    landmarks[mcp + 2] = at((x + tip) / 2, -1.58, -0.55)
    landmarks[mcp + 3] = at(tip, -1.5, -0.75)
  }
  if (shape === 'pinch') {
    landmarks[6] = at(-0.47, -1.62)
    landmarks[7] = at(-0.68, -1.66)
    landmarks[8] = at(-0.76, -1.42)
  }
  if (indexTip) landmarks[8] = at(...indexTip)

  const thumb = shape === 'pinch' || shape === 'thumbsDown' ? shape : 'tucked'
  thumbOffsets[thumb].forEach(([x, y], i) => { landmarks[i + 1] = at(x, y) })
  if (shape === 'pinchTwo' || shape === 'pinchFour') landmarks[4] = at(-0.2, -1.4, -0.75)
  if (pinchRatio !== undefined) {
    const tip = landmarks[8]!
    const gap = pinchRatio * scale * mirror
    landmarks[4] = { x: tip.x - gap * cos, y: tip.y - gap * sin, z: tip.z }
  }
  return { landmarks, handedness, score: 1 }
}

/** The hand turned clockwise around its wrist by true degrees. `rotation` above ignores that the image is wider than tall. */
export function turned(hand: Hand, degrees: number): Hand {
  const [cos, sin] = [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)]
  const wrist = hand.landmarks[0]!
  return {
    ...hand,
    landmarks: hand.landmarks.map(({ x, y, z }) => {
      const [dx, dy] = [(x - wrist.x) * CAMERA_ASPECT, y - wrist.y]
      return { x: wrist.x + (dx * cos - dy * sin) / CAMERA_ASPECT, y: wrist.y + dx * sin + dy * cos, z }
    }),
  }
}

/** The hand turned away from the camera around its wrist: `yaw` around the upright axis, then `pitch` around the level one, in degrees. */
export function tilted(hand: Hand, yaw: number, pitch: number): Hand {
  const [a, b] = [yaw * Math.PI / 180, pitch * Math.PI / 180]
  const wrist = hand.landmarks[0]!
  return {
    ...hand,
    landmarks: hand.landmarks.map(point => {
      let [x, y, z] = [(point.x - wrist.x) * CAMERA_ASPECT, point.y - wrist.y, (point.z - wrist.z) * CAMERA_ASPECT]
      ;[x, z] = [x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)]
      ;[y, z] = [y * Math.cos(b) - z * Math.sin(b), y * Math.sin(b) + z * Math.cos(b)]
      return { x: wrist.x + x / CAMERA_ASPECT, y: wrist.y + y, z: wrist.z + z / CAMERA_ASPECT }
    }),
  }
}

/** A fist as the camera sees one: the fingers come forward from the knuckles, then curl back under. */
export function curledFist(options: Omit<MakeHandOptions, 'shape'> = {}): Hand {
  const hand = makeHand({ ...options, shape: 'fist' })
  const { cx = 0.5, cy = 0.62, scale = 0.12, handedness = 'Left' } = options
  const mirror = handedness === 'Left' ? 1 : -1
  const at = (x: number, y: number, z: number) => ({ x: cx + x * mirror * scale, y: cy + y * scale, z: z * scale })
  for (const [mcp, x] of [[5, -0.33], [9, 0], [13, 0.24], [17, 0.48]] as const) {
    hand.landmarks[mcp + 1] = at(x, -1.15, -0.4)
    hand.landmarks[mcp + 2] = at(x, -0.95, -0.55)
    hand.landmarks[mcp + 3] = at(x, -0.75, -0.4)
  }
  hand.landmarks[4] = at(-0.2, -1, -0.6)
  return hand
}
