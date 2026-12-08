import { afterEach, expect, it, vi } from 'vitest'
import type { HandFrame } from '../camera/gestures.ts'
import { logDevHandsFrame } from './devHooks.ts'
import { makeHand } from './testHands.ts'

afterEach(() => vi.unstubAllGlobals())

it('records each hand frame as received', () => {
  const frames: HandFrame[] = []
  vi.stubGlobal('window', { __handsLog: frames })
  const first = { t: 10, hands: [] }
  const second = { t: 20, hands: [makeHand()] }
  logDevHandsFrame(first)
  logDevHandsFrame(second)
  expect(frames).toEqual([first, second])
})

it('only records when a recording is active', () => {
  const w = {}
  vi.stubGlobal('window', w)
  logDevHandsFrame({ t: 10, hands: [] })
  expect(w).toEqual({})
})
