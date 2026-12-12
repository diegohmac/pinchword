// Pointing near the top or bottom of something that scrolls scrolls it, faster the deeper in. It waits a
// moment first, so a hand passing through, or one reading the last line in view, doesn't scroll.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Point } from './pointer.ts'

export type Edge = 'up' | 'down'
export type EdgeHit = { edge: Edge; depth: number }
export type Area = { left: number; top: number; right: number; bottom: number; scrollTop: number; scrollHeight: number; clientHeight: number }

/** An edge's height, as a share of the window's, within these pixels. The CSS for `.hm-edge` matches it. */
const EDGE_SHARE = 0.1
const EDGE_MIN_PX = 40
const EDGE_MAX_PX = 96
export const EDGE_WAIT_MS = 300
/** Scrolling speed at an edge's inner line and at its border, in window heights per second. */
const EDGE_SLOW = 0.3
const EDGE_FAST = 1.8

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export const edgeSize = (windowHeight: number) => clamp(windowHeight * EDGE_SHARE, EDGE_MIN_PX, EDGE_MAX_PX)

/** Whether there's more to see above, and below. */
export const scrollRoom = ({ scrollTop, scrollHeight, clientHeight }: Pick<Area, 'scrollTop' | 'scrollHeight' | 'clientHeight'>) =>
  ({ up: scrollTop > 0.5, down: scrollTop + clientHeight < scrollHeight - 0.5 })

/**
 * The edge `point` is in, and how deep: 0 at its inner line, 1 at the area's border. With `beyond`, a point
 * past the border counts as fully in. Only an edge with more to see that way counts.
 */
export function edgeAt(area: Area, point: Point, size: number, beyond: boolean): EdgeHit | null {
  if (point.x < area.left || point.x > area.right) return null
  if (!beyond && (point.y < area.top || point.y > area.bottom)) return null
  const room = scrollRoom(area)
  if (room.up && point.y < area.top + size) return { edge: 'up', depth: clamp((area.top + size - point.y) / size, 0, 1) }
  if (room.down && point.y > area.bottom - size) return { edge: 'down', depth: clamp((point.y - area.bottom + size) / size, 0, 1) }
  return null
}

/** Window heights per second. Slow near the inner line, so reading speed is easy to find. */
export const edgeSpeed = (depth: number) => EDGE_SLOW + (EDGE_FAST - EDGE_SLOW) * depth * depth

export function areaOf(element: HTMLElement): Area {
  const { left, top, right, bottom } = element.getBoundingClientRect()
  const { scrollTop, scrollHeight, clientHeight } = element
  return { left, top, right, bottom, scrollTop, scrollHeight, clientHeight }
}

type Hold = { element: HTMLElement; edge: Edge; depth: number; since: number; position: number; last: number | null; frame: number }

/**
 * Scrolls one element while the hand rests in one of its edges. `point` takes every hand update and says
 * whether the hand is in an edge; `lit` is the edge that's scrolling, which also sets `data-edge` on the element.
 */
export function useEdgeScroll() {
  const hold = useRef<Hold | null>(null)
  const [lit, setLit] = useState<{ element: HTMLElement; edge: Edge } | null>(null)

  const stop = useCallback(() => {
    const current = hold.current
    if (!current) return
    cancelAnimationFrame(current.frame)
    current.element.removeAttribute('data-edge')
    hold.current = null
    setLit(null)
  }, [])

  const tick = useCallback((now: number) => {
    const current = hold.current
    if (!current) return
    current.frame = requestAnimationFrame(tick)
    if (now - current.since < EDGE_WAIT_MS) return
    if (current.last === null) {
      current.position = current.element.scrollTop
      current.element.setAttribute('data-edge', current.edge)
      setLit({ element: current.element, edge: current.edge })
    }
    // A slow frame doesn't jump the text.
    const elapsed = current.last === null ? 0 : Math.min(50, now - current.last)
    current.last = now
    // Kept apart from scrollTop, which rounds away the small steps of a slow scroll.
    current.position += (current.edge === 'up' ? -1 : 1) * edgeSpeed(current.depth) * window.innerHeight * elapsed / 1000
    current.position = clamp(current.position, 0, current.element.scrollHeight - current.element.clientHeight)
    current.element.scrollTop = current.position
    if (!scrollRoom(current.element)[current.edge]) stop()
  }, [stop])

  const point = useCallback((element: HTMLElement | null, hit: EdgeHit | null): boolean => {
    const current = hold.current
    if (!element || !hit) {
      stop()
      return false
    }
    if (current && current.element === element && current.edge === hit.edge) {
      current.depth = hit.depth
      return true
    }
    stop()
    hold.current = { element, edge: hit.edge, depth: hit.depth, since: performance.now(), position: element.scrollTop, last: null, frame: requestAnimationFrame(tick) }
    return true
  }, [stop, tick])

  useEffect(() => stop, [stop])

  return { point, stop, lit }
}
