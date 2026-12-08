import { formatClock } from '../lib/duration.ts'
import { TONE_LABELS, type Focus, type Kind } from './focusModel.ts'

const UNIT_PLURAL: Record<Kind, string> = { word: 'words', sentence: 'sentences', paragraph: 'paragraphs' }

type TopBarProps = {
  focus: Focus | null
  browseKind: Kind
  total: number
  goalSeconds: number
  onOpenSettings: () => void
  onExit: () => void
}

export function BackToScript({ onExit }: { onExit: () => void }) {
  return <button className="hm-exit" onClick={onExit} aria-keyshortcuts="Escape">Back to script <kbd>Esc</kbd></button>
}

export function TopBar({ focus, browseKind, total, goalSeconds, onOpenSettings, onExit }: TopBarProps) {
  const label = (() => {
    if (!focus) return <b>Browsing {UNIT_PLURAL[browseKind]}</b>
    const original = focus.source.slice(focus.unit.range.start, focus.unit.range.end)
    if (focus.unit.kind === 'word')
      return (
        <>
          <b>Word</b> <span>{original}</span>
        </>
      )
    if (focus.unit.kind === 'sentence')
      return (
        <>
          <b>Sentence tone</b> <span>{TONE_LABELS[focus.sel]}</span>
        </>
      )
    const s = focus.sel
    return (
      <>
        <b>Paragraph length</b> <span>{s < 0 ? `Shorter, ${-s} of 3` : s > 0 ? `Longer, ${s} of 3` : 'Original'}</span>
      </>
    )
  })()

  return (
    <div className="hm-top">
      <div className="hm-label">{label}</div>
      <div className="hm-right">
        <span>
          {formatClock(total)} read aloud, goal {formatClock(goalSeconds)}
        </span>
        <button className="hm-exit" onClick={onOpenSettings}>
          Settings
        </button>
        <BackToScript onExit={onExit} />
      </div>
    </div>
  )
}
