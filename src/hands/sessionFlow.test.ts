import { expect, it } from 'vitest'
import { initialSession, sessionFlow } from './sessionFlow.ts'

it('explains camera use before consent and opens the script as soon as consent is given', () => {
  const stage = initialSession(false)
  expect(stage).toBe('explain')
  expect(sessionFlow(stage, { type: 'consent' })).toBe('write')
})

it('opens the script directly after prior consent', () => {
  expect(initialSession(true)).toBe('write')
})
