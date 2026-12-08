import { describe, expect, it } from 'vitest'
import {
  clipTargets, EMPTY_PREVIEW_DWELL, EMPTY_TARGET_PICK, nearestTarget, pickTarget, pickWhilePointing,
  PREVIEW_DWELL_MS, previewDwell, RELEASE_MS, SNAP_MAX, SWITCH_DWELL_MS, targetDistance, type TargetPick,
} from './targets.ts'

const height = 1000
const a = { id: 'a', rects: [{ left: 0, right: 100, top: 0, bottom: 20 }] }
const b = { id: 'b', rects: [{ left: 102, right: 125, top: 0, bottom: 20 }] }
const targets = [a, b]
const pick = (x: number, y: number, previous: TargetPick = EMPTY_TARGET_PICK, t = 0) =>
  pickTarget({ x, y }, targets, previous, height, t)

describe('pointer targets', () => {
  it('uses the nearest rectangle, with zero distance inside', () => {
    expect(targetDistance({ x: 50, y: 5 }, a)).toBe(0)
    expect(targetDistance({ x: 103, y: 24 }, a)).toBe(5)
    expect(pick(140, 10).id).toBe('b')
  })

  it('uses individual lines and clips rectangles to visible layout', () => {
    const wrapped = { ...a, rects: [...a.rects, { left: 5, right: 30, top: 30, bottom: 50 }] }
    expect(targetDistance({ x: 9, y: 45 }, wrapped)).toBe(0)
    expect(targetDistance({ x: 90, y: 45 }, wrapped)).toBe(25)
    const clipped = clipTargets([wrapped, b], { left: 10, right: 80, top: 25, bottom: 45 })
    expect(clipped).toEqual([{ id: 'a', rects: [{ left: 10, right: 30, top: 30, bottom: 45 }] }])
    expect(nearestTarget({ x: 90, y: 0 }, clipped)?.id).toBe('a')
  })

  it('limits snapping to nearby targets', () => {
    expect(pick(50, 20 + SNAP_MAX * height).id).toBe('a')
    expect(pick(50, 21 + SNAP_MAX * height).id).toBeNull()
    expect(nearestTarget({ x: 50, y: 400 }, targets)).toEqual({ id: 'a', distance: 380 })
  })

  it('requires the margin and a full dwell to switch between two nearby lines', () => {
    const initial = pick(50, 10)
    const tooLittle = pick(105, 50, initial, 10)
    expect(tooLittle.challenger).toBeNull()
    const pending = pick(130, 23, tooLittle, 30)
    expect(pending).toMatchObject({ id: 'a', challenger: { id: 'b', since: 30 } })
    expect(pick(130, 23, pending, 30 + SWITCH_DWELL_MS - 1).id).toBe('a')
    expect(pick(130, 23, pending, 30 + SWITCH_DWELL_MS).id).toBe('b')
  })

  it('switches after dwelling inside a short neighbor even when it cannot earn the margin', () => {
    const initial = pick(99, 10)
    const pending = pick(103, 10, initial, 33)
    expect(pending.id).toBe('a')
    expect(pick(103, 10, pending, 33 + SWITCH_DWELL_MS).id).toBe('b')
  })

  it('drops a pick after sustained time out of reach and resets that timer when the pointer returns', () => {
    const initial = pick(50, 10)
    const away = pick(800, 900, initial, 40)
    expect(pick(800, 900, away, 40 + RELEASE_MS - 1).id).toBe('a')
    expect(pick(800, 900, away, 40 + RELEASE_MS).id).toBeNull()
    const returned = pick(50, 10, away, 40 + RELEASE_MS - 20)
    expect(pick(800, 900, returned, 40 + RELEASE_MS).id).toBe('a')
  })

  it('freezes the current pick and restarts the switch dwell after an unclear shape', () => {
    const initial = pick(50, 10)
    const pending = pick(110, 10, initial, 20)
    const hand = { x: 110, y: 10, t: 400, pinching: false, closed: true } as const
    const frozen = pickWhilePointing({ ...hand, shape: null }, targets, pending, height)
    expect(frozen).toEqual(initial)
    const resumed = pickWhilePointing({ ...hand, shape: 'one', closed: false }, targets, frozen, height)
    expect(resumed).toMatchObject({ id: 'a', challenger: { id: 'b', since: 400 } })
    expect(pick(110, 10, resumed, 400 + SWITCH_DWELL_MS).id).toBe('b')
  })

  it('previews after a continuous point and counts time spent switching to the new target', () => {
    const first = pick(50, 10)
    const dwell = previewDwell(EMPTY_TARGET_PICK, first, EMPTY_PREVIEW_DWELL, 0)
    expect(previewDwell(first, first, dwell, PREVIEW_DWELL_MS - 1).previewed).toBe(false)
    const preview = previewDwell(first, first, dwell, PREVIEW_DWELL_MS)
    expect(preview.previewed).toBe(true)

    const pending = pick(110, 10, first, 200)
    expect(previewDwell(first, pending, preview, 200)).toBe(preview)
    const second = pick(110, 10, pending, 200 + SWITCH_DWELL_MS)
    const next = previewDwell(pending, second, preview, 200 + SWITCH_DWELL_MS)
    expect(next.previewed).toBe(false)
    expect(previewDwell(second, second, next, 200 + PREVIEW_DWELL_MS).previewed).toBe(true)
  })

  it('starts the preview dwell again after a break before the first preview', () => {
    const first = pick(50, 10)
    const dwell = previewDwell(EMPTY_TARGET_PICK, first, EMPTY_PREVIEW_DWELL, 0)
    const away = pick(800, 900, first, 100)
    const interrupted = previewDwell(first, away, dwell, 100)
    expect(interrupted).toBe(EMPTY_PREVIEW_DWELL)
    const back = pick(50, 10, away, 200)
    expect(previewDwell(away, back, interrupted, 200)).toEqual({ since: 200, previewed: false })
  })
})
