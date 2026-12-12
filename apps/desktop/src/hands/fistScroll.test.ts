import { describe, expect, it } from 'vitest'
import { FistScroll } from './fistScroll.ts'

const fist = (y: number) => ({ y, fist: true, open: false })
const open = (y: number) => ({ y, fist: false, open: true })

describe('fist scrolling', () => {
  it('starts in place and follows vertical travel in either direction without drifting', () => {
    const scroll = new FistScroll()
    const text = { scrollTop: 200 }
    expect(scroll.update(text, fist(320))).toBe(true)
    scroll.update(text, fist(320))
    expect(text.scrollTop).toBe(200)
    scroll.update(text, fist(397))
    expect(text.scrollTop).toBe(277)
    scroll.update(text, fist(300))
    expect(text.scrollTop).toBe(180)
    for (let i = 1; i <= 20; i++) scroll.update(text, fist(300 + i / 5))
    expect(text.scrollTop).toBe(184)
  })

  it('lets the hand reposition after opening or losing tracking', () => {
    const scroll = new FistScroll()
    const text = { scrollTop: 30 }
    scroll.update(text, fist(100))
    expect(scroll.update(text, open(200))).toBe(false)
    scroll.update(text, fist(500))
    scroll.reset()
    scroll.update(text, fist(10))
    expect(text.scrollTop).toBe(30)
  })

  it('keeps pointing paused through an uncertain pose without counting the missed movement', () => {
    const scroll = new FistScroll()
    const text = { scrollTop: 40 }
    const unclear = { y: 120, fist: false, open: false }
    expect(scroll.update(text, unclear)).toBe(false)
    scroll.update(text, fist(100))
    expect(scroll.update(text, unclear)).toBe(true)
    scroll.update(text, fist(180))
    scroll.update(text, fist(185))
    expect(text.scrollTop).toBe(45)
  })

  it('never carries movement between the draft, Settings and the dial', () => {
    const scroll = new FistScroll()
    const text = { scrollTop: 100 }
    const panel = { scrollTop: 0 }
    scroll.update(text, fist(100))
    scroll.update(panel, fist(300))
    scroll.update(panel, fist(350))
    expect(panel.scrollTop).toBe(50)
    expect(scroll.update(null, fist(400))).toBe(false)
    scroll.update(text, fist(450))
    expect(text.scrollTop).toBe(100)
  })
})
