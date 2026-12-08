import type { LevelShape } from './shapes.ts'
import type { Kind } from './focusModel.ts'

export const LEVEL_HOLD_MS = 150

type Count = NonNullable<LevelShape>

export type LevelHold = {
  wanted: Kind
  hold: { shape: Count; since: number } | null
}

const levelByShape = { one: 'word', two: 'sentence', four: 'paragraph' } as const

export function levelFromShape(state: LevelHold, shape: LevelShape, pinching: boolean, t: number): LevelHold {
  if (shape === null || pinching) {
    return state.hold ? { wanted: state.wanted, hold: null } : state
  }
  const hold = state.hold?.shape === shape ? state.hold : { shape, since: t }
  const wanted = t - hold.since >= LEVEL_HOLD_MS ? levelByShape[shape] : state.wanted
  return hold === state.hold && wanted === state.wanted ? state : { wanted, hold }
}
