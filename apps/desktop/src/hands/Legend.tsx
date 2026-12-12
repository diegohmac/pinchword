import type { Focus, Kind } from './focusModel.ts'

type LegendProps = { focus: Focus | null; browseKind: Kind; settingsOpen: boolean; grabbed: boolean }
type Item = { icons: string[]; text: string; lit?: boolean; level?: Kind }

const browseItems: Item[] = [
  { icons: ['☝️'], text: 'Words', level: 'word' },
  { icons: ['✌️'], text: 'Sentences', level: 'sentence' },
  { icons: ['🖐'], text: 'Paragraphs', level: 'paragraph' },
  { icons: ['🤏'], text: 'Pinch to open' },
  { icons: ['👉↕'], text: 'Point at the top or bottom edge to scroll' },
]

function legendItems(items: Item[]) {
  return items.map(({ icons, text, lit, level }, index) => (
    <span key={text} className={lit ? 'now' : undefined}>
      {icons.map((icon, index) => <i key={index}>{icon}</i>)}
      {' '}{level ? <em data-level={level}>{text}</em> : text}
      {index < items.length - 1 && <b aria-hidden="true">{' · '}</b>}
    </span>
  ))
}

export function Legend(props: LegendProps) {
  return <div className={props.focus || props.settingsOpen ? 'hm-legend' : 'hm-legend hm-legend-browse'}>{legendContent(props)}</div>
}

function legendContent({ focus, browseKind, settingsOpen, grabbed }: LegendProps) {
  if (settingsOpen) return legendItems([
    { icons: ['👉'], text: 'Point' },
    { icons: ['🤏'], text: 'Pinch to choose' },
    { icons: ['👎'], text: 'Thumbs down to close' },
  ])
  if (!focus) return legendItems(browseItems.map(item => ({ ...item, lit: browseKind === item.level })))
  const leave = { icons: ['👎'], text: 'Thumbs down to leave' }
  if (focus.status === 'loading') return legendItems([leave])
  if (focus.status === 'failed') return legendItems([
    { icons: ['🤏'], text: 'Pinch to try again' },
    leave,
  ])
  if (grabbed) return legendItems([
    { icons: ['↻'], text: 'Turn to explore' },
    { icons: ['🖐'], text: 'Open your hand to let go' },
    { icons: ['🤏'], text: 'Pinch to keep' },
  ])
  return legendItems([
    { icons: ['🖐'], text: 'Open your hand' },
    { icons: ['↻'], text: 'Grab and turn to explore' },
    { icons: ['🤏'], text: 'Pinch to keep' },
    leave,
  ])
}
