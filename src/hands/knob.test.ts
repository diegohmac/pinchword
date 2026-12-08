import { describe, expect, it } from 'vitest'
import { knobAngle, nudgeKnob, NUDGE_STEP, optionAngles, pickKnob, startKnob, type KnobTurn } from './knob.ts'

const degrees = (deg: number) => deg * Math.PI / 180
const width = 1000
const step = NUDGE_STEP * width
const stops = optionAngles(7, 3)
const nudge = (state: KnobTurn, steps: number, count = 7) => nudgeKnob(state, 500 + steps * step, width, count)

describe('knob', () => {
  it.each([
    [5, [-90, -45, 0, 45, 90]],
    [7, [-90, -60, -30, 0, 30, 60, 90]],
  ] as const)('places %i options on the arc with the original on top', (count, angles) => {
    expect(optionAngles(count, Math.floor(count / 2))).toEqual(angles.map(degrees))
  })

  it('puts the original at the top even when the sides have different counts', () => {
    expect(optionAngles(6, 2)).toEqual([-90, -45, 0, 30, 60, 90].map(degrees))
  })

  it('anchors where the pinch starts and moves one option per nudge step either way', () => {
    const grabbed = nudge(startKnob(3), 1.7)
    expect(grabbed.position).toBe(3)
    const right = nudge(grabbed, 3.7)
    expect(right.position).toBeCloseTo(5)
    const left = nudge(right, 0.2)
    expect(left.position).toBeCloseTo(1.5)
    expect(left.atEnd).toBeNull()
  })

  it('clamps both ends, flags the push and turns back at once', () => {
    const grabbed = nudge(startKnob(3), 0)
    const right = nudge(grabbed, 4)
    expect(right).toMatchObject({ position: 6, atEnd: 'right' })
    expect(nudge(right, 5)).toMatchObject({ position: 6, atEnd: 'right' })
    const back = nudge(nudge(right, 5), 4.5)
    expect(back.position).toBeCloseTo(5.5)
    expect(back.atEnd).toBeNull()
    expect(nudge(back, -2)).toMatchObject({ position: 0, atEnd: 'left' })
  })

  it('a new grab starts from the given option, not where the last grab ended', () => {
    const first = nudge(nudge(startKnob(3), 0), 1.4)
    expect(first.position).toBeCloseTo(4.4)
    const again = nudge(nudge(startKnob(pickKnob(first.position, 3)), 2), 3)
    expect(again.position).toBeCloseTo(5)
  })

  it('maps positions between stops to angles between their labels', () => {
    expect(knobAngle(3, stops)).toBe(0)
    expect(knobAngle(4.5, stops)).toBeCloseTo(degrees(45))
    expect(knobAngle(0.25, stops)).toBeCloseTo(degrees(-82.5))
    expect(knobAngle(6, stops)).toBeCloseTo(degrees(90))
    const uneven = optionAngles(4, 0)
    expect(knobAngle(1.5, uneven)).toBeCloseTo(degrees(45))
  })

  it('picks partway between stops with hysteresis when moving either way', () => {
    expect(pickKnob(3.59, 3)).toBe(3)
    expect(pickKnob(3.61, 3)).toBe(4)
    expect(pickKnob(3.41, 4)).toBe(4)
    expect(pickKnob(3.39, 4)).toBe(3)
    expect(pickKnob(2.41, 3)).toBe(3)
    expect(pickKnob(2.39, 3)).toBe(2)
  })

  it('clamps a length knob with a missing side to the stops that exist', () => {
    const grabbed = nudge(startKnob(0), 0, 4)
    const left = nudge(grabbed, -1, 4)
    expect(left).toMatchObject({ position: 0, atEnd: 'left' })
    const right = nudge(left, 4, 4)
    expect(right).toMatchObject({ position: 3, atEnd: 'right' })
    expect(pickKnob(right.position, 0)).toBe(3)
  })
})
