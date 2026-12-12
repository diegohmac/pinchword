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
  if (kind === 'paragraph') return <span ref={unitRef}><Scramble text={replacement ?? focus.source} /></span>
  const original = focus.source.slice(start, end)
  const shown = replacement ?? original
  return (
    <>
      <span className="hm-dim">{focus.source.slice(0, start)}</span>
      <span ref={unitRef} className={kind === 'word' ? 'hm-mark' : undefined}>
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
  // Use the original position as the anchor throughout a preview.
  const anchor = useRef<{ requestId: number; top: number; bottom: number; left: number } | null>(null)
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
    const place = (remeasure: boolean) => {
      const doc = docRef.current
      const lines = unitRef.current?.getClientRects()
      const unit = lines?.[0]
      const pop = popRef.current
      const scroller = doc?.closest<HTMLElement>('.hm-text')
      if (!doc || !lines || !unit || !pop || !scroller) return
      const box = doc.getBoundingClientRect()
      if (remeasure || anchor.current?.requestId !== focus.requestId) {
        anchor.current = { requestId: focus.requestId, top: unit.top - box.top, bottom: unit.bottom - box.top, left: unit.left - box.left }
      }
      const a = anchor.current!
      // Word choices sit below the word. Other strips sit above the text as it changes.
      if (focus.unit.kind === 'word') {
        const lastLine = lines[lines.length - 1]!
        pop.style.top = `${Math.max(a.bottom, lastLine.bottom - box.top) + GAP}px`
        pop.style.left = `${Math.max(0, Math.min(a.left, doc.clientWidth - pop.offsetWidth))}px`
      } else {
        pop.style.top = `${a.top - GAP - pop.offsetHeight}px`
        pop.style.left = '0px'
      }
      const view = scroller.getBoundingClientRect()
      const shown = pop.getBoundingClientRect()
      const top = Math.min(shown.top, box.top + a.top)
      const bottom = Math.max(shown.bottom, box.top + a.bottom)
      if (top < view.top + MARGIN) scroller.scrollTop -= view.top + MARGIN - top
      else if (bottom > view.bottom - MARGIN) scroller.scrollTop += Math.min(bottom - view.bottom + MARGIN, top - view.top - MARGIN)
    }
    place(false)
    const onResize = () => place(true)
    window.addEventListener('resize', onResize)
    // A synonym can wrap as its letters settle. Keep the whole preview above the strip.
    const word = focus.unit.kind === 'word' && unitRef.current
    const observer = word ? new MutationObserver(() => place(false)) : null
    if (word) observer?.observe(word, { subtree: true, childList: true, characterData: true })
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', onResize)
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
