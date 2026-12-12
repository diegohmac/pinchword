// The writer's text as an ordinary text box, with the pointing layer drawn behind it. The box
// grows with its text, so the page's text column scrolls both layers together and the units the
// hand points at always sit under the letters they belong to.
import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { Paragraph } from '../lib/doc.ts'
import type { Segments } from '../lib/segment.ts'
import { BrowseText } from './BrowseText.tsx'
import type { Kind } from './focusModel.ts'

export type Caret = { start: number; end: number }

type EditTextProps = {
  text: string
  paragraphs: readonly Paragraph[]
  segments: ReadonlyMap<string, Segments>
  level: Kind
  picked: string | null
  onChange: (text: string) => void
  /** Where the cursor was when an options screen replaced the box, put back when it returns. */
  caretRef: RefObject<Caret | null>
}

export function EditText({ text, paragraphs, segments, level, picked, onChange, caretRef }: EditTextProps) {
  const boxRef = useRef<HTMLTextAreaElement>(null)

  // Fit the box to its text without moving the page's scroll position.
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    const fit = () => {
      const scroller = box.closest<HTMLElement>('.hm-text')
      const top = scroller?.scrollTop ?? 0
      box.style.height = 'auto'
      box.style.height = `${box.scrollHeight}px`
      if (scroller) scroller.scrollTop = top
    }
    fit()
    // Dismissing setup can change the column width without resizing the window.
    const observer = new ResizeObserver(fit)
    observer.observe(box.closest('.hm-text')!)
    return () => observer.disconnect()
  }, [text])

  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    const caret = caretRef.current
    box.focus({ preventScroll: true })
    if (caret) box.setSelectionRange(caret.start, caret.end)
    return () => {
      caretRef.current = { start: box.selectionStart, end: box.selectionEnd }
    }
  }, [caretRef])

  return (
    <div className="hm-edit">
      <div className="hm-edit-mirror" aria-hidden="true">
        <BrowseText text={text} paragraphs={paragraphs} segments={segments} level={level} picked={picked} />
      </div>
      <textarea
        ref={boxRef}
        className="hm-edit-input"
        rows={1}
        aria-label="Text"
        placeholder="Type or paste your text here"
        value={text}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}
