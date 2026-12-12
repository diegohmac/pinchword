// A fist near the top or bottom of something that scrolls scrolls it, at one steady speed. It waits a
// moment first, so a hand closing on its way somewhere else doesn't scroll. Once started it goes on until a
// finger opens, since a turning fist doesn't read as one in every frame.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Point } from './pointer.ts'

export type Edge = 'up' | 'down'
export type EdgeHit = { edge: Edge }
export type Area = { left: number; top: number; right: number; bottom: number; scrollTop: number; scrollHeight: number; clientHeight: number }

/** An edge's height, as a share of the window's, within these pixels. The CSS for `.hm-edge` matches it. */
const EDGE_SHARE = 0.1
const EDGE_MIN_PX = 40
const EDGE_MAX_PX = 96
export const EDGE_WAIT_MS = 300
/** The camera sees a finger out for a frame or two now and then. In the same edge, a gap this short doesn't start the wait over. */
export const EDGE_GAP_MS = 150
/** In window heights per second: about six lines. */
export const EDGE_SPEED = 0.3

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export const edgeSize = (windowHeight: number) => clamp(windowHeight * EDGE_SHARE, EDGE_MIN_PX, EDGE_MAX_PX)

/** Whether there's more to see above, and below. */
export const scrollRoom = ({ scrollTop, scrollHeight, clientHeight }: Pick<Area, 'scrollTop' | 'scrollHeight' | 'clientHeight'>) =>
  ({ up: scrollTop > 0.5, down: scrollTop + clientHeight < scrollHeight - 0.5 })

/** The edge `point` is in. With `beyond`, a point past the border counts too. Only an edge with more to see that way counts. */
export function edgeAt(area: Area, point: Point, size: number, beyond: boolean): EdgeHit | null {
  if (point.x < area.left || point.x > area.right) return null
  if (!beyond && (point.y < area.top || point.y > area.bottom)) return null
  const room = scrollRoom(area)
  if (room.up && point.y < area.top + size) return { edge: 'up' }
  if (room.down && point.y > area.bottom - size) return { edge: 'down' }
  return null
}

export function areaOf(element: HTMLElement): Area {
  const { left, top, right, bottom } = element.getBoundingClientRect()
  const { scrollTop, scrollHeight, clientHeight } = element
  return { left, top, right, bottom, scrollTop, scrollHeight, clientHeight }
}

type Hold = { element: HTMLElement; edge: Edge; since: number; position: number; last: number | null; frame: number; gone: number | null }

/**
 * Scrolls one element while a fist rests in one of its edges. `point` takes every hand update, with the edge
 * under the hand whatever its shape, and says whether a fist holds an edge;
 * `lit` is the edge that's scrolling, which also sets `data-edge` on the element.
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
    if (current.gone !== null && now - current.gone >= EDGE_GAP_MS) return stop()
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
    current.position += (current.edge === 'up' ? -1 : 1) * EDGE_SPEED * window.innerHeight * elapsed / 1000
    current.position = clamp(current.position, 0, current.element.scrollHeight - current.element.clientHeight)
    current.element.scrollTop = current.position
    if (!scrollRoom(current.element)[current.edge]) stop()
  }, [stop])

  const point = useCallback((element: HTMLElement | null, hit: EdgeHit | null, { fist, open }: { fist: boolean; open: boolean }): boolean => {
    const current = hold.current
    const now = performance.now()
    if (element && hit && current && current.element === element && current.edge === hit.edge) {
      if (fist || !open) {
        current.gone = null
        return true
      }
      current.gone ??= now
      if (now - current.gone < EDGE_GAP_MS) return true
    }
    stop()
    if (!element || !hit || !fist) return false
    hold.current = { element, edge: hit.edge, since: now, position: element.scrollTop, last: null, frame: requestAnimationFrame(tick), gone: null }
    return true
  }, [stop, tick])

  useEffect(() => stop, [stop])

  return { point, stop, lit }
}
