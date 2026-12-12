import type { Hand } from '../camera/gestures.ts'
import { CAMERA_ASPECT } from '../camera/size.ts'
import { handMotion, knuckles, type Point } from './pointer.ts'
import { fingerCurls, pinchApart, pinchRatio, PINCH_APART, PINCH_TOGETHER } from './shapes.ts'

/** Average finger curl in degrees, see `fingerCurls`: straight, round a dial, or shut. */
const STRAIGHT = 15
const GRABBED = 22
const LET_GO = 17
const FIST = 115
const SHUT = 130
/** All fingers but one have to curl, since in an "OK" the others stay nearly straight. */
const FINGER_GRABBED = 14

/** The hand has to have been fully open this recently, so a hand that was curled all along never locks. */
const OPEN_MEMORY_MS = 700
const LOCK_MS = 100
const RELEASE_MS = 50
/** How far the hand may travel while it grabs, in palm lengths. */
const STILL = 0.35

/** Degrees of turn per option. */
export const TURN_STEP = 15
/** Turning back takes less, so a hand back where it started is also back at the option it started on. */
const TURN_BACK = 8
/** A turn this big between two frames is a tracking glitch unless the next frame agrees. */
const JUMP = 25
const RECENT_MS = 300
/** A hand going this far up or down, more than sideways, is leaving. */
const LEAVE_RISE = 0.7
/** Curl easing off this far from its recent grip means the hand is opening, so it no longer steps. */
const OPENING = 0.6
const GRIP_MS = 300

const PALM = [0, 5, 9, 13, 17]

type Grab = {
  palm: Point[]
  angle: number
  /** The angle that belongs to the option on show. */
  stepAngle: number
  /** Which way the first step went. The other way is the way back. */
  forward: -1 | 0 | 1
  grip: number
  glitch: boolean
  recent: (Point & { t: number })[]
  openSince: number | undefined
  t: number
}

function palmShape({ landmarks }: Hand): Point[] {
  const points = PALM.map(index => ({ x: landmarks[index]!.x * CAMERA_ASPECT, y: landmarks[index]!.y }))
  const center = {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  }
  return points.map(p => ({ x: p.x - center.x, y: p.y - center.y }))
}

/** How far the palm has turned in the image, in degrees, clockwise for the writer. */
function turnBetween(from: Point[], to: Point[]): number {
  let cross = 0
  let dot = 0
  from.forEach((a, i) => {
    const b = to[i]!
    cross += a.x * b.y - a.y * b.x
    dot += a.x * b.x + a.y * b.y
  })
  return Math.atan2(cross, dot) * 180 / Math.PI
}

/** An open hand that curls as if round a dial locks on. Turning it then steps, and straight fingers let go. */
export class Dial {
  private openAt = -Infinity
  private closing: { since: number; x: number; y: number } | undefined
  private grab: Grab | undefined

  /** Degrees turned since the hand locked on, or null while it isn't holding the dial. */
  get turned(): number | null {
    return this.grab?.angle ?? null
  }

  /** Lets go. The hand has to open before it can lock again. */
  reset(): void {
    this.openAt = -Infinity
    this.closing = undefined
    this.grab = undefined
  }

  /** How many options to move by: positive to the right. `frozen` follows the hand without stepping. */
  update(hand: Hand, t: number, frozen = false): number {
    const curls = fingerCurls(hand)
    const point = knuckles(hand)
    if (!curls || !point) return 0
    const { x, y, size } = handMotion(hand, point)
    if (size <= 0) return 0
    const curl = curls.reduce((sum, c) => sum + c, 0) / curls.length
    if (this.grab) return this.turn(this.grab, hand, { x, y, size }, curl, t, frozen)

    if (curl <= STRAIGHT) {
      this.openAt = t
      this.closing = undefined
      return 0
    }
    const grabbed = curl >= GRABBED && curl <= FIST
      && [...curls].sort((a, b) => a - b)[1]! >= FINGER_GRABBED
      // Round a small dial the thumb can touch the fingertips, but in a pinch it only meets the index.
      && ((pinchRatio(hand) ?? 0) >= PINCH_APART || pinchApart(hand) < PINCH_TOGETHER)
    if (!grabbed || frozen) {
      this.closing = undefined
      return 0
    }
    if (!this.closing || Math.hypot(x - this.closing.x, y - this.closing.y) > STILL * size) {
      this.closing = { since: t, x, y }
    }
    if (this.closing.since - this.openAt > OPEN_MEMORY_MS || t - this.closing.since < LOCK_MS) return 0
    this.reset()
    this.grab = {
      palm: palmShape(hand), angle: 0, stepAngle: 0, forward: 0, grip: curl, glitch: false,
      recent: [{ x, y, t }], openSince: undefined, t,
    }
    return 0
  }

  private turn(grab: Grab, hand: Hand, { x, y, size }: Point & { size: number }, curl: number, t: number, frozen: boolean): number {
    if (curl > SHUT) {
      this.reset()
      return 0
    }
    if (curl > LET_GO) grab.openSince = undefined
    else {
      grab.openSince ??= t
      if (t - grab.openSince >= RELEASE_MS) {
        this.reset()
        this.openAt = t
        return 0
      }
    }

    // Measured from the pose at the lock, so small errors never add up, and kept from wrapping round at half a turn.
    const raw = turnBetween(grab.palm, palmShape(hand))
    const angle = grab.angle + ((raw - grab.angle + 540) % 360 + 360) % 360 - 180
    if (Math.abs(angle - grab.angle) > JUMP && !grab.glitch) {
      grab.glitch = true
      return 0
    }
    grab.glitch = false
    grab.angle = angle

    grab.recent = grab.recent.filter(sample => t - sample.t <= RECENT_MS)
    grab.recent.push({ x, y, t })
    const start = grab.recent[0]!
    if (Math.abs(y - start.y) > LEAVE_RISE * size && Math.abs(y - start.y) > Math.abs(x - start.x)) {
      this.reset()
      return 0
    }

    grab.grip = Math.max(curl, curl + (grab.grip - curl) * Math.exp((grab.t - t) / GRIP_MS))
    grab.t = t
    if (frozen) {
      grab.stepAngle = angle
      return 0
    }
    if (curl < OPENING * grab.grip) return 0
    const turned = angle - grab.stepAngle
    const back = Math.sign(turned) === -grab.forward
    const steps = Math.sign(turned) * Math.floor((Math.abs(turned) + (back ? TURN_STEP - TURN_BACK : 0)) / TURN_STEP)
    if (steps === 0) return 0
    if (grab.forward === 0) grab.forward = steps > 0 ? 1 : -1
    grab.stepAngle += steps * TURN_STEP
    return steps
  }
}
