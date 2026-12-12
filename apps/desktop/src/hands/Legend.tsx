import { TONE_LABELS, type Focus, type Kind } from './focusModel.ts'
import { Icon, type IconName } from './Icon.tsx'

const UNIT_PLURAL: Record<Kind, string> = { word: 'words', sentence: 'sentences', paragraph: 'paragraphs' }

type Mode = { focus: Focus | null; browseKind: Kind }

export function ModeLabel({ focus, browseKind }: Mode) {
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

  return <div className="hm-label">{label}</div>
}

type Item = { icon: IconName; text: string; fingers?: string; section?: boolean }
const browse: Item[] = [
  { icon: 'word', text: 'Words', fingers: '1 finger' },
  { icon: 'sentence', text: 'Sentences', fingers: '2 fingers' },
  { icon: 'paragraph', text: 'Paragraphs', fingers: '4 fingers' },
  { icon: 'pinch', text: 'Pinch to open', section: true },
  { icon: 'scroll', text: 'Make a fist at the top or bottom to scroll' },
]

function legendItems(items: Item[], level?: Kind) {
  return (
    <div className="hm-legend">
      {items.map(({ icon, text, fingers, section }) => (
        <div key={text} className={icon === level ? 'now' : undefined} data-section={section}>
          <Icon name={icon} />
          <span data-level={fingers ? icon : undefined}>{text}</span>
          {fingers && <small>{fingers}</small>}
        </div>
      ))}
    </div>
  )
}

export function SettingsLegend() {
  return legendItems([
    { icon: 'word', text: 'Point' },
    { icon: 'pinch', text: 'Pinch to choose' },
    { icon: 'down', text: 'Thumbs down to close' },
  ])
}

export function Legend({ focus, browseKind, grabbed }: Mode & { grabbed: boolean }) {
  if (!focus) return legendItems(browse, browseKind)
  const leave: Item = { icon: 'down', text: 'Thumbs down to leave' }
  if (focus.status === 'loading') return legendItems([leave])
  if (focus.status === 'failed') return legendItems([{ icon: 'pinch', text: 'Pinch to try again' }, leave])
  if (grabbed) return legendItems([
    { icon: 'turn', text: 'Turn to explore' },
    { icon: 'paragraph', text: 'Open your hand to let go' },
    { icon: 'pinch', text: 'Pinch to keep', section: true },
  ])
  return legendItems([
    { icon: 'paragraph', text: 'Open your hand' },
    { icon: 'turn', text: 'Grab and turn to explore' },
    { icon: 'pinch', text: 'Pinch to keep', section: true },
    leave,
  ])
}
