import { useEffect, useState } from 'react'
import { formatClock, paceFromRead } from '../lib/duration.ts'

type Props = {
  paragraphs: string[]
  estimateSeconds: number
  onUsePace: (wpm: number) => void
  onClose: () => void
}

/** Starts timing as soon as it opens. One read sets the writer's own pace. */
export function TimedRead({ paragraphs, estimateSeconds, onUsePace, onClose }: Props) {
  const [startedAt] = useState(() => performance.now())
  const [now, setNow] = useState(startedAt)
  const [doneSeconds, setDoneSeconds] = useState<number | null>(null)

  useEffect(() => {
    if (doneSeconds !== null) return
    const id = setInterval(() => setNow(performance.now()), 200)
    return () => clearInterval(id)
  }, [doneSeconds])

  if (doneSeconds === null) {
    return (
      <div className="timer">
        <div className="state" data-testid="timed-read">
          Read the script out loud at your normal pace. Press Stop when you finish.
          <div className="clock">{formatClock((now - startedAt) / 1000)}</div>
          <div className="actions" style={{ marginTop: 0 }}>
            <button className="btn primary" onClick={() => setDoneSeconds((performance.now() - startedAt) / 1000)} autoFocus>
              Stop
            </button>
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    )
  }

  const pace = paceFromRead(paragraphs, doneSeconds)
  return (
    <div className="timer">
      <div className="state" data-testid="timed-read">
        {pace === null ? (
          <>
            That read was too short to measure. Try again.
            <div className="actions">
              <button className="btn" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            You read it in <b>{formatClock(doneSeconds)}</b>. We estimated {formatClock(estimateSeconds)}.
            <br />
            <br />
            Estimates now use your pace of {pace} words a minute.
            <div className="actions">
              <button className="btn primary" onClick={() => onUsePace(pace)}>
                Use my pace
              </button>
              <button className="btn" onClick={onClose}>
                Keep the default
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
