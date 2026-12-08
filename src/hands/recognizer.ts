import { distance, matchHands, type Hand, type HandFrame } from '../camera/gestures'
import type { Point } from './pointer'
import { classifyShape, indexReaches, pinchRatio, PINCH_DOWN_RATIO, PINCH_UP_RATIO, type Shape } from './shapes'

export type HandsEvent =
  | { type: 'pinchTap'; downAt: number; x: number; y: number }
  | { type: 'pinchDown'; downAt: number; x: number; y: number }
  | { type: 'pinchEnd'; downAt: number }
  | { type: 'pointingPinchStart' }
  | { type: 'pointingPinchEnd' }
  | { type: 'pinchDragStart'; downAt: number }
  | { type: 'pinchDragMove'; x: number; y: number }
  | { type: 'pinchDragEnd' }
  | { type: 'fist'; closedAt: number; pointing: boolean }
  | { type: 'thumbsDown' }

export type HandsRecognizerOptions = {
  pinchDownRatio: number
  pinchUpRatio: number
  pinchTapMinMs: number
  pinchTapMaxMs: number
  pinchDragTravel: number
  pinchLossMs: number
  fistHoldMs: number
  thumbsDownHoldMs: number
}

export const DEFAULT_HANDS_RECOGNIZER_OPTIONS: Readonly<HandsRecognizerOptions> = {
  pinchDownRatio: PINCH_DOWN_RATIO,
  pinchUpRatio: PINCH_UP_RATIO,
  pinchTapMinMs: 40,
  pinchTapMaxMs: 700,
  pinchDragTravel: 0.3,
  pinchLossMs: 150,
  fistHoldMs: 300,
  thumbsDownHoldMs: 500,
}

type Hold = { since: number; fired: boolean }
type HandSample = { hand: Hand; shape: Shape; pinching: boolean }
type PinchTrack = {
  downAt: number
  tip: Point
  base: Point
  palmSize: number
  frames: number
  dragged: boolean
  overlapped: boolean
  signal: 'pending' | 'down' | 'ended'
}
type TrackedHand = { handedness: Hand['handedness']; wrist: Point }
type PinchHand = TrackedHand & { pinch: PinchTrack | undefined }
type MissingPinchHand = PinchHand & { pinch: PinchTrack; missingSince: number }
type PinchSample = { pinch: PinchTrack; base: Point }
type HeldHand = TrackedHand & { fist: Hold | undefined; thumbsDown: Hold | undefined }
type FistEvent = Extract<HandsEvent, { type: 'fist' }>

function initialState() {
  return {
    pinchHands: [] as PinchHand[],
    missingPinchHands: [] as MissingPinchHand[],
    drag: undefined as PinchTrack | undefined,
    unsharedPointingPinch: undefined as PinchTrack | undefined,
    armed: true,
    pointingPinch: undefined as PinchTrack | undefined,
    trackedHands: [] as HeldHand[],
  }
}

function endPinch(pinch: PinchTrack, events: HandsEvent[]): void {
  if (pinch.signal === 'down') events.push({ type: 'pinchEnd', downAt: pinch.downAt })
  pinch.signal = 'ended'
}

export class HandsRecognizer {
  private readonly options: HandsRecognizerOptions
  private state = initialState()

  constructor(options?: Partial<HandsRecognizerOptions>) {
    this.options = { ...DEFAULT_HANDS_RECOGNIZER_OPTIONS, ...options }
  }

  reset(requireRelease = false): void {
    this.state = initialState()
    this.state.armed = !requireRelease
  }

  get pointingPinch(): boolean {
    return this.state.pointingPinch?.signal === 'down'
  }

  get pointingPinchActive(): boolean {
    return this.state.pointingPinch !== undefined
  }

  update({ t, hands }: HandFrame, pointingHand?: Hand): HandsEvent[] {
    const events: HandsEvent[] = []
    const samples = hands.map(hand => ({ hand, shape: classifyShape(hand, this.options.pinchDownRatio), pinching: false }))
    this.updatePinches(t, samples, pointingHand, events)
    this.updateHolds(t, samples, pointingHand, events)
    return events
  }

  private updatePinches(t: number, samples: HandSample[], pointingHand: Hand | undefined, events: HandsEvent[]): void {
    const state = this.state
    const { pinchDownRatio, pinchUpRatio, pinchDragTravel, pinchTapMinMs, pinchTapMaxMs, pinchLossMs } = this.options
    const visible = samples.flatMap(sample => {
      const { hand } = sample
      const ratio = pinchRatio(hand)
      const base = hand.landmarks[5]
      if (ratio === undefined || !base || !Number.isFinite(base.x) || !Number.isFinite(base.y)) return []
      const wrist = hand.landmarks[0]!
      return [{ sample, handedness: hand.handedness, wrist, ratio, tip: hand.landmarks[8]!, base, palmSize: distance(wrist, hand.landmarks[9]!) }]
    })
    const priorByHand = matchHands(visible, state.pinchHands)
    const missing = state.missingPinchHands.filter(hand => {
      const elapsed = t - hand.missingSince
      if (elapsed > pinchLossMs) endPinch(hand.pinch, events)
      return elapsed <= pinchLossMs
    })
    const returning = matchHands(visible.filter(hand => !priorByHand.has(hand)), missing)
    const seen = new Set([...priorByHand.values(), ...returning.values()])
    state.missingPinchHands = missing.filter(hand => !seen.has(hand))
    for (const hand of state.pinchHands) {
      if (hand.pinch && !seen.has(hand)) state.missingPinchHands.push({ ...hand, pinch: hand.pinch, missingSince: t })
    }

    if (!state.armed && visible.every(hand => hand.ratio > pinchUpRatio)) state.armed = true
    let pointingPinch: PinchTrack | undefined
    const down: PinchSample[] = []
    const released: PinchTrack[] = []
    state.pinchHands = visible.map(observed => {
      const { sample, handedness, wrist, ratio, tip, base, palmSize } = observed
      let pinch = (priorByHand.get(observed) ?? returning.get(observed))?.pinch
      if (pinch) {
        if (distance(pinch.base, base) >= pinchDragTravel * pinch.palmSize) pinch.dragged = true
        if (ratio > pinchUpRatio) {
          released.push(pinch)
          pinch = undefined
        } else {
          pinch.frames++
        }
      } else if (state.armed && ratio < pinchDownRatio && indexReaches(sample.hand)) {
        pinch = {
          downAt: t, tip: { x: tip.x, y: tip.y }, base: { x: base.x, y: base.y }, palmSize,
          frames: 1, dragged: false, overlapped: false, signal: 'pending',
        }
      }
      if (pinch) down.push({ pinch, base })
      sample.pinching = pinch !== undefined
      if (sample.hand === pointingHand) pointingPinch = pinch
      return { handedness, wrist, pinch }
    })

    // A briefly missing hand can still overlap another pinch.
    const ongoing = [...down.map(sample => sample.pinch), ...state.missingPinchHands.map(hand => hand.pinch)]
    if (ongoing.length > 1) for (const pinch of ongoing) pinch.overlapped = true
    for (const { pinch } of down) {
      if (pinch.frames > 1 && pinch.signal === 'pending') {
        pinch.signal = 'down'
        events.push({ type: 'pinchDown', downAt: pinch.downAt, ...pinch.tip })
      }
    }
    const ownerVisible = visible.some(({ sample }) => sample.hand === pointingHand)
    if (!pointingHand || ownerVisible) state.pointingPinch = pointingPinch

    const ownerPinch = state.pointingPinch
    const unshared = ownerPinch?.signal === 'down' && !ownerPinch.overlapped ? ownerPinch : undefined
    if (unshared !== state.unsharedPointingPinch) {
      if (state.unsharedPointingPinch) events.push({ type: 'pointingPinchEnd' })
      if (unshared) events.push({ type: 'pointingPinchStart' })
      state.unsharedPointingPinch = unshared
    }

    this.updateDrag(down[0], ongoing, events)
    for (const pinch of released) {
      const announced = pinch.signal === 'down'
      endPinch(pinch, events)
      const heldMs = t - pinch.downAt
      if (announced && !pinch.dragged && !pinch.overlapped && heldMs >= pinchTapMinMs && heldMs <= pinchTapMaxMs) {
        events.push({ type: 'pinchTap', downAt: pinch.downAt, ...pinch.tip })
      }
    }
  }

  private updateDrag(sample: PinchSample | undefined, ongoing: PinchTrack[], events: HandsEvent[]): void {
    const state = this.state
    const drag = state.drag
    if (drag && (drag.overlapped || !ongoing.includes(drag))) {
      state.drag = undefined
      events.push({ type: 'pinchDragEnd' })
    }
    if (!sample || !sample.pinch.dragged || sample.pinch.overlapped || sample.pinch.signal !== 'down') return
    if (!state.drag) {
      state.drag = sample.pinch
      events.push({ type: 'pinchDragStart', downAt: sample.pinch.downAt })
    }
    events.push({ type: 'pinchDragMove', x: sample.base.x, y: sample.base.y })
  }

  private updateHolds(t: number, samples: HandSample[], pointingHand: Hand | undefined, events: HandsEvent[]): void {
    const state = this.state
    const visible = samples.flatMap(sample => {
      const wrist = sample.hand.landmarks[0]
      return wrist ? [{ sample, handedness: sample.hand.handedness, wrist }] : []
    })
    const priorByHand = matchHands(visible, state.trackedHands)
    let confirmation: FistEvent | undefined
    const tracked = visible.map(observed => {
      const { sample, handedness, wrist } = observed
      const prior = priorByHand.get(observed)
      const thumbsDown = sample.shape === 'thumbsDown' ? prior?.thumbsDown ?? { since: t, fired: false } : undefined
      if (thumbsDown && !thumbsDown.fired && t - thumbsDown.since >= this.options.thumbsDownHoldMs) {
        thumbsDown.fired = true
        events.push({ type: 'thumbsDown' })
      }
      const fist = sample.shape === 'fist' && !sample.pinching ? prior?.fist ?? { since: t, fired: false } : undefined
      if (fist && !fist.fired && t - fist.since >= this.options.fistHoldMs) {
        fist.fired = true
        const pointing = sample.hand === pointingHand
        if (!confirmation || pointing) confirmation = { type: 'fist', closedAt: fist.since, pointing }
      }
      return { handedness, wrist, fist, thumbsDown }
    })
    const seen = new Set(priorByHand.values())
    // Losing a hand interrupts a hold but only an observed release rearms a fired fist.
    const missing = state.trackedHands.filter(hand => hand.fist?.fired && !seen.has(hand))
    state.trackedHands = [...tracked, ...missing.map(hand => ({ ...hand, thumbsDown: undefined }))]
    if (confirmation) events.push(confirmation)
  }
}
