import { Fragment, type ReactNode } from 'react'
import type { Paragraph } from '../lib/doc.ts'
import type { Range, Segments } from '../lib/segment.ts'
import type { Kind } from './focusModel.ts'

export function browseTargetId(kind: Kind, pid: string, start: number): string {
  return JSON.stringify([kind, pid, start])
}

type BrowseUnitProps = Range & {
  kind: Kind
  pid: string
  picked: string | null
  children: ReactNode
}

function BrowseUnit({ kind, pid, start, end, picked, children }: BrowseUnitProps) {
  const id = browseTargetId(kind, pid, start)
  return (
    <span className={picked === id ? 'hm-glow' : undefined} data-unit={kind} data-start={start} data-end={end}>
      {children}
    </span>
  )
}

type BrowseTextProps = {
  text: string
  paragraphs: readonly Paragraph[]
  segments: ReadonlyMap<string, Segments>
  level: Kind
  picked: string | null
}

/**
 * The text exactly as typed, split into the units the hand can point at. It sits behind the
 * text box with see-through letters and the same layout, so only the glow shows.
 */
export function BrowseText({ text, paragraphs, segments, level, picked }: BrowseTextProps) {
  let after = 0
  const out: ReactNode[] = []
  for (const { id, text: ptext, start } of paragraphs) {
    out.push(text.slice(after, start))
    after = start + ptext.length
    const segs = segments.get(id)
    const ranges = level === 'paragraph' ? [{ start: 0, end: ptext.length }] : segs?.[`${level}s`] ?? []
    let at = 0
    out.push(
      <span key={id} data-pid={id}>
        {ranges.map(range => {
          // Keep the text between targets, including spaces and punctuation.
          const gap = ptext.slice(at, range.start)
          at = range.end
          return (
            <Fragment key={range.start}>
              {gap}
              <BrowseUnit kind={level} pid={id} {...range} picked={picked}>
                {ptext.slice(range.start, range.end)}
              </BrowseUnit>
            </Fragment>
          )
        })}
        {ptext.slice(at)}
      </span>,
    )
  }
  out.push(text.slice(after))
  return out
}
