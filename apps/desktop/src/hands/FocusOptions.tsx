import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ProblemText } from '../components/ProblemText.tsx'
import { openInstallPage } from '../lib/api.ts'
import { CLI_NAMES } from '../lib/engines.ts'
import { wordCount } from '../lib/doc.ts'
import { Dial } from './dial.ts'
import { isOriginal, optionOrder, replacementFor, TONE_LABELS, type Focus, type Kind } from './focusModel.ts'
import type { HandPoint } from './pointer.ts'
import { pinchApart, PINCH_TOGETHER } from './shapes.ts'

/** Turning a hand that grabbed like a dial steps through the options. Where it is on the screen doesn't matter. */
export function useOptionDial(
  focus: Focus | null,
  focusRef: RefObject<Focus | null>,
  preview: (selection: number | null) => void,
  tick: (pitch: number) => void,
) {
  const dial = useRef(new Dial())
  const [grabbed, setGrabbed] = useState(false)
  const held = useRef<number | null>(null)
  const steppedAt = useRef(-Infinity)
  const request = focus?.requestId
  const status = focus?.status
  useLayoutEffect(() => {
    dial.current.reset()
    setGrabbed(false)
    held.current = null
  }, [request, status])

  return {
    grabbed,
    lost() {
      dial.current.reset()
      setGrabbed(false)
    },
    mousePreview(selection: number | null) {
      preview(selection ?? held.current)
    },
    show(selection: number) {
      held.current = selection
      preview(selection)
    },
    /** Whether the dial moved to another option since `t`. Letting go of it can look like a pinch, but then it isn't one. */
    steppedSince: (t: number) => steppedAt.current >= t,
    /** Returns how far the dial has turned in degrees, or null while the hand isn't holding it. */
    point(event: HandPoint): number | null {
      const current = focusRef.current
      if (!current || current.requestId !== request || current.status !== status || current.status !== 'ready') return null
      // A hand round a small dial touches the thumb with every finger too, so only a pinch with the index stops the turn.
      const frozen = event.pinching && !!event.hand && pinchApart(event.hand) >= PINCH_TOGETHER
      const step = event.hand ? dial.current.update(event.hand, event.t, frozen) : 0
      const { turned } = dial.current
      setGrabbed(turned !== null)
      if (!step) return turned
      steppedAt.current = event.t
      const options = optionOrder(current)
      const index = Math.min(options.length - 1, Math.max(0, options.indexOf(current.sel) + step))
      const next = options[index]!
      if (current.sel !== next && !isOriginal(current, next)) {
        // The demo descends through the last four words and rises with the tone or length.
        if (current.unit.kind === 'word') tick(index - (options.length - 5))
        else if (current.unit.kind === 'sentence') tick(next)
        else tick(next < 0 ? 3 + next : next - 1)
      }
      held.current = next
      preview(next)
      return turned
    },
  }
}

const LOADING: Record<Kind, string> = {
  word: 'Finding other words. This takes about 10 seconds.',
  sentence: 'Writing warmer and colder versions. This takes about 10 seconds.',
  paragraph: 'Writing shorter and longer versions. This takes about 10 seconds.',
}

type FocusOptionsProps = {
  focus: Focus
  keep: (selection: number) => void
  preview: (selection: number | null) => void
  retry: () => void
  leave: () => void
}

function lengthLabel(f: Focus, selection: number) {
  const words = wordCount(replacementFor(f, selection) ?? f.source)
  return (
    <>
      {selection < 0 ? 'Shorter' : selection > 0 ? 'Longer' : 'Original'}
      <small>{words === 1 ? '1 word' : `${words} words`}</small>
    </>
  )
}

/** What opens at the text: the options once they're ready, or a card while waiting or after a failure. */
export function FocusOptions({ focus, keep, preview, retry, leave }: FocusOptionsProps) {
  const kind = focus.unit.kind
  const choices = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = choices.current
    const active = row?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    if (!row || !active) return
    const bounds = row.getBoundingClientRect()
    const button = active.getBoundingClientRect()
    if (button.left < bounds.left) row.scrollLeft += button.left - bounds.left
    else if (button.right > bounds.right) row.scrollLeft += button.right - bounds.right
  }, [focus.sel, focus.status])
  if (focus.status === 'loading') {
    return (
      <div className="hm-card" role="status">
        <span className="hm-spinner" />
        {LOADING[kind]}
      </div>
    )
  }
  if (focus.status === 'failed' && focus.failure) {
    const { cli } = focus.failure
    const missing = focus.failure.problem === 'cliMissing'
    return (
      <div className="hm-card" role="alert">
        <ProblemText {...focus.failure} />
        <div className="hm-card-actions">
          {missing && <button type="button" onClick={() => openInstallPage(cli)} className="hm-chip primary">Get {CLI_NAMES[cli]}</button>}
          <button type="button" onClick={retry} className={missing ? 'hm-chip' : 'hm-chip primary'}>Try again</button>
          <button type="button" onClick={leave} className="hm-chip">Leave</button>
        </div>
      </div>
    )
  }

  const order = optionOrder(focus)
  const options = order.map(selection => (
    <button type="button" key={selection} data-option={selection} onClick={() => keep(selection)}
      className={isOriginal(focus, selection) ? 'hm-option orig' : 'hm-option'}
      aria-pressed={focus.sel === selection} onPointerMove={() => preview(selection)}>
      {kind === 'word'
        ? isOriginal(focus, selection) ? focus.source.slice(focus.unit.range.start, focus.unit.range.end) : focus.alts[selection]
        : kind === 'sentence' ? TONE_LABELS[selection] : lengthLabel(focus, selection)}
    </button>
  ))
  return (
    <>
      <div className="hm-strip">
        <div className="hm-choices" ref={choices} onPointerLeave={() => preview(null)}>{options}</div>
      </div>
      {kind === 'paragraph' && (!focus.shorter.length || !focus.longer.length) && (
        <p className="hm-strip-note" role="status">
          Couldn’t get {focus.shorter.length ? 'longer' : 'shorter'} versions. Leave and open it again to retry.
        </p>
      )}
    </>
  )
}
