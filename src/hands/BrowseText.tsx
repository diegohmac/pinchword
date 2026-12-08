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
    <span className={picked === id ? 'hm-glow' : 'hm-quiet'} data-unit={kind} data-start={start} data-end={end}>
      {children}
    </span>
  )
}

type BrowseTextProps = {
  paragraphs: readonly Paragraph[]
  segments: ReadonlyMap<string, Segments>
  level: Kind
  picked: string | null
}

export function BrowseText({ paragraphs, segments, level, picked }: BrowseTextProps) {
  return paragraphs.map(({ id, text }) => {
    const segs = segments.get(id)
    const ranges = level === 'paragraph' ? [{ start: 0, end: text.length }] : segs?.[`${level}s`] ?? []
    let at = 0
    return (
      <p key={id} data-pid={id} className="hm-quiet">
        {ranges.map(range => {
          // Keep the text between targets, including spaces and punctuation.
          const gap = text.slice(at, range.start)
          at = range.end
          return (
            <Fragment key={range.start}>
              {gap}
              <BrowseUnit kind={level} pid={id} {...range} picked={picked}>
                {text.slice(range.start, range.end)}
              </BrowseUnit>
            </Fragment>
          )
        })}
        {text.slice(at)}
      </p>
    )
  })
}
