import { segment } from '../lib/segment.ts'
import { replacementFor, type Focus, type Kind } from './focusModel.ts'
import { Scramble } from './Scramble.tsx'
import { wordDiff } from './wordDiff.ts'

const LOADING: Record<Kind, string> = {
  word: 'Finding other words. This takes about 10 seconds.',
  sentence: 'Writing warmer and colder versions. This takes about 10 seconds.',
  paragraph: 'Writing shorter and longer versions. This takes about 10 seconds.',
}

function FocusedUnit({ focus, text }: { focus: Focus; text: string }) {
  const { kind, range: { start, end } } = focus.unit
  if (kind === 'paragraph') return <p><Scramble text={text} /></p>
  const original = focus.source.slice(start, end)
  const replacement = replacementFor(focus, focus.sel) ?? original
  if (kind === 'sentence') return <p><Scramble text={replacement} marks={wordDiff(original, replacement)} /></p>
  const sentence = segment(focus.source).sentences.find(range => range.start <= start && end <= range.end)
  return (
    <p>
      <span className="hm-dim">{focus.source.slice(sentence?.start ?? 0, start)}</span>
      <span className="hm-mark"><Scramble text={replacement} /></span>
      <span className="hm-dim">{focus.source.slice(end, sentence?.end)}</span>
    </p>
  )
}

export function FocusText({ focus, text }: { focus: Focus; text: string }) {
  return (
    <>
      <FocusedUnit focus={focus} text={text} />
      {focus.status === 'loading' && (
        <div className="hm-status" role="status">
          <span className="hm-spinner" />
          {LOADING[focus.unit.kind]}
        </div>
      )}
      {focus.unit.kind === 'paragraph' && focus.status === 'ready' && (!focus.shorter.length || !focus.longer.length) && (
        <div className="hm-status" role="status">
          Couldn’t get {focus.shorter.length ? 'longer' : 'shorter'} versions. Leave and open it again to retry.
        </div>
      )}
    </>
  )
}
