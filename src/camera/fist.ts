import type { Stop } from '../lib/edit.ts'

/**
 * Which stop a fist should keep, or null to ignore it. It only counts if these versions were already
 * showing when the hand closed, and it keeps the stop showing at that moment, because closing a hand
 * moves the fingertip and can nudge the stop. `history` holds every stop change, from any input.
 */
export function fistKeepStop(args: {
  closedAt: number
  requestId: number
  ready: { requestId: number; t: number } | null
  history: { t: number; stop: Stop }[]
  currentStop: Stop
}): Stop | null {
  const { closedAt, ready } = args
  if (!ready || ready.requestId !== args.requestId || ready.t > closedAt) return null
  let held = args.currentStop
  for (let i = args.history.length - 1; i >= 0; i--) {
    const h = args.history[i]!
    if (h.t <= closedAt) {
      held = h.stop
      break
    }
  }
  return held > 0 ? held : null
}
