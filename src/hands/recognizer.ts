import { distance, isThumbsDown, matchHands, type Hand, type HandFrame } from '../camera/gestures'
import type { Point } from './pointer'
import {
  GATHER_DOWN_RATIO, GATHER_HOLD_REACH, fingersReach, handFolded, indexReach, levelShape, pinchApart, pinchGap, PINCH_APART, PINCH_DOWN_RATIO, PINCH_TOGETHER, PINCH_UP_RATIO,
} from './shapes'

// A quick pinch is the only click, a pinch that travels drags, and a held thumbs down leaves.
export type HandsEvent =
  /** `gathered`: more fingers than the index met the thumb, which is also how a hand holds the dial. */
  | { type: 'pinchTap'; downAt: number; pointing: boolean; gathered?: boolean }
  | { type: 'pinchDragStart'; downAt: number }
  | { type: 'pinchDragMove'; x: number; y: number }
  | { type: 'pinchDragEnd' }
  | { type: 'thumbsDown' }

export type HandsRecognizerOptions = {
  pinchDownRatio: number
  pinchUpRatio: number
  pinchTapMinMs: number
  pinchTapMaxMs: number
  pinchTapPauseMs: number
  pinchDragTravel: number
  pinchLossMs: number
  thumbsDownHoldMs: number
  thumbsDownGapMs: number
}

export const DEFAULT_HANDS_RECOGNIZER_OPTIONS: Readonly<HandsRecognizerOptions> = {
  pinchDownRatio: PINCH_DOWN_RATIO,
  pinchUpRatio: PINCH_UP_RATIO,
  pinchTapMinMs: 40,
  // A slow, still pinch is still a click: nothing else uses a pinch that doesn't move.
  pinchTapMaxMs: 1500,
  // Relaxing after a click can bring the fingers together again, so a pinch this soon isn't another one.
  pinchTapPauseMs: 1000,
  pinchDragTravel: 0.3,
  pinchLossMs: 150,
  thumbsDownHoldMs: 500,
  // The tracker misreads a frame now and then; a gap this short doesn't restart the hold.
  thumbsDownGapMs: 150,
}

/** Room for tracking noise when telling whether the index curled further in, in palm lengths. */
const INDEX_NOISE = 0.03
const INDEX_OPENS = 0.05
/** A hand passing through a folded shape on its way to a pinch is quicker than this. */
const CLOSED_FRAMES = 4
/** The index fingertip back at its own knuckle, which only a closed hand does. */
const FIST_REACH = 0.25
/** After a fist, the index has to straighten this much, away from the thumb, before the hand can pinch. */
const REOPENED = 0.6
/** A resting hand often looks like a pinch with several fingers, so only one that pointed this recently can make one. */
const POINTED_MS = 1000

type PinchTrack = {
  downAt: number
  base: Point
  palmSize: number
  frames: number
  /** Frames in a row that look like a closing hand. */
  closing: number
  gathered: boolean
  dragged: boolean
  overlapped: boolean
  /** The shortest the index has reached during the pinch. */
  indexReach: number
  pointing: boolean
  down: boolean
}
type TrackedHand = { handedness: Hand['handedness']; wrist: Point }
/** `folded` counts frames since the hand closed, until thumb and fingers part: opening it again isn't a pinch. */
type PinchHand = TrackedHand & { pinch: PinchTrack | undefined; folded: number; pointedAt: number }
type MissingPinchHand = PinchHand & { pinch: PinchTrack; missingSince: number }
type PinchSample = { pinch: PinchTrack; base: Point }

function initialState() {
  return {
    pinchHands: [] as PinchHand[],
    missingPinchHands: [] as MissingPinchHand[],
    drag: undefined as PinchTrack | undefined,
    armed: true,
    lastClickAt: -Infinity,
    pointingPinch: undefined as PinchTrack | undefined,
    thumbsDown: undefined as { since: number; seenAt: number; fired: boolean } | undefined,
  }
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

  /** The pointing hand is pinched: thumb and fingers have met for more than one frame. */
  get pointingPinch(): boolean {
    return this.state.pointingPinch?.down === true
  }

  /** The pointing hand has started a pinch that hasn't let go yet. */
  get pointingPinchActive(): boolean {
    return this.state.pointingPinch !== undefined
  }

  update({ t, hands }: HandFrame, pointingHand?: Hand): HandsEvent[] {
    const events: HandsEvent[] = []
    const state = this.state
    const { pinchDownRatio, pinchUpRatio, pinchDragTravel, pinchTapMinMs, pinchTapMaxMs, pinchTapPauseMs, pinchLossMs } = this.options
    const visible = hands.flatMap(hand => {
      const ratio = pinchGap(hand)
      const base = hand.landmarks[5]
      if (ratio === undefined || !base || !Number.isFinite(base.x) || !Number.isFinite(base.y)) return []
      const wrist = hand.landmarks[0]!
      return [{ hand, handedness: hand.handedness, wrist, ratio, base, palmSize: distance(wrist, hand.landmarks[9]!) }]
    })
    const priorByHand = matchHands(visible, state.pinchHands)
    // A hand lost for longer than pinchLossMs ends its pinch without a click.
    const missing = state.missingPinchHands.filter(hand => t - hand.missingSince <= pinchLossMs)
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
      const { hand, handedness, wrist, ratio, base, palmSize } = observed
      const prior = priorByHand.get(observed) ?? returning.get(observed)
      let pinch = prior?.pinch
      const reaching = fingersReach(hand)
      const folded = handFolded(hand) && !reaching
      const reach = indexReach(hand)
      const apart = pinchApart(hand)
      const pointedAt = levelShape(hand) ? t : prior?.pointedAt ?? -Infinity
      const fist = folded && reach < FIST_REACH
      if (fist) pinch = undefined
      const closedFrames = prior?.folded ?? 0
      const foldedFrames = fist ? CLOSED_FRAMES : pinch ? 0 : folded ? closedFrames + 1
        : closedFrames >= CLOSED_FRAMES && (ratio <= pinchUpRatio || reach < REOPENED) ? closedFrames : 0
      if (pinch) {
        if (distance(pinch.base, base) >= pinchDragTravel * pinch.palmSize) pinch.dragged = true
        if (ratio > pinchUpRatio) {
          // Thumb and fingers also part when they curl in to close the hand. That isn't a click.
          const opened = reach - pinch.indexReach
          if ((pinch.gathered && reaching) || opened >= (folded ? INDEX_OPENS : -INDEX_NOISE)) released.push(pinch)
          pinch = undefined
        } else if (apart >= PINCH_TOGETHER || fingersReach(hand, GATHER_HOLD_REACH)) {
          pinch.closing = 0
          if (apart < PINCH_TOGETHER) pinch.gathered = true
          pinch.indexReach = Math.min(pinch.indexReach, reach)
          pinch.frames++
          if (pinch.frames > 1) pinch.down = true
        } else if (++pinch.closing >= CLOSED_FRAMES) {
          // The fingertips went on past the thumb: the hand is closing, not pinching.
          pinch = undefined
        }
      } else if (state.armed && foldedFrames < CLOSED_FRAMES && (apart >= PINCH_APART
        ? ratio < pinchDownRatio : ratio < GATHER_DOWN_RATIO && reaching && t - pointedAt <= POINTED_MS)) {
        pinch = {
          downAt: t, base: { x: base.x, y: base.y }, palmSize,
          frames: 1, closing: 0, gathered: apart < PINCH_TOGETHER, dragged: false, overlapped: false, indexReach: reach,
          pointing: hand === pointingHand, down: false,
        }
      }
      if (pinch) down.push({ pinch, base })
      if (hand === pointingHand) pointingPinch = pinch
      return { handedness, wrist, pinch, folded: foldedFrames, pointedAt }
    })

    // A briefly missing hand can still overlap another pinch.
    const ongoing = [...down.map(sample => sample.pinch), ...state.missingPinchHands.map(hand => hand.pinch)]
    if (ongoing.length > 1) for (const pinch of ongoing) pinch.overlapped = true
    const ownerVisible = visible.some(({ hand }) => hand === pointingHand)
    if (!pointingHand || ownerVisible) state.pointingPinch = pointingPinch

    this.updateDrag(down[0], ongoing, events)
    for (const pinch of released) {
      const heldMs = t - pinch.downAt
      if (pinch.down && !pinch.dragged && !pinch.overlapped && heldMs >= pinchTapMinMs && heldMs <= pinchTapMaxMs) {
        if (pinch.pointing) {
          if (pinch.downAt - state.lastClickAt < pinchTapPauseMs) continue
          state.lastClickAt = t
        }
        events.push({ type: 'pinchTap', downAt: pinch.downAt, pointing: pinch.pointing, ...(pinch.gathered && { gathered: true }) })
      }
    }
    this.updateThumbsDown(t, hands, events)
    return events
  }

  /** Either hand can do it. It fires once, and again only after the thumb has gone. */
  private updateThumbsDown(t: number, hands: Hand[], events: HandsEvent[]): void {
    const { thumbsDownHoldMs, thumbsDownGapMs } = this.options
    const state = this.state
    if (state.thumbsDown && t - state.thumbsDown.seenAt > thumbsDownGapMs) state.thumbsDown = undefined
    if (!hands.some(isThumbsDown)) return
    const hold = state.thumbsDown ??= { since: t, seenAt: t, fired: false }
    hold.seenAt = t
    if (hold.fired || t - hold.since < thumbsDownHoldMs) return
    hold.fired = true
    events.push({ type: 'thumbsDown' })
  }

  private updateDrag(sample: PinchSample | undefined, ongoing: PinchTrack[], events: HandsEvent[]): void {
    const state = this.state
    const drag = state.drag
    if (drag && (drag.overlapped || !ongoing.includes(drag))) {
      state.drag = undefined
      events.push({ type: 'pinchDragEnd' })
    }
    if (!sample || !sample.pinch.dragged || sample.pinch.overlapped || !sample.pinch.down) return
    if (!state.drag) {
      state.drag = sample.pinch
      events.push({ type: 'pinchDragStart', downAt: sample.pinch.downAt })
    }
    events.push({ type: 'pinchDragMove', x: sample.base.x, y: sample.base.y })
  }
}
