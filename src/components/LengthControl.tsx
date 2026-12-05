import { useRef } from 'react'
import type { EditState, Stop } from '../lib/edit.ts'

type Props = {
  state: Exclude<EditState, { status: 'idle' }>
  labels: [string, string, string, string]
  canKeep: boolean
  /** Camera mode is on, so the gesture hints show. */
  camera: boolean
  onMove: (stop: Stop) => void
  onKeep: () => void
  onCancel: () => void
  onToggleOriginal: () => void
  onRetry: () => void
}

const POS = [0, 100 / 3, 200 / 3, 100]

export function LengthControl({ state, labels, canKeep, camera, onMove, onKeep, onCancel, onToggleOriginal, onRetry }: Props) {
  const rail = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const verb = state.direction === 'shorter' ? 'shorter' : 'longer'

  const stopAt = (clientX: number): Stop => {
    const r = rail.current!.getBoundingClientRect()
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width))
    return Math.round(f * 3) as Stop
  }

  return (
    <div className="control" data-testid="length-control">
      <div
        ref={rail}
        className="rail"
        role="slider"
        tabIndex={0}
        aria-label={`Length, ${verb}`}
        aria-valuemin={0}
        aria-valuemax={3}
        aria-valuenow={state.stop}
        aria-valuetext={labels[state.stop]}
        onPointerDown={(e) => {
          dragging.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          onMove(stopAt(e.clientX))
        }}
        onPointerMove={(e) => dragging.current && onMove(stopAt(e.clientX))}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <div className="line" />
        {POS.map((left, i) => (
          <span key={i} className="stop" style={{ left: `${left}%` }} />
        ))}
        <div className="thumb" style={{ left: `${POS[state.stop]}%` }} />
      </div>
      <div className="labels">
        {labels.map((l, i) => (
          <span key={i} className={i === state.stop ? 'at' : ''} style={{ left: `${POS[i]}%` }}>
            {l}
          </span>
        ))}
      </div>

      {state.status === 'loading' && (
        <div className="state" role="status">
          Writing {verb} versions{camera ? '. You can lower your hands while they load.' : ''}
          <div className="shimmer" style={{ width: '92%' }} />
          <div className="shimmer" style={{ width: '70%' }} />
        </div>
      )}
      {state.status === 'stale' && (
        <div className="state" role="status">
          You edited the script, so these versions no longer fit.{' '}
          <button className="link" onClick={onRetry}>
            Get new versions
          </button>
        </div>
      )}
      {state.status === 'failed' && (
        <div className="state" role="alert">
          <span className="err">Couldn't get versions.</span> Check your connection and try again. Your text is unchanged.{' '}
          <button className="link" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}

      <div className="actions">
        <button className="btn primary" onClick={onKeep} disabled={!canKeep}>
          Keep<span className="kbd">Enter</span>
        </button>
        <button className="btn" onClick={onCancel}>
          Cancel<span className="kbd">Esc</span>
        </button>
        {state.status === 'ready' && state.stop > 0 && (
          <button className="link" onClick={onToggleOriginal}>
            {state.showOriginal ? 'Show new version' : 'Show original'}
          </button>
        )}
        {state.status === 'ready' && <span className="meta">3 {verb} versions</span>}
      </div>
      {camera && state.status === 'ready' && <p className="gesture-hint">✊ Close one hand to keep. ✋ Hold up an open hand to cancel.</p>}
    </div>
  )
}
