import type { HandPoint, Point } from './pointer.ts'

export const SNAP_MAX = 0.04
export const SWITCH_MARGIN = 0.02
export const SWITCH_DWELL_MS = 40
export const RELEASE_MS = 150
export const PREVIEW_DWELL_MS = 150

export type Rect = { left: number; top: number; right: number; bottom: number }
export type PointTarget = { id: string; rects: readonly Rect[] }
export type TargetPick = {
  id: string | null
  challenger: { id: string; since: number } | null
  outOfReachSince: number | null
}

export const EMPTY_TARGET_PICK: TargetPick = { id: null, challenger: null, outOfReachSince: null }

export function freezeTargetPick(pick: TargetPick): TargetPick {
  return pick.challenger === null && pick.outOfReachSince === null ? pick : { ...EMPTY_TARGET_PICK, id: pick.id }
}

export function pickWhilePointing(event: HandPoint, targets: readonly PointTarget[], previous: TargetPick, viewportHeight: number): TargetPick {
  return event.shape === null
    ? freezeTargetPick(previous)
    : pickTarget(event, targets, previous, viewportHeight, event.t)
}

/** Call when measuring layout, so offscreen lines never enter the candidate set. */
export function clipTargets(targets: readonly PointTarget[], visible: Rect): PointTarget[] {
  return targets.flatMap(({ id, rects }) => {
    const clipped = rects.map(rect => ({
      left: Math.max(rect.left, visible.left),
      top: Math.max(rect.top, visible.top),
      right: Math.min(rect.right, visible.right),
      bottom: Math.min(rect.bottom, visible.bottom),
    })).filter(rect => rect.left < rect.right && rect.top < rect.bottom)
    return clipped.length ? [{ id, rects: clipped }] : []
  })
}

export function targetDistance(point: Point, target: PointTarget): number {
  let distance = Infinity
  for (const rect of target.rects) {
    const dx = Math.max(0, rect.left - point.x, point.x - rect.right)
    const dy = Math.max(0, rect.top - point.y, point.y - rect.bottom)
    distance = Math.min(distance, Math.hypot(dx, dy))
  }
  return distance
}

/** Find the nearest target before applying snap distance and hysteresis. */
export function nearestTarget(point: Point, targets: readonly PointTarget[]): { id: string; distance: number } | null {
  let best: { id: string; distance: number } | null = null
  for (const target of targets) {
    const distance = targetDistance(point, target)
    if (distance < (best?.distance ?? Infinity)) best = { id: target.id, distance }
  }
  return best
}

export function pickTarget(
  point: Point | null,
  targets: readonly PointTarget[],
  previous: TargetPick,
  viewportHeight: number,
  t: number,
): TargetPick {
  const best = point && nearestTarget(point, targets)
  if (!best || best.distance > SNAP_MAX * viewportHeight) {
    const since = previous.outOfReachSince ?? t
    return previous.id === null || t - since >= RELEASE_MS
      ? EMPTY_TARGET_PICK
      : { id: previous.id, challenger: null, outOfReachSince: since }
  }

  const current = targets.find(target => target.id === previous.id)
  if (!current) return { ...EMPTY_TARGET_PICK, id: best.id }
  const keep = { ...EMPTY_TARGET_PICK, id: current.id }
  if (best.id === current.id) return keep
  if (best.distance !== 0 && targetDistance(point!, current) - best.distance < SWITCH_MARGIN * viewportHeight) return keep

  const since = previous.challenger?.id === best.id ? previous.challenger.since : t
  return t - since >= SWITCH_DWELL_MS
    ? { ...EMPTY_TARGET_PICK, id: best.id }
    : { ...keep, challenger: { id: best.id, since } }
}

type PreviewDwell = { since: number | null; previewed: boolean }
export const EMPTY_PREVIEW_DWELL: PreviewDwell = { since: null, previewed: false }

/** Switching targets counts the time spent pointing at the option during switch hysteresis. */
export function previewDwell(previous: TargetPick, next: TargetPick, dwell: PreviewDwell, t: number): PreviewDwell {
  if (next.id === null) return EMPTY_PREVIEW_DWELL
  const changed = previous.id !== next.id
  if (!changed && dwell.previewed) return dwell
  if (next.outOfReachSince !== null || next.challenger !== null) return EMPTY_PREVIEW_DWELL
  const since = (changed ? previous.challenger?.since : dwell.since) ?? t
  return { since, previewed: t - since >= PREVIEW_DWELL_MS }
}
