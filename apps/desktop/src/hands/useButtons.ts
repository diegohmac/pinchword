import { useCallback, useRef } from 'react'
import type { HandPoint, Point } from './pointer.ts'

/** How far outside a button, in pixels, the ring can be and still point at it. */
const REACH = 14
/** Extra room before the next button takes over, so the pick doesn't flicker on a shared edge. */
const STICK = 6

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** How far the point is from the button, or Infinity where the button is scrolled away or covered. */
function buttonDistance({ x, y }: Point, button: HTMLButtonElement): number {
  const { left, top, right, bottom, width, height } = button.getBoundingClientRect()
  const distance = Math.hypot(Math.max(0, left - x, x - right), Math.max(0, top - y, y - bottom))
  if (!width || !height || distance > REACH) return Infinity
  // Look along the middle line, since the corners of a rounded button belong to what's behind it.
  const inset = Math.min(width, height) / 2
  const seen = document.elementFromPoint(clamp(x, left + inset, right - inset), clamp(y, top + inset, bottom - inset))
  return seen && button.contains(seen) ? distance : Infinity
}

/**
 * Lets the hand use every button on the page: the one under the ring gets `data-picked`, and the
 * pick holds while the fingers close. It reads the page itself, so a new button needs no wiring.
 */
export function useButtons() {
  const picked = useRef<HTMLButtonElement | null>(null)

  const pick = useCallback((button: HTMLButtonElement | null) => {
    if (picked.current === button) return
    picked.current?.removeAttribute('data-picked')
    button?.setAttribute('data-picked', '')
    picked.current = button
  }, [])

  const lost = useCallback(() => pick(null), [pick])

  /** The button to press if the hand pinches now. */
  const current = useCallback(() => {
    const button = picked.current
    return button?.isConnected && !button.disabled ? button : null
  }, [])

  /** Returns whether the hand is on a button of `within`. */
  const point = useCallback((event: HandPoint, within: ParentNode): boolean => {
    if (!event.pinching) {
      let best: HTMLButtonElement | null = null
      let nearest = Infinity
      for (const button of within.querySelectorAll<HTMLButtonElement>('button:enabled')) {
        const distance = buttonDistance(event, button) - (button === picked.current ? STICK : 0)
        if (distance < nearest) [best, nearest] = [button, distance]
      }
      pick(best)
    }
    return current() !== null
  }, [current, pick])

  return { point, lost, current }
}
