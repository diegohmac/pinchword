import type { HandPoint } from './pointer.ts'

type Scroller = Pick<HTMLElement, 'scrollTop'>
type Point = Pick<HandPoint, 'y' | 'fist' | 'open'>

/** The first closed frame sets the starting height. Only movement while closed scrolls. */
export class FistScroll {
  private target: Scroller | null = null
  private lastY: number | null = null

  reset() {
    this.target = null
    this.lastY = null
  }

  /** True while the hand belongs to scrolling, so pointing can't also pick text or buttons. */
  update(target: Scroller | null, { y, fist, open }: Point): boolean {
    if (!target || (!fist && open) || target !== this.target) this.reset()
    if (!target) return false
    if (!fist) {
      // A turning fist can briefly be unreadable. Keep the pick clear until a finger opens,
      // but never scroll across the gap.
      this.lastY = null
      return this.target !== null
    }

    // Round positions before subtracting so slow movements of less than a pixel add up.
    // The browser clamps scrollTop at both ends, so reversing works immediately.
    const nextY = Math.round(y)
    if (this.lastY !== null && nextY !== this.lastY) target.scrollTop += nextY - this.lastY
    this.target = target
    this.lastY = nextY
    return true
  }
}
