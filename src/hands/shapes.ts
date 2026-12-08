import { distance, fingerExtended, isThumbsDown, type Hand } from '../camera/gestures'

export type Shape = 'fist' | 'thumbsDown' | 'none'
export type LevelShape = 'one' | 'two' | 'four' | null

const LEVEL_JOINTS = [0, 5, 6, 8, 9, 10, 12, 13, 14, 16, 17, 18, 20]
const FINGER_FOLDS = [[6, 8], [10, 12], [14, 16], [18, 20]] as const
export const PINCH_DOWN_RATIO = 0.22
export const PINCH_UP_RATIO = 0.38
export const PINCH_REACH = 0.45

export function levelShape(hand: Hand): LevelShape {
  const { landmarks } = hand
  if (!LEVEL_JOINTS.every(index => {
    const point = landmarks[index]
    return point && Number.isFinite(point.x) && Number.isFinite(point.y)
  })) return null

  const wrist = landmarks[0]!
  if (distance(wrist, landmarks[9]!) === 0 || !fingerExtended(hand, 'index')) return null
  const middle = fingerExtended(hand, 'middle')
  const ring = fingerExtended(hand, 'ring')
  const pinky = fingerExtended(hand, 'pinky')

  if (!ring && !pinky) return middle ? 'two' : 'one'
  if (!middle || !ring) return null

  // A short pinky can miss the extension test even when the hand is open.
  return pinky || distance(wrist, landmarks[20]!) >= distance(wrist, landmarks[18]!) ? 'four' : null
}

export function pinchRatio({ landmarks }: Hand): number | undefined {
  const [wrist, thumb, index, middle] = [landmarks[0], landmarks[4], landmarks[8], landmarks[9]]
  if (!wrist || !thumb || !index || !middle) return undefined
  const palmSize = distance(wrist, middle)
  if (palmSize === 0 || !Number.isFinite(palmSize)) return undefined
  const ratio = distance(thumb, index) / palmSize
  return Number.isFinite(ratio) ? ratio : undefined
}

export function indexReaches({ landmarks }: Hand): boolean {
  const [wrist, knuckle, index, middle] = [landmarks[0], landmarks[5], landmarks[8], landmarks[9]]
  if (!wrist || !knuckle || !index || !middle) return false
  const palmSize = distance(wrist, middle)
  const reach = distance(knuckle, index)
  return palmSize > 0 && Number.isFinite(reach) && reach >= PINCH_REACH * palmSize
}

export function classifyShape(hand: Hand, pinchDownRatio = PINCH_DOWN_RATIO): Shape {
  const { landmarks } = hand
  for (let index = 0; index < 21; index++) {
    const point = landmarks[index]
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return 'none'
  }

  const wrist = landmarks[0]!
  if (distance(wrist, landmarks[9]!) === 0) return 'none'
  if ((pinchRatio(hand) ?? Infinity) < pinchDownRatio && indexReaches(hand)) return 'none'
  if (fingerExtended(hand, 'index') || fingerExtended(hand, 'middle')
    || fingerExtended(hand, 'ring') || fingerExtended(hand, 'pinky')) return 'none'
  if (isThumbsDown(hand)) return 'thumbsDown'
  return FINGER_FOLDS.every(([joint, tip]) => distance(wrist, landmarks[tip]!) < distance(wrist, landmarks[joint]!))
    ? 'fist'
    : 'none'
}
