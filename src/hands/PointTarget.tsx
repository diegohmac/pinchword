import { useCallback, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react'
import type { HandPoint } from './pointer.ts'
import {
  clipTargets, EMPTY_PREVIEW_DWELL, EMPTY_TARGET_PICK, freezeTargetPick, pickWhilePointing, previewDwell, type PointTarget as Target,
} from './targets.ts'

type Register = (id: string, button: HTMLButtonElement, action: () => void) => () => void
export type PointTargetRegistry = { register: Register; picked: string | null }

export function usePointTargets() {
  const buttons = useRef(new Map<string, { button: HTMLButtonElement; action: () => void }>())
  const pick = useRef(EMPTY_TARGET_PICK)
  const dwell = useRef(EMPTY_PREVIEW_DWELL)
  const hasPointed = useRef(false)
  const [picked, setPicked] = useState<string | null>(null)
  const measure = (): Target[] => (
    clipTargets(
      Array.from(buttons.current, ([id, { button }]) => ({
        id, rects: button.disabled ? [] : Array.from(button.getClientRects()),
      })),
      { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
    )
  )

  const register: Register = useCallback((id, button, action) => {
    buttons.current.set(id, { button, action })
    return () => {
      buttons.current.delete(id)
    }
  }, [])

  const reset = useCallback(() => {
    pick.current = EMPTY_TARGET_PICK
    dwell.current = EMPTY_PREVIEW_DWELL
    hasPointed.current = false
    setPicked(null)
  }, [])

  function lost() {
    pick.current = freezeTargetPick(pick.current)
    dwell.current = EMPTY_PREVIEW_DWELL
    hasPointed.current = false
  }

  function point(event: HandPoint, preview?: (id: string | null, t: number) => void) {
    const previous = pick.current
    const next = pickWhilePointing(event, event.shape === null ? [] : measure(), previous, window.innerHeight)
    pick.current = next
    if (event.shape === null) {
      if (!dwell.current.previewed) dwell.current = EMPTY_PREVIEW_DWELL
      return
    }
    hasPointed.current = true
    if (next.id !== previous.id) setPicked(next.id)
    if (preview) {
      const progress = previewDwell(previous, next, dwell.current, event.t)
      if (next.id !== null && progress.previewed && (!dwell.current.previewed || next.id !== previous.id)) preview(next.id, event.t)
      if (next.id === null && previous.id !== null) preview(null, event.t)
      dwell.current = progress
    }
  }

  function confirm(accept?: (id: string) => boolean) {
    if (!hasPointed.current) return false
    const id = pick.current.id
    if (id === null || (accept && !accept(id))) return false
    const target = buttons.current.get(id)
    if (!target || target.button.disabled) return false
    target.action()
    return true
  }

  return { register, picked, point, lost, confirm, reset }
}

type PointTargetProps = Omit<ComponentPropsWithoutRef<'button'>, 'onClick'> & PointTargetRegistry & {
  targetId: string
  action: () => void
}

export function PointTarget({ targetId, register, action, picked, ...props }: PointTargetProps) {
  const button = useRef<HTMLButtonElement>(null)
  const actionRef = useRef(action)
  actionRef.current = action
  const activate = useCallback(() => actionRef.current(), [])
  useLayoutEffect(() => register(targetId, button.current!, activate), [targetId, register, activate])
  return <button {...props} type="button" ref={button} onClick={activate} data-picked={picked === targetId || undefined} />
}
