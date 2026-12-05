import { formatClock } from '../lib/duration.ts'

type Props = {
  /** Seconds per paragraph, each including the pause after it, so they add up to the script's time. */
  segments: { id: string; secs: number }[]
  selectedId: string | null
  /** Seconds of the previewed version (with its pause), when one is showing. */
  previewSecs: number | null
  goalSeconds: number
}

export function ReadBar({ segments, selectedId, previewSecs, goalSeconds }: Props) {
  const previewing = previewSecs !== null && segments.some((s) => s.id === selectedId)
  const shownSecs = (s: { id: string; secs: number }) => (previewing && s.id === selectedId ? previewSecs! : s.secs)
  const total = segments.reduce((a, s) => a + shownSecs(s), 0)
  const diff = Math.round(total - goalSeconds)
  const goal = formatClock(goalSeconds)
  const status =
    diff > 0 ? `${diff} s over your ${goal} goal` : diff < 0 ? `${-diff} s under your ${goal} goal` : `Right on your ${goal} goal`
  const selected = segments.find((s) => s.id === selectedId)
  const cut = previewing && selected ? Math.max(0, selected.secs - previewSecs!) : 0
  const room = Math.max(0, goalSeconds - total)
  // The hatched cut keeps its place on the bar, so the goal line stays put while previewing.
  const units = total + cut + room

  return (
    <div className="read">
      <div className="readtop">
        <div className="big" data-testid="total">
          {formatClock(total)}
          <small>{previewing ? 'with this version' : 'read aloud'}</small>
        </div>
        <div className={`over${diff > 0 ? '' : ' ok'}`} data-testid="status">
          {status}
        </div>
      </div>
      <div className="track" aria-hidden="true">
        {segments.map((s) => [
          <div
            key={s.id}
            className={`seg${s.id === selectedId ? ' sel' : ''}`}
            style={{ flexGrow: shownSecs(s), flexBasis: 0 }}
          />,
          s.id === selectedId && cut > 0 ? <div key={`${s.id}-cut`} className="seg ghost" style={{ flexGrow: cut, flexBasis: 0 }} /> : null,
        ])}
        {room > 0 ? <div className="seg room" style={{ flexGrow: room, flexBasis: 0 }} /> : null}
        <div className="goal" style={{ left: `${(100 * Math.min(goalSeconds, units)) / units}%` }}>
          <span>Goal {goal}</span>
        </div>
      </div>
      <div className="readpad" />
    </div>
  )
}
