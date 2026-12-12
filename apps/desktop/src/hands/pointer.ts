import { distance, matchHands, type Hand, type HandFrame } from '../camera/gestures.ts'
import { CAMERA_ASPECT } from '../camera/size.ts'
import { OneEuro } from './oneEuro.ts'
import { fingerOut, handFist, levelShape, pinchClosing, pinchProgress, type LevelShape } from './shapes.ts'

export type Point = { x: number; y: number }
export type ViewportPoint = Point & { t: number }
/** Where the knuckles really are, unfiltered and past the screen edges too. `size` is the palm length in the same units. */
export type HandMotion = Point & { size: number }
/**
 * `pinch` runs from 0 (thumb and fingers apart) to 1 (touching), for the ring's feedback. `fist` starts a scroll at an edge, and the scroll goes on until `open`, a finger held out.
 * `hand` is what the dial reads.
 */
export type HandPoint = ViewportPoint & { shape: LevelShape; pinching: boolean; pinch: number; fist: boolean; open: boolean; hand?: Hand }
export type PointerEvent = ({ type: 'point' } & HandPoint) | { type: 'lost'; t: number }

// The box in the camera image that maps to the whole screen. The knuckles sit lower than the
// fingertip did, so the box sits lower too.
export const POINTER_BOX = { left: 0.2, top: 0.3, width: 0.6, height: 0.45 }
export const POINTER_LOSS_MS = 250
/** Across the knuckles to palm length, so a palm tilted at the camera doesn't shrink the hand. */
const PALM_PER_KNUCKLE_SPAN = 1.3
const RELABEL_REACH = 2

type ObservedHand = { hand: Hand; handedness: Hand['handedness']; wrist: Point; point: Point; baseX: number }

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/**
 * The pointer follows the base of the index and middle fingers. Unlike the fingertip, they barely
 * move when the hand pinches or changes its finger count, so the target stays put while you click.
 */
export function knuckles({ landmarks }: Hand): Point | undefined {
  const [index, middle] = [landmarks[5], landmarks[9]]
  return index && middle ? { x: (index.x + middle.x) / 2, y: (index.y + middle.y) / 2 } : undefined
}

export function toScreen(point: Point): Point {
  return {
    x: clamp01((point.x - POINTER_BOX.left) / POINTER_BOX.width),
    y: clamp01((point.y - POINTER_BOX.top) / POINTER_BOX.height),
  }
}

/** In frame heights, so sideways and up and down compare fairly whatever the window's shape. */
export function handMotion({ landmarks }: Hand, point: Point): HandMotion {
  const square = landmarks.map(({ x, y }) => ({ x: x * CAMERA_ASPECT, y }))
  const [wrist, index, middle, pinky] = [square[0], square[5], square[9], square[17]]
  return {
    x: point.x * CAMERA_ASPECT,
    y: point.y,
    size: wrist && index && middle && pinky
      ? Math.max(distance(wrist, middle), distance(index, pinky) * PALM_PER_KNUCKLE_SPAN) : 0,
  }
}

export class HandPointer {
  private owner: ObservedHand | undefined
  private others: ObservedHand[] = []
  private missingSince: number | undefined
  private readonly x = new OneEuro()
  private readonly y = new OneEuro()

  get pointingHand(): Hand | undefined {
    return this.owner?.hand
  }

  reset(): void {
    this.owner = undefined
    this.others = []
    this.missingSince = undefined
    this.x.reset()
    this.y.reset()
  }

  update({ hands, t }: HandFrame): PointerEvent[] {
    const visible = hands.flatMap((hand): ObservedHand[] => {
      const { landmarks, handedness } = hand
      const wrist = landmarks[0]
      const point = knuckles(hand)
      return wrist && point && [wrist.x, wrist.y, point.x, point.y].every(Number.isFinite)
        ? [{ hand, handedness, wrist, point, baseX: landmarks[5]?.x ?? wrist.x }] : []
    })

    let owner: ObservedHand | undefined
    if (this.owner) {
      if (this.missingSince !== undefined && t - this.missingSince > POINTER_LOSS_MS) {
        this.reset()
        return [{ type: 'lost', t }]
      }

      // Include the other hand so it cannot inherit ownership simply by sharing a label.
      const matches = matchHands(visible, [this.owner, ...this.others])
      owner = visible.find(hand => matches.get(hand) === this.owner) ?? this.relabeled(visible, matches)
      if (!owner) {
        this.missingSince ??= t
        this.others = visible.length ? visible : this.others
        return []
      }
    } else {
      // MediaPipe's labels assume a mirrored image and can be swapped on raw webcam frames, so the
      // writer's right hand is found by position: x already grows to the writer's right.
      owner = visible.reduce<ObservedHand | undefined>((best, hand) => (!best || hand.baseX > best.baseX ? hand : best), undefined)
      if (!owner) return []
    }

    this.owner = owner
    this.others = visible.filter(hand => hand !== owner)
    this.missingSince = undefined
    const { x, y } = toScreen(owner.point)
    return [{
      type: 'point', x: this.x.update(x, t), y: this.y.update(y, t), t,
      shape: levelShape(owner.hand),
      pinching: pinchClosing(owner.hand),
      pinch: pinchProgress(owner.hand),
      fist: handFist(owner.hand),
      open: fingerOut(owner.hand),
      hand: owner.hand,
    }]
  }

  /** A hand seen edge on can switch between Left and Right from one frame to the next. */
  private relabeled(visible: ObservedHand[], matches: ReturnType<typeof matchHands>): ObservedHand | undefined {
    const { wrist, hand } = this.owner!
    const reach = RELABEL_REACH * handMotion(hand, wrist).size
    return visible.find(other => !matches.has(other)
      && Math.hypot((other.wrist.x - wrist.x) * CAMERA_ASPECT, other.wrist.y - wrist.y) <= reach)
  }
}
