import { expect, it } from 'vitest'
import { initialCamera, rememberCameraOn } from './sessionFlow.ts'

const memory = () => {
  const mem = new Map<string, string>()
  return { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
}

it('asks with the card until the camera has been turned on once', () => {
  const storage = memory()
  expect(initialCamera(storage)).toBe('card')
  rememberCameraOn(storage)
  expect(initialCamera(storage)).toBe('on')
})

it('falls back to the card when storage is blocked', () => {
  expect(initialCamera({ getItem: () => { throw new Error('blocked') } })).toBe('card')
})
