import { distance, fingerExtended, isThumbsDown, type Hand } from '../camera/gestures'

export type Shape = 'one' | 'two' | 'three' | 'flat' | 'pinch' | 'L' | 'fist' | 'thumbsDown' | 'none'

export function classifyShape(hand: Hand): Shape {
  const { landmarks } = hand
  for (let index = 0; index < 21; index++) {
    const point = landmarks[index]
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return 'none'
  }

  const wrist = landmarks[0]!
  const thumbMcp = landmarks[2]!
  const thumbIp = landmarks[3]!
  const thumbTip = landmarks[4]!
  const indexMcp = landmarks[5]!
  const indexTip = landmarks[8]!
  const middleMcp = landmarks[9]!
  const pinkyMcp = landmarks[17]!
  const palmSize = distance(wrist, middleMcp)
  if (palmSize === 0) return 'none'

  const index = fingerExtended(hand, 'index')
  const middle = fingerExtended(hand, 'middle')
  const ring = fingerExtended(hand, 'ring')
  const pinky = fingerExtended(hand, 'pinky')
  if (index && middle && ring && pinky) return 'flat'
  if (index && middle && !ring && !pinky) return 'two'
  // The pinky is short, so on a real open hand it often misses the extended test. Three fingers
  // need it clearly folded, tip nearer the wrist than its middle joint; otherwise the hand is open.
  if (index && middle && ring) {
    const pinkyTip = landmarks[20]!
    const pinkyPip = landmarks[18]!
    return distance(wrist, pinkyTip) < distance(wrist, pinkyPip) ? 'three' : 'flat'
  }

  if (distance(thumbTip, indexTip) <= 0.2 * palmSize
    && distance(wrist, indexTip) >= 1.2 * palmSize
    && distance(indexMcp, indexTip) >= 0.55 * palmSize) {
    return 'pinch'
  }

  if (middle || ring || pinky) return 'none'
  if (!index) return isThumbsDown(hand) ? 'thumbsDown' : 'fist'

  // Measure along the knuckle line so either hand can turn in the image.
  const knuckleWidth = distance(pinkyMcp, indexMcp)
  if (knuckleWidth === 0) return 'none'
  const sideX = (indexMcp.x - pinkyMcp.x) / knuckleWidth
  const sideY = (indexMcp.y - pinkyMcp.y) / knuckleWidth
  const beyondIndex = (thumbTip.x - indexMcp.x) * sideX + (thumbTip.y - indexMcp.y) * sideY
  const fromThumbBase = (thumbTip.x - thumbMcp.x) * sideX + (thumbTip.y - thumbMcp.y) * sideY

  if (beyondIndex <= 0.12 * palmSize
    && Math.min(distance(thumbTip, indexMcp), distance(thumbTip, middleMcp)) <= 0.7 * palmSize) {
    return 'one'
  }

  const thumbLength = distance(thumbMcp, thumbIp) + distance(thumbIp, thumbTip)
  if (beyondIndex >= 0.35 * palmSize && fromThumbBase >= 0.35 * palmSize
    && distance(thumbMcp, thumbTip) >= 0.8 * thumbLength) {
    return 'L'
  }
  return 'none'
}
