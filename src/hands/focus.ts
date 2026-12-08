// Pure rules for picking and keeping word, tone and length options.

export const LENGTH_KEEP_LOOKBACK_MS = 200
const PICK_HYSTERESIS = 0.6

export function pickWithHysteresis(position: number, current: number): number {
  if (Math.abs(position - current) < PICK_HYSTERESIS) return current
  return Math.round(position) || 0
}

/** Returns the last value at the time of a gesture, after the target became available. */
export function heldAt<T>(at: number, readyAt: number | null, history: { t: number; value: T }[], current: T): T | null {
  if (readyAt === null || readyAt > at) return null
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i]!
    if (h.t <= at) return h.value
  }
  return current
}

export function lengthAtClose(closedAt: number, readyAt: number, history: { t: number; value: number }[], current: number) {
  if (closedAt < readyAt) return null
  return heldAt(Math.max(readyAt, closedAt - LENGTH_KEEP_LOOKBACK_MS), readyAt, history, current)
}
