// The text while options are open: the same page, with the rest dimmed, the option being
// previewed in place, and the options opened right at it.
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { Paragraph } from '../lib/doc.ts'
import { replacementFor, type Focus } from './focusModel.ts'
import { Scramble } from './Scramble.tsx'
import { wordDiff } from './wordDiff.ts'

const GAP = 8
const MARGIN = 12

function FocusedParagraph({ focus, unitRef }: { focus: Focus; unitRef: RefObject<HTMLSpanElement | null> }) {
  const { kind, range: { start, end } } = focus.unit
  const replacement = replacementFor(focus, focus.sel)
  if (kind === 'paragraph') return <span ref={unitRef} className="hm-unit"><Scramble text={replacement ?? focus.source} /></span>
  const original = focus.source.slice(start, end)
  const shown = replacement ?? original
  return (
    <>
      <span className="hm-dim">{focus.source.slice(0, start)}</span>
      <span ref={unitRef} className={kind === 'word' ? 'hm-unit hm-mark' : 'hm-unit'}>
        <Scramble text={shown} marks={kind === 'sentence' ? wordDiff(original, shown) : undefined} />
      </span>
      <span className="hm-dim">{focus.source.slice(end)}</span>
    </>
  )
}

type FocusTextProps = { focus: Focus; text: string; paragraphs: readonly Paragraph[]; children: ReactNode }

export function FocusText({ focus, text, paragraphs, children }: FocusTextProps) {
  const docRef = useRef<HTMLDivElement>(null)
  const unitRef = useRef<HTMLSpanElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const p = paragraphs.find(x => x.id === focus.unit.pid)

  // The page gains room above and below so the options always fit. Scroll by the same amount so
  // the text doesn't jump when it opens.
  useLayoutEffect(() => {
    const doc = docRef.current
    const scroller = doc?.closest<HTMLElement>('.hm-text')
    if (!doc || !scroller) return
    const room = parseFloat(getComputedStyle(doc).paddingTop) || 0
    scroller.scrollTop += room
    return () => {
      scroller.scrollTop -= room
    }
  }, [])

  useLayoutEffect(() => {
    const doc = docRef.current
    const unit = unitRef.current
    const pop = popRef.current
    const scroller = doc?.closest<HTMLElement>('.hm-text')
    if (!doc || !unit || !pop || !scroller) return

    // Keep the strip at its original horizontal position. Only move it vertically
    // when the line with the extra space moves, including while a preview wraps.
    let left = 0
    const place = (remeasure: boolean) => {
      if (remeasure) doc.style.setProperty('--room', `${pop.offsetHeight + 2 * GAP}px`)
      const lines = unit.getClientRects()
      const first = lines[0]
      if (!first) return
      const box = doc.getBoundingClientRect()
      if (focus.unit.kind === 'word') {
        if (remeasure) left = Math.max(0, Math.min(first.left - box.left, doc.clientWidth - pop.offsetWidth))
        pop.style.top = `${lines[lines.length - 1]!.bottom - box.top + GAP}px`
        pop.style.left = `${left}px`
      } else {
        pop.style.top = `${first.top - box.top - GAP - pop.offsetHeight}px`
      }
      const view = scroller.getBoundingClientRect()
      const shown = pop.getBoundingClientRect()
      const top = Math.min(shown.top, first.top)
      const bottom = Math.max(shown.bottom, first.bottom)
      if (top < view.top + MARGIN) scroller.scrollTop -= view.top + MARGIN - top
      else if (bottom > view.bottom - MARGIN) scroller.scrollTop += Math.min(bottom - view.bottom + MARGIN, top - view.top - MARGIN)
    }
    place(true)
    const resize = new ResizeObserver(() => place(true))
    resize.observe(pop)
    resize.observe(scroller)
    const changes = new MutationObserver(() => place(false))
    changes.observe(unit, { subtree: true, childList: true, characterData: true })
    return () => {
      changes.disconnect()
      resize.disconnect()
    }
  }, [focus.requestId, focus.status, focus.unit.kind])

  return (
    <div ref={docRef} className={`hm-doc hm-doc-${focus.unit.kind}`}>
      <div className="hm-read">
        {p ? (
          <>
            <span className="hm-dim">{text.slice(0, p.start)}</span>
            <FocusedParagraph focus={focus} unitRef={unitRef} />
            <span className="hm-dim">{text.slice(p.start + p.text.length)}</span>
          </>
        ) : text}
      </div>
      <div ref={popRef} className={`hm-pop hm-pop-${focus.unit.kind}`}>{children}</div>
    </div>
  )
}
