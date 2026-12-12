import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { Paragraph } from '../lib/doc.ts'
import { segment } from '../lib/segment.ts'
import { browseTargetId } from './BrowseText.tsx'
import type { Kind, Unit } from './focusModel.ts'
import { levelFromShape, type LevelHold } from './level.ts'
import { toScreen, type HandPoint } from './pointer.ts'
import type { HandsEvent } from './recognizer.ts'
import { clipTargets, EMPTY_TARGET_PICK, freezeTargetPick, pickWhilePointing, type PointTarget } from './targets.ts'

type DragGesture = Extract<HandsEvent, { type: 'pinchDragStart' | 'pinchDragMove' | 'pinchDragEnd' }>

const INITIAL_LEVEL = 'paragraph'

export function useBrowse(paragraphs: readonly Paragraph[], active: boolean, textRef: RefObject<HTMLDivElement | null>) {
  const segments = useMemo(() => new Map(paragraphs.map(p => [p.id, segment(p.text)])), [paragraphs])
  const [level, setLevel] = useState<Kind>(INITIAL_LEVEL)
  const [picked, setPicked] = useState<string | null>(null)
  const targetPick = useRef(EMPTY_TARGET_PICK)
  const hasPointed = useRef(false)
  const levelHold = useRef<LevelHold>({ wanted: INITIAL_LEVEL, hold: null })
  const pendingPoint = useRef<HandPoint | null>(null)
  const measuredLevel = useRef<Kind | null>(null)
  const drag = useRef<{ scrollTop: number; startY: number | null } | null>(null)
  const units = useRef(new Map<string, Unit>())
  const targets = useRef<PointTarget[]>([])
  const scrollPosition = useRef(0)
  const measureTargets = useRef<(() => void) | null>(null)

  const updatePick = useCallback((event: HandPoint) => {
    const previous = targetPick.current
    const next = pickWhilePointing(event, targets.current, previous, window.innerHeight)
    targetPick.current = next
    if (event.shape !== null) hasPointed.current = true
    if (next.id !== previous.id) setPicked(next.id)
  }, [])

  useLayoutEffect(() => {
    const text = textRef.current
    if (!active || !text) {
      levelHold.current.hold = null
      return
    }

    text.scrollTop = scrollPosition.current
    const elements = Array.from(text.querySelectorAll<HTMLElement>('[data-unit]'), el => {
      const pid = el.closest<HTMLElement>('[data-pid]')!.dataset.pid!
      const start = Number(el.dataset.start)
      const unit = { kind: level, pid, range: { start, end: Number(el.dataset.end) } }
      return { id: browseTargetId(level, pid, start), el, unit }
    })
    units.current = new Map(elements.map(({ id, unit }) => [id, unit]))

    const measure = () => {
      const { left, top, right, bottom } = text.getBoundingClientRect()
      targets.current = clipTargets(
        elements.map(({ id, el }) => ({ id, rects: Array.from(el.getClientRects()) })),
        { left: Math.max(0, left), top: Math.max(0, top), right: Math.min(window.innerWidth, right), bottom: Math.min(window.innerHeight, bottom) },
      )
      scrollPosition.current = text.scrollTop
    }

    const observer = new ResizeObserver(measure)
    observer.observe(text)
    // The scrollport can stay the same size while its contents wrap.
    for (const child of text.children) observer.observe(child)
    text.addEventListener('scroll', measure)
    window.addEventListener('resize', measure)
    measureTargets.current = measure
    measure()
    measuredLevel.current = level
    if (pendingPoint.current) {
      updatePick(pendingPoint.current)
      pendingPoint.current = null
    }
    return () => {
      observer.disconnect()
      text.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
      measureTargets.current = null
      measuredLevel.current = null
      drag.current = null
      hasPointed.current = false
      targetPick.current = EMPTY_TARGET_PICK
      setPicked(null)
    }
  }, [active, level, paragraphs, textRef, updatePick])

  function endDrag() {
    if (!drag.current) return
    drag.current = null
    measureTargets.current?.()
  }

  function lost() {
    levelHold.current.hold = null
    targetPick.current = freezeTargetPick(targetPick.current)
    hasPointed.current = false
    pendingPoint.current = null
    endDrag()
  }

  function point(event: HandPoint) {
    if (!active || drag.current) return
    const previous = levelHold.current
    const next = levelFromShape(previous, event.shape, event.pinching, event.t)
    levelHold.current = next
    if (next.wanted !== previous.wanted) setLevel(next.wanted)
    if (next.wanted !== level) {
      // Retarget in the new layout after React has committed the changed units.
      if (event.shape !== null) pendingPoint.current = event
      return
    }
    pendingPoint.current = null
    // While thumb and fingers close, the pick holds, so the click opens what glowed before it.
    if (measuredLevel.current === level) updatePick(event.pinching ? { ...event, shape: null } : event)
  }

  function scroll(event: DragGesture) {
    const text = textRef.current
    if (!active || !text) return
    if (event.type === 'pinchDragEnd') return endDrag()
    if (event.type === 'pinchDragStart') {
      levelHold.current.hold = null
      targetPick.current = freezeTargetPick(targetPick.current)
      drag.current = { scrollTop: text.scrollTop, startY: null }
      return
    }
    const start = drag.current
    if (!start) return
    const { y } = toScreen(event)
    // The first move is the position where the drag crossed its threshold.
    start.startY ??= y
    text.scrollTop = start.scrollTop - (y - start.startY) * window.innerHeight
  }

  function pickedUnit(): Unit | null {
    const id = targetPick.current.id
    if (!active || !hasPointed.current || id === null || measuredLevel.current !== level || drag.current) return null
    return units.current.get(id) ?? null
  }

  return { level, segments, picked, lost, point, scroll, pickedUnit }
}
