import { distance, fingerExtended, matchHands, type Hand, type HandFrame, type Landmark } from '../camera/gestures'
import { classifyShape, type Shape } from './shapes'

type Point = Pick<Landmark, 'x' | 'y'>
type Unit = 'word' | 'sentence' | 'paragraph'

export type HandsEvent =
  | { type: 'browse'; unit: Unit; x: number; y: number; heldMs: number }
  | { type: 'pinch'; x: number; y: number }
  | { type: 'open'; openedAt: number }
  | { type: 'pointL'; angle: number; x: number; y: number }
  | { type: 'spanStart' }
  /** hands: the distance between the two index fingertips, in hand lengths. */
  | { type: 'spanMove'; hands: number }
  | { type: 'spanEnd' }
  | { type: 'fist'; closedAt: number }
  | { type: 'thumbsDown' }

export type HandsRecognizerOptions = {
  entryFrames: number
  entryMs: number
  browseExitFrames: number
  spanEntryFrames: number
  spanLossMs: number
  pinchHoldMs: number
  fistHoldMs: number
  openHoldMs: number
  thumbsDownHoldMs: number
  smoothing: number
}

export const DEFAULT_HANDS_RECOGNIZER_OPTIONS: Readonly<HandsRecognizerOptions> = {
  entryFrames: 3,
  entryMs: 150,
  browseExitFrames: 2,
  spanEntryFrames: 4,
  spanLossMs: 250,
  pinchHoldMs: 150,
  fistHoldMs: 300,
  openHoldMs: 500,
  thumbsDownHoldMs: 500,
  smoothing: 0.4,
}

const browseUnits = ['word', 'sentence', 'paragraph'] as const
const unitByShape: Partial<Record<Shape, Unit>> = { one: 'word', two: 'sentence', three: 'paragraph' }

type BrowseTrack = { since: number; frames: number; misses: number; tip?: Point }
type PointLTrack = { tip: Point; direction: Point }
type HeldPose = 'pinch' | 'fist' | 'thumbsDown' | 'flat'
type Hold = { pose: HeldPose; since: number; fired: boolean }
type PosedHand = { hand: Hand; shape: Shape }

/**
 * Real hands flicker between L, one finger and an unclassified shape as the thumb drifts while
 * the hand turns. A hand pointing only its index finger can carry on an L that already started.
 */
function pointsLikeL({ hand, shape }: PosedHand): boolean {
  if (shape === 'L' || shape === 'one') return true
  return shape === 'none' && fingerExtended(hand, 'index')
    && !fingerExtended(hand, 'middle') && !fingerExtended(hand, 'ring') && !fingerExtended(hand, 'pinky')
}
type TrackedHand = { handedness: Hand['handedness']; wrist: Point; hold: Hold | undefined }

function initialState() {
  return {
    browse: {} as Partial<Record<Unit, BrowseTrack>>,
    pointLFrames: 0,
    pointL: undefined as PointLTrack | undefined,
    spanFrames: 0,
    spanDistance: undefined as number | undefined, // in hand lengths
    spanActive: false,
    spanMissingSince: undefined as number | undefined,
    trackedHands: [] as TrackedHand[],
    missingPinches: [] as TrackedHand[],
  }
}

export class HandsRecognizer {
  private readonly options: HandsRecognizerOptions
  private state = initialState()

  constructor(options?: Partial<HandsRecognizerOptions>) {
    this.options = { ...DEFAULT_HANDS_RECOGNIZER_OPTIONS, ...options }
  }

  reset(): void {
    this.state = initialState()
  }

  update({ t, hands }: HandFrame): HandsEvent[] {
    const poses = hands.map(hand => ({ hand, shape: classifyShape(hand) }))
    const solo = poses.length === 1 ? poses[0] : undefined
    const events: HandsEvent[] = []
    this.updateSpan(t, poses, events)
    this.updateBrowse(t, solo, events)
    this.updatePointL(solo, events)
    this.updateHolds(t, poses, events)
    return events
  }

  private smooth(previous: number, current: number): number {
    return previous + this.options.smoothing * (current - previous)
  }

  private smoothPoint(previous: Point | undefined, current: Point): Point {
    return {
      x: previous ? this.smooth(previous.x, current.x) : current.x,
      y: previous ? this.smooth(previous.y, current.y) : current.y,
    }
  }

  private updateBrowse(t: number, solo: PosedHand | undefined, events: HandsEvent[]): void {
    const unit = solo && unitByShape[solo.shape]
    const tip = solo?.hand.landmarks[unit === 'paragraph' ? 12 : 8]
    const { browse } = this.state

    for (const candidate of browseUnits) {
      const prior = browse[candidate]
      if (candidate !== unit || !tip) {
        if (prior) {
          prior.frames = 0
          if (++prior.misses >= this.options.browseExitFrames) delete browse[candidate]
        }
        continue
      }

      const track = browse[candidate] ??= { since: t, frames: 0, misses: 0 }
      track.misses = 0
      // A shape passed through on the way to another (one finger opening to a hand) is brief, so
      // a browse starts only once its shape has held for a moment.
      if (!track.tip && (++track.frames < this.options.entryFrames || t - track.since < this.options.entryMs)) continue

      track.tip = this.smoothPoint(track.tip, tip)
      events.push({ type: 'browse', unit: candidate, ...track.tip, heldMs: t - track.since })
    }
  }

  private updatePointL(solo: PosedHand | undefined, events: HandsEvent[]): void {
    const state = this.state
    const started = state.pointL !== undefined || state.pointLFrames > 0
    if (!solo || !(solo.shape === 'L' || (started && pointsLikeL(solo)))) {
      state.pointLFrames = 0
      state.pointL = undefined
      return
    }
    // Only a clear L counts toward entry; a loose one keeps the count.
    if (!state.pointL && (solo.shape !== 'L' || ++state.pointLFrames < this.options.entryFrames)) return

    const tip = solo.hand.landmarks[8]!
    const mcp = solo.hand.landmarks[5]!
    const dx = tip.x - mcp.x
    const dy = mcp.y - tip.y
    const length = Math.hypot(dx, dy)
    state.pointL = {
      tip: this.smoothPoint(state.pointL?.tip, tip),
      direction: this.smoothPoint(state.pointL?.direction, { x: dx / length, y: dy / length }),
    }
    const { direction, tip: smoothedTip } = state.pointL
    events.push({ type: 'pointL', angle: Math.atan2(direction.y, direction.x), ...smoothedTip })
  }

  private updateSpan(t: number, poses: PosedHand[], events: HandsEvent[]): void {
    const state = this.state
    if (state.spanActive) {
      if (poses.length < 2) state.spanMissingSince ??= t
      const spanLost = state.spanMissingSince !== undefined
        && t - state.spanMissingSince > this.options.spanLossMs
      if (spanLost) {
        state.spanActive = false
        state.spanDistance = undefined
        state.spanFrames = 0
        events.push({ type: 'spanEnd' })
      }
      if (spanLost || poses.length >= 2) state.spanMissingSince = undefined
    }

    const [first, second] = poses
    // Any two hands measure the span: real second hands rarely read as a clean L, and the line
    // between the index tips is drawn whenever two hands show. A fist (keep) or thumbs down (undo)
    // pauses it.
    const measures = (p: PosedHand | undefined) => p !== undefined && p.shape !== 'fist' && p.shape !== 'thumbsDown'
    const qualifies = poses.length === 2 && measures(first) && measures(second)
    if (!qualifies || !first || !second) {
      // Changing pose pauses the span while both hands stay in view.
      if (!state.spanActive) {
        state.spanFrames = 0
        state.spanDistance = undefined
      }
      return
    }

    // Measured in hand lengths (wrist to middle knuckle), so it reads the same at any distance
    // from the camera.
    const handLength = (distance(first.hand.landmarks[0]!, first.hand.landmarks[9]!)
      + distance(second.hand.landmarks[0]!, second.hand.landmarks[9]!)) / 2
    if (handLength === 0) return
    const rawDistance = distance(first.hand.landmarks[8]!, second.hand.landmarks[8]!) / handLength
    state.spanDistance = state.spanDistance === undefined
      ? rawDistance
      : this.smooth(state.spanDistance, rawDistance)
    if (!state.spanActive) {
      if (++state.spanFrames < this.options.spanEntryFrames) return
      state.spanActive = true
      events.push({ type: 'spanStart' })
    }
    events.push({ type: 'spanMove', hands: state.spanDistance })
  }

  private updateHolds(t: number, poses: PosedHand[], events: HandsEvent[]): void {
    const state = this.state
    const visible = poses.flatMap(({ hand, shape }) => {
      const wrist = hand.landmarks[0]
      return wrist ? [{ hand, shape, handedness: hand.handedness, wrist }] : []
    })
    const priorByHand = matchHands(visible, state.trackedHands)
    const returningPinch = matchHands(visible.filter(hand => !priorByHand.has(hand)), state.missingPinches)
    const seen = new Set([...priorByHand.values(), ...returningPinch.values()])

    // A fired pinch remains latched while its hand is out of frame.
    state.missingPinches = [...state.trackedHands, ...state.missingPinches].filter(
      hand => hand.hold?.pose === 'pinch' && hand.hold.fired && !seen.has(hand),
    )
    state.trackedHands = visible.map(observed => {
      const { hand, shape, handedness, wrist } = observed
      const prior = (priorByHand.get(observed) ?? returningPinch.get(observed))?.hold
      // An open hand only counts alone: raising both hands into view is not a request.
      const pose = shape === 'pinch' || shape === 'fist' || shape === 'thumbsDown' || (shape === 'flat' && visible.length === 1)
        ? shape
        : undefined
      // An open hand can read as three fingers for a frame; that doesn't restart its hold.
      const keepsOpen = prior?.pose === 'flat' && shape === 'three' && visible.length === 1
      const hold = keepsOpen ? prior : pose ? (prior?.pose === pose ? prior : { pose, since: t, fired: false }) : undefined
      if (hold && !hold.fired && t - hold.since >= this.holdMs(hold.pose)) {
        hold.fired = true
        if (hold.pose === 'pinch') {
          const thumb = hand.landmarks[4]!
          const index = hand.landmarks[8]!
          events.push({ type: 'pinch', x: (thumb.x + index.x) / 2, y: (thumb.y + index.y) / 2 })
        } else if (hold.pose === 'flat') {
          events.push({ type: 'open', openedAt: hold.since })
        } else {
          events.push(hold.pose === 'fist' ? { type: 'fist', closedAt: hold.since } : { type: 'thumbsDown' })
        }
      }
      return { handedness, wrist, hold }
    })
  }

  private holdMs(pose: HeldPose): number {
    const { pinchHoldMs, fistHoldMs, openHoldMs, thumbsDownHoldMs } = this.options
    if (pose === 'pinch') return pinchHoldMs
    if (pose === 'flat') return openHoldMs
    return pose === 'fist' ? fistHoldMs : thumbsDownHoldMs
  }
}
