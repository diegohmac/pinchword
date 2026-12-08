import { useCallback, useRef, useState, type RefObject } from 'react'
import { requestTones, requestVariants, requestWords } from '../lib/api.ts'
import { joinScript, targetWords, type Draft } from '../lib/doc.ts'
import { occurrenceIn, segment } from '../lib/segment.ts'
import { lengthAtClose } from './focus.ts'
import type { KnobHandle } from './Knob.tsx'
import { knobAngle, nudgeKnob, optionAngles, pickKnob, startKnob, type KnobTurn } from './knob.ts'
import type { ViewportPoint } from './pointer.ts'
import { isOriginal, optionOrder, previewFor, type Focus, type Unit } from './focusModel.ts'

export function useFocus(
  draftRef: RefObject<Draft>,
  onKeep: (paragraphId: string, before: string, after: string) => void,
) {
  const [focus, setFocusState] = useState<Focus | null>(null)
  const focusRef = useRef<Focus | null>(null)
  const requestRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const historyRef = useRef<{ t: number; value: number }[]>([])
  const knobRef = useRef<KnobHandle>(null)
  const turnRef = useRef<{ order: readonly number[]; angles: number[]; turn: KnobTurn } | null>(null)
  const [grabbed, setGrabbed] = useState(false)

  const setFocus = useCallback((f: Focus | null) => {
    focusRef.current = f
    setFocusState(f)
  }, [])

  const select = useCallback(
    (sel: number, t: number) => {
      const f = focusRef.current
      if (!f || f.sel === sel) return
      historyRef.current.push({ t, value: sel })
      if (historyRef.current.length > 60) historyRef.current.shift()
      setFocus({ ...f, sel })
    },
    [setFocus],
  )

  const abortRequest = useCallback(() => abortRef.current?.abort(), [])
  const releaseKnob = useCallback(() => {
    turnRef.current = null
    setGrabbed(false)
  }, [])

  const leave = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    releaseKnob()
    setFocus(null)
  }, [releaseKnob, setFocus])

  // ---- requests -------------------------------------------------------------
  const openFocus = useCallback(
    (unit: Unit) => {
      const d = draftRef.current
      const p = d.paragraphs.find((x) => x.id === unit.pid)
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
      historyRef.current = []
      releaseKnob()
      setFocus(base)
      const script = joinScript(d.paragraphs)
      const settle = (patch: Partial<Focus> | null) => {
        const f = focusRef.current
        if (ac.signal.aborted || !f || f.requestId !== requestId) return
        const readyAt = performance.now()
        historyRef.current = [{ t: readyAt, value: f.sel }]
        setFocus(patch ? { ...f, ...patch, status: 'ready', readyAt } : { ...f, status: 'failed' })
      }
      const fail = (e: unknown) => {
        if (ac.signal.aborted) return
        console.warn('[hands]', e)
        settle(null)
      }
      const segs = segment(p.text)
      if (unit.kind === 'word') {
        const w = segs.words.find((x) => x.start === unit.range.start)
        const s = w && segs.sentences[w.sentence]
        if (!s) return settle(null)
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
        // Models sometimes return too few usable versions; one side failing gets one more try
        // before the focus shows only the other side.
        const ask = (direction: 'shorter' | 'longer') =>
          once(direction).catch((e: unknown) => {
            if (ac.signal.aborted) throw e
            console.warn('[hands] retrying', direction, e)
            return once(direction)
          })
        void Promise.allSettled([ask('shorter'), ask('longer')]).then(([s, l]) => {
          const shorter = s.status === 'fulfilled' ? s.value : []
          const longer = l.status === 'fulfilled' ? l.value : []
          // The reason also shows in the dev server's terminal, as a [rewrite] line.
          if (s.status === 'rejected') console.warn('[hands] no shorter versions:', s.reason)
          if (l.status === 'rejected') console.warn('[hands] no longer versions:', l.reason)
          if (!shorter.length && !longer.length) return fail(s.status === 'rejected' ? s.reason : 'no versions')
          settle({ shorter, longer })
        })
      }
    },
    [draftRef, releaseKnob, setFocus],
  )

  const keep = useCallback(
    (sel: number) => {
      const f = focusRef.current
      if (!f || f.status !== 'ready' || isOriginal(f, sel)) return
      const after = previewFor(f, sel)
      onKeep(f.unit.pid, f.source, after)
      leave()
    },
    [leave, onKeep],
  )

  const keepOption = (sel?: number) => {
    const f = focusRef.current
    if (!f || f.status !== 'ready') return
    const option = sel ?? f.sel
    if (isOriginal(f, option)) leave()
    else keep(option)
  }

  const keepLength = (closedAt: number) => {
    const f = focusRef.current
    if (f?.unit.kind !== 'paragraph' || f.status !== 'ready' || f.readyAt === null) return
    const selection = lengthAtClose(closedAt, f.readyAt, historyRef.current, f.sel)
    if (selection !== null) keepOption(selection)
  }

  function previewOption(sel: number | null, t: number) {
    const f = focusRef.current
    if (!f || f.status !== 'ready') return
    select(sel ?? (f.unit.kind === 'word' ? -1 : 0), t)
  }

  function grabKnob(): boolean {
    const f = focusRef.current
    if (!f || f.status !== 'ready' || !knobRef.current) return false
    const order = optionOrder(f)
    const angles = optionAngles(order.length, order.findIndex(sel => isOriginal(f, sel)))
    turnRef.current = { order, angles, turn: startKnob(order.indexOf(f.sel)) }
    setGrabbed(true)
    return true
  }

  function moveKnob(point: ViewportPoint): boolean {
    const f = focusRef.current
    const grab = turnRef.current
    const knob = knobRef.current
    if (!f || !grab || !knob) return false

    const next = nudgeKnob(grab.turn, point.x, window.innerWidth, grab.order.length)
    if (next.position !== grab.turn.position) knob.paint(knobAngle(next.position, grab.angles))
    if (next.atEnd && next.atEnd !== grab.turn.atEnd) knob.shake(next.atEnd)
    grab.turn = next
    const index = pickKnob(next.position, grab.order.indexOf(f.sel))
    select(grab.order[index]!, point.t)
    return true
  }

  return {
    focus, focusRef, openFocus, previewOption, keepOption, leave, abortRequest, keepLength,
    knobRef, grabbed, grabKnob, moveKnob, releaseKnob,
  }
}
