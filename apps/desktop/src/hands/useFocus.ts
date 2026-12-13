import { useCallback, useRef, useState, type RefObject } from 'react'
import { requestTones, requestVariants, requestWords, RewriteError } from '../lib/api.ts'
import { paragraphsOf, targetWords, type Draft } from '../lib/doc.ts'
import { DEFAULT_SETTINGS } from '../lib/engines.ts'
import { occurrenceIn, segment } from '../lib/segment.ts'
import { isOriginal, previewFor, type Focus, type Unit } from './focusModel.ts'

export function useFocus(
  draftRef: RefObject<Draft>,
  onKeep: (paragraphId: string, before: string, after: string) => boolean,
  play: (cue: 'open' | 'keep') => void,
) {
  const [focus, setFocusState] = useState<Focus | null>(null)
  const focusRef = useRef<Focus | null>(null)
  const requestRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const setFocus = useCallback((f: Focus | null) => {
    focusRef.current = f
    setFocusState(f)
  }, [])

  const abortRequest = useCallback(() => abortRef.current?.abort(), [])

  const leave = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setFocus(null)
  }, [setFocus])

  // ---- requests -------------------------------------------------------------
  const openFocus = useCallback(
    (unit: Unit) => {
      const d = draftRef.current
      const p = paragraphsOf(d.text).find((x) => x.id === unit.pid)
      if (!p) return
      abortRef.current?.abort()
      const ac = new AbortController()
      abortRef.current = ac
      const requestId = ++requestRef.current
      const base: Focus = {
        unit,
        source: p.text,
        status: 'loading',
        requestId,
        readyAt: null,
        alts: [],
        tones: [],
        shorter: [],
        longer: [],
        sel: unit.kind === 'word' ? -1 : 0,
      }
      if (!focusRef.current) play('open')
      setFocus(base)
      const script = d.text
      const settle = (patch: Partial<Focus>) => {
        const f = focusRef.current
        if (ac.signal.aborted || !f || f.requestId !== requestId) return
        setFocus({ ...f, status: 'ready', readyAt: performance.now(), ...patch })
      }
      const fail = (e: unknown) => {
        if (ac.signal.aborted) return
        console.warn('[hands]', e)
        const failure = e instanceof RewriteError ? { problem: e.problem, cli: e.cli } : { problem: 'failed' as const, cli: DEFAULT_SETTINGS.cli }
        settle({ status: 'failed', readyAt: null, failure })
      }
      const segs = segment(p.text)
      if (unit.kind === 'word') {
        const w = segs.words.find((x) => x.start === unit.range.start)
        const s = w && segs.sentences[w.sentence]
        if (!s) return fail(new Error('That word isn’t in a sentence.'))
        const sentence = p.text.slice(s.start, s.end)
        const word = p.text.slice(unit.range.start, unit.range.end)
        requestWords({ script, sentence, word, occurrence: occurrenceIn(sentence, word, unit.range.start - s.start) }, ac.signal)
          .then((alts) => settle({ alts }))
          .catch(fail)
      } else if (unit.kind === 'sentence') {
        requestTones({ script, sentence: p.text.slice(unit.range.start, unit.range.end) }, ac.signal)
          .then((tones) => settle({ tones }))
          .catch(fail)
      } else {
        const once = (direction: 'shorter' | 'longer') =>
          requestVariants(
            { script, paragraph: p.text, direction, targets: targetWords(p.text, direction).map((words) => ({ words })) },
            ac.signal,
          )
        // Models sometimes return too few usable versions, so a side that fails that way gets one
        // more try before the focus shows only the other side.
        const ask = (direction: 'shorter' | 'longer') =>
          once(direction).catch((e: unknown) => {
            if (ac.signal.aborted || !(e instanceof RewriteError) || e.problem !== 'failed') throw e
            console.warn('[hands] retrying', direction, e)
            return once(direction)
          })
        void Promise.allSettled([ask('shorter'), ask('longer')]).then(([s, l]) => {
          const shorter = s.status === 'fulfilled' ? s.value : []
          const longer = l.status === 'fulfilled' ? l.value : []
          // The reason is also in the terminal Pinchword was started from, as a [rewrite] line.
          if (s.status === 'rejected') console.warn('[hands] no shorter versions:', s.reason)
          if (l.status === 'rejected') console.warn('[hands] no longer versions:', l.reason)
          if (!shorter.length && !longer.length) return fail(s.status === 'rejected' ? s.reason : l.status === 'rejected' ? l.reason : 'no versions')
          settle({ shorter, longer })
        })
      }
    },
    [draftRef, setFocus, play],
  )

  /** Keeps an option, or leaves when it's the original. */
  const keepOption = useCallback((sel: number) => {
    const f = focusRef.current
    if (!f || f.status !== 'ready') return
    if (!isOriginal(f, sel) && onKeep(f.unit.pid, f.source, previewFor(f, sel))) play('keep')
    leave()
  }, [leave, onKeep, play])

  /** Shows an option in the text, or the original when nothing is pointed at. */
  const previewOption = useCallback((sel: number | null) => {
    const f = focusRef.current
    if (!f || f.status !== 'ready') return
    const next = sel ?? (f.unit.kind === 'word' ? -1 : 0)
    if (f.sel !== next) setFocus({ ...f, sel: next })
  }, [setFocus])

  return { focus, focusRef, openFocus, previewOption, keepOption, leave, abortRequest }
}
