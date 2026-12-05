export type Landmark = { x: number; y: number; z: number }
export type Hand = { landmarks: Landmark[]; handedness: 'Left' | 'Right'; score: number }
export type HandFrame = { t: number; hands: Hand[] }

export type GestureEvent =
  | { type: 'point'; x: number; y: number }
  | { type: 'spanStart' }
  | { type: 'spanMove'; ratio: number }
  | { type: 'spanEnd' }
  /** A hand held closed. `closedAt` is when it closed, since closing a hand moves the fingertip. */
  | { type: 'fist'; closedAt: number }
  | { type: 'palm' }
  | { type: 'thumbsDown' }
  | { type: 'handsLowered' }

export type Finger = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky'

export type RecognizerOptions = {
  entryFrames: number
  exitFrames: number
  spanEntryFrames: number
  spanLossMs: number
  fistHoldMs: number
  palmHoldMs: number
  thumbsDownHoldMs: number
  loweredMs: number
  smoothing: number
}

type NonThumbFinger = Exclude<Finger, 'thumb'>
type Point = Pick<Landmark, 'x' | 'y'>

const fingerJoints = {
  index: [5, 6, 8],
  middle: [9, 10, 12],
  ring: [13, 14, 16],
  pinky: [17, 18, 20],
} as const

const fingers = ['index', 'middle', 'ring', 'pinky'] as const

const defaults: RecognizerOptions = {
  entryFrames: 3,
  exitFrames: 3,
  spanEntryFrames: 4,
  spanLossMs: 250,
  fistHoldMs: 300,
  palmHoldMs: 500,
  thumbsDownHoldMs: 500,
  loweredMs: 500,
  smoothing: 0.4,
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function classifyFinger(hand: Hand, finger: NonThumbFinger): boolean | undefined {
  const [mcpIndex, pipIndex, tipIndex] = fingerJoints[finger]
  const { landmarks } = hand
  const wrist = landmarks[0]
  const middleMcp = landmarks[fingerJoints.middle[0]]
  const mcp = landmarks[mcpIndex]
  const pip = landmarks[pipIndex]
  const tip = landmarks[tipIndex]
  if (!wrist || !middleMcp || !mcp || !pip || !tip) return undefined

  const palmSize = distance(wrist, middleMcp)
  return distance(wrist, tip) > distance(wrist, pip) * 1.15
    && distance(tip, mcp) > 0.55 * palmSize
}

export function fingerExtended(hand: Hand, finger: NonThumbFinger): boolean {
  return classifyFinger(hand, finger) === true
}

export function isPointing(hand: Hand): boolean {
  return fingers.every(finger => classifyFinger(hand, finger) === (finger === 'index'))
}

function fingersCurled(hand: Hand): boolean {
  return fingers.every(finger => classifyFinger(hand, finger) === false)
}

/** Fingers curled with the thumb pointing down: its tip is the lowest point of the hand, well below its base. */
export function isThumbsDown(hand: Hand): boolean {
  const lms = hand.landmarks
  const [wrist, thumbMcp, tip, middleMcp] = [lms[0], lms[2], lms[4], lms[fingerJoints.middle[0]]]
  if (!wrist || !thumbMcp || !tip || !middleMcp || !fingersCurled(hand)) return false
  if (tip.y - thumbMcp.y < 0.6 * distance(wrist, middleMcp)) return false
  return lms.every((p, i) => i === 4 || p.y < tip.y)
}

export function isFist(hand: Hand): boolean {
  return fingersCurled(hand) && !isThumbsDown(hand)
}

export function isOpenPalm(hand: Hand): boolean {
  return fingers.every(finger => classifyFinger(hand, finger) === true)
}

function spanTipDistance(hands: Hand[]): number | undefined {
  if (hands.length !== 2) return undefined
  const [left, right] = [...hands].sort(
    (a, b) => (a.landmarks[0]?.x ?? 0) - (b.landmarks[0]?.x ?? 0),
  )
  if (!left || !right || !fingerExtended(left, 'index') || !fingerExtended(right, 'index')) {
    return undefined
  }
  const leftTip = left.landmarks[fingerJoints.index[2]]
  const rightTip = right.landmarks[fingerJoints.index[2]]
  return leftTip && rightTip ? distance(leftTip, rightTip) : undefined
}

type HeldPose = 'fist' | 'palm' | 'thumbsDown'
type Hold = { pose: HeldPose; since: number; fired: boolean }
type ObservedHand = { handedness: Hand['handedness']; wrist: Point }
type TrackedHand = ObservedHand & { hold: Hold | undefined }

// Two raised open hands are a span, so an open palm only counts when it's the only hand in view.
function heldPose(hand: Hand, handCount: number): HeldPose | undefined {
  if (isThumbsDown(hand)) return 'thumbsDown'
  if (isFist(hand)) return 'fist'
  if (handCount === 1 && isOpenPalm(hand)) return 'palm'
  return undefined
}

export function matchHands<PreviousHand extends ObservedHand>(
  visible: ObservedHand[],
  previous: PreviousHand[],
): Map<ObservedHand, PreviousHand> {
  const priorByHand = new Map<ObservedHand, PreviousHand>()
  for (const label of ['Left', 'Right'] as const) {
    const current = visible.filter(hand => hand.handedness === label)
    const prior = previous.filter(hand => hand.handedness === label)
    if (!current.length || !prior.length) continue

    // If both hands share a label, preserve their wrist order across frames.
    if (current.length === prior.length) {
      current.sort((a, b) => a.wrist.x - b.wrist.x)
      prior.sort((a, b) => a.wrist.x - b.wrist.x)
      current.forEach((hand, index) => {
        const match = prior[index]
        if (match) priorByHand.set(hand, match)
      })
      continue
    }

    // When one of the hands sharing a label appears or disappears, match the closest wrist.
    const matches = current.flatMap(hand =>
      prior.map(match => ({ hand, match, distance: distance(hand.wrist, match.wrist) })),
    ).sort((a, b) => a.distance - b.distance)
    const closest = matches[0]
    if (closest) priorByHand.set(closest.hand, closest.match)
  }
  return priorByHand
}

function initialState() {
  return {
    pointFrames: 0,
    pointMisses: 0,
    pointTip: undefined as Point | undefined,
    spanFrames: 0,
    spanDistance: undefined as number | undefined,
    spanBaseline: undefined as number | undefined,
    spanMissingSince: undefined as number | undefined,
    noHandsSince: undefined as number | undefined,
    loweringArmed: false,
    trackedHands: [] as TrackedHand[],
  }
}

export class GestureRecognizer {
  private readonly options: RecognizerOptions
  private state = initialState()

  constructor(opts?: Partial<RecognizerOptions>) {
    this.options = { ...defaults, ...opts }
  }

  reset(): void {
    this.state = initialState()
  }

  update({ t, hands }: HandFrame): GestureEvent[] {
    const events: GestureEvent[] = []
    const handsLowered = this.updateHandsLowered(t, hands.length)
    this.updateSpan(t, hands, handsLowered, events)
    this.updatePoint(hands, events)
    this.updateHolds(t, hands, events)
    if (handsLowered) events.push({ type: 'handsLowered' })
    return events
  }

  private smooth(previous: number, current: number): number {
    return previous + this.options.smoothing * (current - previous)
  }

  private updatePoint(hands: Hand[], events: GestureEvent[]): void {
    const state = this.state
    const hand = hands.length === 1 ? hands[0] : undefined
    const tip = hand && isPointing(hand) ? hand.landmarks[fingerJoints.index[2]] : undefined

    if (!tip) {
      state.pointFrames = 0
      if (state.pointTip && ++state.pointMisses >= this.options.exitFrames) {
        state.pointTip = undefined
      }
      return
    }

    state.pointMisses = 0
    if (state.pointTip) {
      state.pointTip = {
        x: this.smooth(state.pointTip.x, tip.x),
        y: this.smooth(state.pointTip.y, tip.y),
      }
    } else {
      if (++state.pointFrames < this.options.entryFrames) return
      state.pointTip = { x: tip.x, y: tip.y }
    }
    events.push({ type: 'point', ...state.pointTip })
  }

  private updateSpan(t: number, hands: Hand[], handsLowered: boolean, events: GestureEvent[]): void {
    const state = this.state
    if (state.spanBaseline !== undefined) {
      if (hands.length < 2) state.spanMissingSince ??= t
      const spanLost = state.spanMissingSince !== undefined
        && t - state.spanMissingSince > this.options.spanLossMs
      if (spanLost || handsLowered) {
        state.spanBaseline = undefined
        state.spanDistance = undefined
        state.spanFrames = 0
        events.push({ type: 'spanEnd' })
      }
      if (spanLost || handsLowered || hands.length >= 2) state.spanMissingSince = undefined
    }

    const rawDistance = spanTipDistance(hands)
    if (rawDistance === undefined) {
      // A curl pauses an active span. Only a gap during entry clears the filter.
      if (state.spanBaseline === undefined) {
        state.spanFrames = 0
        state.spanDistance = undefined
      }
      return
    }

    state.spanDistance = state.spanDistance === undefined
      ? rawDistance
      : this.smooth(state.spanDistance, rawDistance)
    if (state.spanBaseline === undefined) {
      if (++state.spanFrames < this.options.spanEntryFrames || state.spanDistance < 0.02) return
      state.spanBaseline = state.spanDistance
      events.push({ type: 'spanStart' })
    }
    events.push({ type: 'spanMove', ratio: state.spanDistance / state.spanBaseline })
  }

  private updateHolds(t: number, hands: Hand[], events: GestureEvent[]): void {
    const visible = hands.flatMap(hand => {
      const wrist = hand.landmarks[0]
      return wrist ? [{ handedness: hand.handedness, wrist: { x: wrist.x, y: wrist.y }, hand }] : []
    })
    const priorByHand = matchHands(visible, this.state.trackedHands)
    this.state.trackedHands = visible.map(observed => {
      const { hand, handedness, wrist } = observed
      const pose = heldPose(hand, hands.length)
      const prior = priorByHand.get(observed)?.hold
      const hold = pose ? (prior?.pose === pose ? prior : { pose, since: t, fired: false }) : undefined
      if (hold && !hold.fired && t - hold.since >= this.holdMs(hold.pose)) {
        hold.fired = true
        events.push(hold.pose === 'fist' ? { type: 'fist', closedAt: hold.since } : { type: hold.pose })
      }
      return { handedness, wrist, hold }
    })
  }

  private holdMs(pose: HeldPose): number {
    const o = this.options
    return pose === 'fist' ? o.fistHoldMs : pose === 'palm' ? o.palmHoldMs : o.thumbsDownHoldMs
  }

  private updateHandsLowered(t: number, handCount: number): boolean {
    const state = this.state
    if (handCount > 0) {
      state.loweringArmed = true
      state.noHandsSince = undefined
      return false
    }
    if (!state.loweringArmed) return false

    state.noHandsSince ??= t
    if (t - state.noHandsSince < this.options.loweredMs) return false
    state.loweringArmed = false
    return true
  }
}

const thresholds = {
  shorter: [[1, 88], [2, 74], [3, 60]],
  longer: [[1, 114], [2, 132], [3, 150]],
} as const

export function ratioToStop(
  ratio: number,
  direction: 'shorter' | 'longer',
  prevStop: number,
): 0 | 1 | 2 | 3 {
  let stop: 0 | 1 | 2 | 3 = 0
  for (const [next, threshold] of thresholds[direction]) {
    const movingOut = next > prevStop
    const margin = movingOut ? 4 : -4
    const shorter = direction === 'shorter'
    const boundary = (threshold + (shorter ? -margin : margin)) / 100
    const crossed = shorter ? ratio < boundary : ratio > boundary
    if (!crossed && (movingOut || ratio !== boundary)) break
    stop = next
  }
  return stop
}

export function lockDirection(ratio: number): 'shorter' | 'longer' | null {
  if (ratio < 0.9) return 'shorter'
  if (ratio > 1.1) return 'longer'
  return null
}

/** How far one pointing hand moves, as a share of the camera's width, to move one stop. */
export const SLIDE_STEP = 0.1

/**
 * One hand sliding along the track. The slide starts at `baseX` on `baseStop`, and each SLIDE_STEP
 * to the writer's right moves one stop further from the original. The stop only changes once the
 * hand is 0.6 of a step past it, so jitter at a boundary can't flip it.
 */
export function slideToStop(baseX: number, baseStop: number, x: number, current: number): 0 | 1 | 2 | 3 {
  const raw = baseStop + (x - baseX) / SLIDE_STEP
  const clamped = (n: number) => Math.min(3, Math.max(0, n)) as 0 | 1 | 2 | 3
  if (Math.abs(raw - current) < 0.6) return clamped(current)
  return clamped(Math.round(raw))
}
