import type { Focus, Kind } from './focusModel.ts'

type LegendProps = { focus: Focus | null; browseKind: Kind; grabbed: boolean }
type Item = { icons: string[]; text: string; lit?: boolean; level?: Kind }

const browseItems: Item[] = [
  { icons: ['☝️'], text: 'Words', level: 'word' },
  { icons: ['✌️'], text: 'Sentences', level: 'sentence' },
  { icons: ['🖐'], text: 'Paragraphs', level: 'paragraph' },
  { icons: ['✊'], text: 'Close to open' },
  { icons: ['🤏↕'], text: 'Drag to scroll' },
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
  return <div className={props.focus ? 'hm-legend' : 'hm-legend hm-legend-browse'}>{legendContent(props)}</div>
}

function legendContent({ focus, browseKind, grabbed }: LegendProps) {
  if (!focus) return legendItems(browseItems.map(item => ({ ...item, lit: browseKind === item.level })))
  if (focus.status === 'loading') return <span><i>Esc</i>Esc to leave</span>
  if (focus.status === 'failed') return legendItems([
    { icons: ['☝️', '✊'], text: 'Point and close' },
    { icons: ['👎'], text: 'Leave' },
  ])
  return legendItems([
    { icons: ['🤏', '⟳'], text: 'Grab and turn the knob', lit: grabbed },
    { icons: ['✊'], text: 'Close to keep' },
    { icons: ['👎'], text: 'Leave' },
  ])
}
