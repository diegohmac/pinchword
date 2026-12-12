import { describe, expect, it } from 'vitest'
import { edgeAt, edgeSize, edgeSpeed, scrollRoom, type Area } from './edgeScroll.ts'

// A 600 pixel high text area, scrolled partway, with 1000 pixels of text below the top.
const area: Area = { left: 0, top: 100, right: 800, bottom: 700, scrollTop: 200, scrollHeight: 1800, clientHeight: 600 }
const SIZE = 60

describe('edge scrolling', () => {
  it('sizes edges by the window, within limits', () => {
    expect(edgeSize(800)).toBe(80)
    expect(edgeSize(300)).toBe(40)
    expect(edgeSize(2000)).toBe(96)
  })

  it('finds the edge and how deep the point is in it', () => {
    expect(edgeAt(area, { x: 400, y: 400 }, SIZE, false)).toBeNull()
    expect(edgeAt(area, { x: 400, y: 160 }, SIZE, false)).toBeNull()
    expect(edgeAt(area, { x: 400, y: 145 }, SIZE, false)).toEqual({ edge: 'up', depth: 0.25 })
    expect(edgeAt(area, { x: 400, y: 130 }, SIZE, false)).toEqual({ edge: 'up', depth: 0.5 })
    expect(edgeAt(area, { x: 400, y: 685 }, SIZE, false)).toEqual({ edge: 'down', depth: 0.75 })
  })

  it('counts past the border only when asked, and never beside the area', () => {
    expect(edgeAt(area, { x: 400, y: 20 }, SIZE, false)).toBeNull()
    expect(edgeAt(area, { x: 400, y: 20 }, SIZE, true)).toEqual({ edge: 'up', depth: 1 })
    expect(edgeAt(area, { x: 400, y: 790 }, SIZE, true)).toEqual({ edge: 'down', depth: 1 })
    expect(edgeAt(area, { x: 900, y: 690 }, SIZE, true)).toBeNull()
  })

  it('ignores an edge with nothing more to see that way', () => {
    const top = { ...area, scrollTop: 0 }
    expect(scrollRoom(top)).toEqual({ up: false, down: true })
    expect(edgeAt(top, { x: 400, y: 130 }, SIZE, true)).toBeNull()
    const end = { ...area, scrollTop: 1200 }
    expect(scrollRoom(end)).toEqual({ up: true, down: false })
    expect(edgeAt(end, { x: 400, y: 690 }, SIZE, true)).toBeNull()
  })

  it('speeds up the deeper the point goes', () => {
    expect(edgeSpeed(0)).toBeCloseTo(0.3)
    expect(edgeSpeed(1)).toBeCloseTo(1.8)
    expect(edgeSpeed(0.5)).toBeLessThan((edgeSpeed(0) + edgeSpeed(1)) / 2)
  })
})
