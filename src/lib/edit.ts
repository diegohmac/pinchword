// One length edit at a time: idle -> loading -> ready -> (kept | cancelled | stale | failed).
// The script is never touched until Keep, and only if nothing changed since the request.
import type { Direction } from './doc.ts'

export type Variant = { stop: 1 | 2 | 3; text: string }
export type Stop = 0 | 1 | 2 | 3

type Open = {
  paragraphId: string
  direction: Direction
  sourceText: string
  revision: number
  requestId: number
  stop: Stop
}
export type EditState =
  | { status: 'idle' }
  | (Open & { status: 'loading' })
  | (Open & { status: 'ready'; variants: Variant[]; showOriginal: boolean })
  | (Open & { status: 'failed'; error: string })
  | (Open & { status: 'stale' })

export type EditEvent =
  | { type: 'open'; paragraphId: string; direction: Direction; sourceText: string; revision: number; requestId: number }
  | { type: 'move'; stop: Stop }
  | { type: 'received'; requestId: number; variants: Variant[] }
  | { type: 'failed'; requestId: number; error: string }
  | { type: 'docChanged'; revision: number }
  | { type: 'toggleOriginal' }
  | { type: 'close' }

export const idle: EditState = { status: 'idle' }

export function editReducer(state: EditState, ev: EditEvent): EditState {
  switch (ev.type) {
    case 'open':
      return {
        status: 'loading',
        paragraphId: ev.paragraphId,
        direction: ev.direction,
        sourceText: ev.sourceText,
        revision: ev.revision,
        requestId: ev.requestId,
        stop: 0,
      }
    case 'move':
      if (state.status === 'idle' || state.stop === ev.stop) return state
      return { ...state, stop: ev.stop }
    case 'received':
      // A late or superseded reply never reopens or changes an edit.
      if (state.status !== 'loading' || state.requestId !== ev.requestId) return state
      return { ...state, status: 'ready', variants: ev.variants, showOriginal: false }
    case 'failed':
      if (state.status !== 'loading' || state.requestId !== ev.requestId) return state
      return { ...state, status: 'failed', error: ev.error }
    case 'docChanged':
      if ((state.status === 'loading' || state.status === 'ready') && ev.revision !== state.revision) {
        const { paragraphId, direction, sourceText, revision, requestId, stop } = state
        return { status: 'stale', paragraphId, direction, sourceText, revision, requestId, stop }
      }
      return state
    case 'toggleOriginal':
      return state.status === 'ready' ? { ...state, showOriginal: !state.showOriginal } : state
    case 'close':
      return idle
  }
}

/** The text to show for the paragraph being edited, or null to show the paragraph as it is. */
export function previewText(state: EditState): string | null {
  if (state.status !== 'ready' || state.showOriginal || state.stop === 0) return null
  return state.variants.find((v) => v.stop === state.stop)?.text ?? null
}

/** What Keep would write, if Keep is allowed right now. */
export function keepable(state: EditState, currentText: string | undefined, revision: number): string | null {
  if (state.status !== 'ready' || state.stop === 0) return null
  if (revision !== state.revision || currentText !== state.sourceText) return null
  return state.variants.find((v) => v.stop === state.stop)?.text ?? null
}

/** Undo for kept edits. An entry only undoes if the paragraph still reads as the kept text. */
export type UndoEntry = { paragraphId: string; before: string; after: string; deltaSeconds: number; direction: Direction }
export function canUndo(entry: UndoEntry | undefined, currentText: string | undefined): boolean {
  return !!entry && currentText === entry.after
}
