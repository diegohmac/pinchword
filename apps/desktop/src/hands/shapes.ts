import { distance, fingerExtended, isThumbsDown, type Hand } from '../camera/gestures'
import { CAMERA_ASPECT } from '../camera/size'

export type LevelShape = 'one' | 'two' | 'four' | null

const LEVEL_JOINTS = [0, 5, 6, 8, 9, 10, 12, 13, 14, 16, 17, 18, 20]
export const PINCH_DOWN_RATIO = 0.22
export const PINCH_UP_RATIO = 0.38
/** With the middle finger this far from thumb and index a pinch starts as the index alone, and this far keeps it one. */
export const PINCH_APART = 0.45
export const PINCH_TOGETHER = 0.28
/**
 * With the middle finger in the pinch, the fingertips have to be this far from their knuckles for it to start,
 * and this far for it to go on. In a closing hand they go on in.
 */
export const GATHER_REACH = 0.35
export const GATHER_HOLD_REACH = 0.28
/** Several fingertips can't all touch the thumb, so a pinch with more than the index starts a little earlier. */
export const GATHER_DOWN_RATIO = 0.28
const FOLDED_REACH = 0.5
/** Every finger bent at least this far at its middle joint, in degrees, is a fist. A pinch keeps the index straighter. */
const FIST_CURL = 120
/** Every fingertip within this many hand sizes of the middle of the palm is a fist. A pinch holds the index tip out. */
const TUCKED = 0.75
/** Across the knuckles to palm length, as in the pointer, so a hand turned edge on keeps its size. */
const PALM_PER_SPAN = 1.3
/** Thumb and fingers this far apart, or more, read as an open hand for the pointer ring. */
export const PINCH_OPEN_RATIO = 0.7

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

/**
 * How far the thumb is from the fingers it pinches. With the middle finger next to the index the thumb
 * often lands on that one or between the two, so the nearer one counts.
 */
export function pinchGap(hand: Hand): number | undefined {
  const index = pinchRatio(hand)
  if (index === undefined || index > PINCH_UP_RATIO) return index
  const [wrist, knuckle, thumb, middle] = [hand.landmarks[0]!, hand.landmarks[9]!, hand.landmarks[4]!, hand.landmarks[12]]
  const other = middle ? distance(thumb, middle) / distance(wrist, knuckle) : NaN
  return Number.isFinite(other) ? Math.min(index, other) : index
}

/**
 * How far the middle fingertip is from the nearer of thumb and index, in palm lengths. Well apart, only the
 * index is pinching. Close, it's a pinch with more fingers, or a hand that's closing.
 */
export function pinchApart({ landmarks }: Hand): number {
  const [wrist, knuckle, thumb, index, middle] = [landmarks[0], landmarks[9], landmarks[4], landmarks[8], landmarks[12]]
  if (!wrist || !knuckle || !thumb || !index || !middle) return 0
  const apart = Math.min(distance(index, middle), distance(thumb, middle)) / distance(wrist, knuckle)
  return Number.isFinite(apart) ? apart : 0
}

/** How far the index fingertip is from its knuckle, in palm lengths. */
export function indexReach({ landmarks }: Hand): number {
  const [wrist, knuckle, tip, middle] = [landmarks[0], landmarks[5], landmarks[8], landmarks[9]]
  return wrist && knuckle && tip && middle ? distance(knuckle, tip) / distance(wrist, middle) : 0
}

/**
 * How far each finger bends at its middle joint, in degrees, without the thumb. Depth counts, so a finger
 * curled toward the camera reads as bent too. A straight finger is under about 12, a fist over about 130.
 */
export function fingerCurls({ landmarks }: Hand): number[] | undefined {
  const curls = [5, 9, 13, 17].map(knuckle => {
    const [a, b, c] = [landmarks[knuckle], landmarks[knuckle + 1], landmarks[knuckle + 3]]
    if (!a || !b || !c) return NaN
    const u = [(b.x - a.x) * CAMERA_ASPECT, b.y - a.y, (b.z - a.z) * CAMERA_ASPECT] as const
    const v = [(c.x - b.x) * CAMERA_ASPECT, c.y - b.y, (c.z - b.z) * CAMERA_ASPECT] as const
    const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v))
    return Math.acos(Math.min(1, Math.max(-1, cos))) * 180 / Math.PI
  })
  return curls.every(Number.isFinite) ? curls : undefined
}

/** Index and middle fingertips still out in front, as in a pinch with several fingers and unlike a closed or resting hand. */
export function fingersReach(hand: Hand, reach = GATHER_REACH): boolean {
  const [wrist, knuckle, tip] = [hand.landmarks[0], hand.landmarks[9], hand.landmarks[12]]
  if (!wrist || !knuckle || !tip) return false
  return (indexReach(hand) + distance(knuckle, tip) / distance(wrist, knuckle)) / 2 >= reach
}

/** Thumb and fingers touching, or about to, with the index alone or with the fingers next to it. */
export function pinchClosing(hand: Hand): boolean {
  return (pinchGap(hand) ?? Infinity) < PINCH_UP_RATIO && (pinchApart(hand) >= PINCH_TOGETHER || fingersReach(hand))
}

/** Index and middle both curled in, as in a fist or a thumbs down. */
export function handFolded(hand: Hand): boolean {
  const [wrist, knuckle, tip] = [hand.landmarks[0], hand.landmarks[9], hand.landmarks[12]]
  if (!wrist || !knuckle || !tip) return false
  return indexReach(hand) < FOLDED_REACH && distance(knuckle, tip) < FOLDED_REACH * distance(wrist, knuckle)
}

/**
 * Every fingertip curled in over the palm. Measured in depth too and against the larger of palm length and
 * knuckle span, so it holds however the hand turns.
 */
export function fingersTucked({ landmarks }: Hand): boolean {
  const points = [0, 5, 9, 13, 17, 8, 12, 16, 20].map(index => {
    const point = landmarks[index]
    return point && { x: point.x * CAMERA_ASPECT, y: point.y, z: point.z * CAMERA_ASPECT }
  })
  if (!points.every(point => point && [point.x, point.y, point.z].every(Number.isFinite))) return false
  const [wrist, index, middle, ring, pinky, ...tips] = points as { x: number; y: number; z: number }[]
  const palm = [wrist!, index!, middle!, ring!, pinky!]
  const center = { x: mean(palm.map(p => p.x)), y: mean(palm.map(p => p.y)), z: mean(palm.map(p => p.z)) }
  const size = Math.max(span(wrist!, middle!), span(index!, pinky!) * PALM_PER_SPAN)
  return size > 0 && tips.every(tip => span(tip, center) < TUCKED * size)
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
const span = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/**
 * A closed hand: every finger curled in, and not a thumbs down, which leaves. Either reading will do, since
 * each can fail at some angle: fingertips over the palm, or every finger bent far at its middle joint. How
 * close the tips look to their knuckles on the image isn't used: a tilted pinch looks the same.
 */
export function handFist(hand: Hand): boolean {
  if (isThumbsDown(hand)) return false
  return fingersTucked(hand) || (fingerCurls(hand)?.every(curl => curl >= FIST_CURL) ?? false)
}

/** Any finger held out straight. */
export function fingerOut(hand: Hand): boolean {
  return (['index', 'middle', 'ring', 'pinky'] as const).some(finger => fingerExtended(hand, finger))
}

/** How close the thumb is to the fingers, from 0 (open) to 1 (touching), so the ring can show a click coming. */
export function pinchProgress(hand: Hand): number {
  const ratio = pinchGap(hand)
  if (ratio === undefined || (pinchApart(hand) < PINCH_TOGETHER && !fingersReach(hand))) return 0
  return Math.min(1, Math.max(0, (PINCH_OPEN_RATIO - ratio) / (PINCH_OPEN_RATIO - PINCH_DOWN_RATIO)))
}
