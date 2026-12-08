import { matchHands, type Hand, type HandFrame } from '../camera/gestures.ts'
import { OneEuro } from './oneEuro.ts'
import { classifyShape, indexReaches, levelShape, pinchRatio, PINCH_UP_RATIO, type LevelShape } from './shapes.ts'

export type Point = { x: number; y: number }
export type ViewportPoint = Point & { t: number }
export type HandPoint = ViewportPoint & { shape: LevelShape; pinching: boolean; closed: boolean }
export type PointerEvent = ({ type: 'point' } & HandPoint) | { type: 'lost'; t: number }

export const POINTER_BOX = { left: 0.2, top: 0.25, width: 0.6, height: 0.5 }
export const POINTER_LOSS_MS = 250

type ObservedHand = { hand: Hand; handedness: Hand['handedness']; wrist: Point; point: Point; baseX: number }

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

export function toScreen(point: Point): Point {
  return {
    x: clamp01((point.x - POINTER_BOX.left) / POINTER_BOX.width),
    y: clamp01((point.y - POINTER_BOX.top) / POINTER_BOX.height),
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
      const point = landmarks[8]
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
      owner = visible.find(hand => matches.get(hand) === this.owner)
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
      pinching: (pinchRatio(owner.hand) ?? Infinity) < PINCH_UP_RATIO && indexReaches(owner.hand),
      closed: classifyShape(owner.hand) === 'fist',
    }]
  }
}
