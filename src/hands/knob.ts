import { pickWithHysteresis } from './focus.ts'
import type { Point } from './pointer.ts'

const QUARTER_TURN = Math.PI / 2

export function optionAngles(count: number, original: number): number[] {
  const right = count - 1 - original
  return Array.from({ length: count }, (_, index) => {
    const offset = index - original
    if (offset === 0) return 0
    return QUARTER_TURN * offset / (offset < 0 ? original : right)
  })
}

export function aroundKnob(center: Point, radius: number, angle: number): Point {
  return { x: center.x + radius * Math.sin(angle), y: center.y - radius * Math.cos(angle) }
}

export type KnobEnd = 'left' | 'right'
/** Position is in option steps: 0 is the first option, a fraction sits between two. */
export type KnobTurn = { position: number; anchor: { x: number; position: number } | null; atEnd: KnobEnd | null }

/** One option per small sideways nudge, about 3 cm of hand travel at arm's length. */
export const NUDGE_STEP = 0.065

export function startKnob(position: number): KnobTurn {
  return { position, anchor: null, atEnd: null }
}

export function nudgeKnob(previous: KnobTurn, x: number, width: number, count: number): KnobTurn {
  if (!previous.anchor) return { ...previous, anchor: { x, position: previous.position } }
  const raw = previous.anchor.position + (x - previous.anchor.x) / (NUDGE_STEP * width)
  const max = count - 1
  if (raw >= 0 && raw <= max) return { ...previous, position: raw, atEnd: null }
  // Past a stop, re-anchor at the stop so moving back turns the knob at once.
  const position = raw < 0 ? 0 : max
  return { position, anchor: { x, position }, atEnd: raw < 0 ? 'left' : 'right' }
}

export function knobAngle(position: number, angles: readonly number[]): number {
  const below = Math.max(0, Math.min(angles.length - 1, Math.floor(position)))
  const above = Math.min(angles.length - 1, below + 1)
  return angles[below]! + (angles[above]! - angles[below]!) * (position - below)
}

export function pickKnob(position: number, current: number): number {
  return pickWithHysteresis(position, current)
}
