// Full screen hands mode: the script laid over the camera, edited word by word, sentence by
// sentence or paragraph by paragraph with hand shapes. Nothing changes until a closed hand keeps it.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Tone } from '../../server/rewrite.ts'
import type { HandFrame } from '../camera/gestures.ts'
import { startTracker } from '../camera/handTracker.ts'
import { requestTones, requestVariants, requestWords } from '../lib/api.ts'
import { joinScript, targetWords, type Draft } from '../lib/doc.ts'
import { formatClock, paragraphSeconds, scriptSeconds } from '../lib/duration.ts'
import type { Variant } from '../lib/edit.ts'
import { occurrenceIn, replaceRange, segment, type Range, type Segments } from '../lib/segment.ts'
import { dialPick, dialPos, heldAt, lengthSel, ringAngle, ringRadii, steadyHighlight, toneFromTilt, wrapAngle } from './focus.ts'
import { HandsRecognizer, type HandsEvent } from './recognizer.ts'

type Kind = 'word' | 'sentence' | 'paragraph'
type Unit = { kind: Kind; pid: string; range: Range }
type Focus = {
  unit: Unit
  source: string // the paragraph's text when it was focused
  status: 'loading' | 'ready' | 'failed'
  requestId: number
  readyAt: number | null
  alts: string[]
  tones: Tone[]
  shorter: Variant[]
  longer: Variant[]
  // word: -1 for the original, otherwise the pick; sentence: -2..2; paragraph: -3..3, negative is shorter
  sel: number
}
type CamStatus = 'explain' | 'starting' | 'on' | 'blocked' | 'error'

type Props = {
  draft: Draft
  explained: boolean
  onExplained: () => void
  /** Writes a kept change, with undo. Ignored if the paragraph no longer reads `before`. */
  onKeep: (paragraphId: string, before: string, after: string) => void
  onUndo: () => void
  onExit: () => void
  onOpenSettings: () => void
  /** While Settings is open, Escape belongs to it. */
  settingsOpen: boolean
}

const BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
]
const FOCUS_LOOKBACK_MS = 200 // the fingertip drifts as the hand opens, so an open hand focuses what was highlighted just before
const STEADY_MS = 300 // a kind of highlight shown for less than this was passed through on the way to an open hand
const DIAL_STEP = (15 * Math.PI) / 180 // turning the L this far moves the word ring one item
const TILT_STEP = (20 * Math.PI) / 180 // tilting the L this far moves the tone one step
const TURN_GAP_MS = 300 // an L gone this long starts a new turn from where the last one stopped
const RING = { rx: 190, ry: 120, pad: 12 }
const TONE_LABELS: Record<number, string> = { [-2]: 'Colder', [-1]: 'Cold', 0: 'Original', 1: 'Warm', 2: 'Warmer' }
const LOADING: Record<Kind, string> = {
  word: 'Finding other words. This takes about 10 seconds.',
  sentence: 'Writing warmer and colder versions. This takes about 10 seconds.',
  paragraph: 'Writing shorter and longer versions. This takes about 10 seconds.',
}
const UNIT_PLURAL: Record<Kind, string> = { word: 'words', sentence: 'sentences', paragraph: 'paragraphs' }

const isOriginal = (f: Focus, sel: number) => (f.unit.kind === 'word' ? sel < 0 : sel === 0)

/** The replacement for the focused unit at a selection, or null for the original. */
function replacementFor(f: Focus, sel: number): string | null {
  if (f.status !== 'ready' || isOriginal(f, sel)) return null
  if (f.unit.kind === 'word') return f.alts[sel] ?? null
  if (f.unit.kind === 'sentence') return f.tones.find((t) => t.step === sel)?.text ?? null
  const list = sel < 0 ? f.shorter : f.longer
  return list.find((v) => v.stop === Math.abs(sel))?.text ?? null
}

/** The focused paragraph's text with the selection in place. */
function previewFor(f: Focus, sel: number): string {
  const r = replacementFor(f, sel)
  if (r === null) return f.source
  return f.unit.kind === 'paragraph' ? r : replaceRange(f.source, f.unit.range, r)
}

/** Which end of the length scale the paragraph sits at, if it is on its last version either way. */
function lengthLimit(f: Focus | null): 'shortest' | 'longest' | null {
  if (!f || f.unit.kind !== 'paragraph' || f.status !== 'ready') return null
  if (f.sel < 0 && -f.sel === f.shorter.length) return 'shortest'
  if (f.sel > 0 && f.sel === f.longer.length) return 'longest'
  return null
}

const sameUnit = (a: Unit | null, b: Unit | null) =>
  a === b || (!!a && !!b && a.kind === b.kind && a.pid === b.pid && a.range.start === b.range.start && a.range.end === b.range.end)

/** Text that briefly scrambles into symbols and settles left to right whenever it changes. */
function Scramble({ text }: { text: string }) {
  const [shown, setShown] = useState({ settled: text, rest: '' })
  const prev = useRef(text)
  useEffect(() => {
    if (prev.current === text) return
    prev.current = text
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown({ settled: text, rest: '' })
      return
    }
    const glyphs = '#%&*+=?@^_{}[]<>/\\|~'
    const start = performance.now()
    let raf = 0
    const tick = () => {
      const p = Math.min(1, (performance.now() - start) / 450)
      const cut = Math.floor(p * text.length)
      const rest = Array.from(text.slice(cut), (c) => (/\s/.test(c) ? c : glyphs[Math.floor(Math.random() * glyphs.length)])).join('')
      setShown({ settled: text.slice(0, cut), rest })
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [text])
  return (
    <>
      {shown.settled}
      {shown.rest && <span className="hm-scramble">{shown.rest}</span>}
    </>
  )
}

export function HandsMode({ draft, explained, onExplained, onKeep, onUndo, onExit, onOpenSettings, settingsOpen }: Props) {
  const settingsOpenRef = useRef(settingsOpen)
  settingsOpenRef.current = settingsOpen
  const [cam, setCam] = useState<CamStatus>(explained ? 'starting' : 'explain')
  const [noHands, setNoHands] = useState(false)
  const [browseKind, setBrowseKind] = useState<Kind>('word')
  const [hl, setHl] = useState<Unit | null>(null)
  const [focus, setFocusState] = useState<Focus | null>(null)
  const [fanCenter, setFanCenter] = useState<{ x: number; y: number } | null>(null)
  const [toneTop, setToneTop] = useState<number | null>(null)
  // The word ring's turn in items, or the tone knob's smooth position, while an L moves them.
  const [turn, setTurn] = useState<number | null>(null)
  // Whether two hands are measuring a length right now, to light the legend.
  const [spanSeen, setSpanSeen] = useState(false)
  const [bounds, setBounds] = useState({ top: 0, bottom: 0 })
  const [, setMeasured] = useState(0)
  const altSizesRef = useRef(new Map<string, { w: number; h: number }>())

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const textRef = useRef<HTMLDivElement | null>(null)
  const markRef = useRef<HTMLSpanElement | null>(null)
  const readoutRef = useRef<HTMLDivElement | null>(null)
  const recognizer = useRef(new HandsRecognizer())
  const focusRef = useRef<Focus | null>(null)
  const hlRef = useRef<Unit | null>(null)
  const hlHistoryRef = useRef<{ t: number; unit: Unit }[]>([])
  const draftRef = useRef(draft)
  draftRef.current = draft
  const requestRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const historyRef = useRef<{ t: number; value: number }[]>([])
  const turnRef = useRef<{ anchorAngle: number; anchorPos: number; lastT: number } | null>(null)
  const sawHandsRef = useRef(false)

  const segments = useMemo(() => {
    const m = new Map<string, Segments>()
    for (const p of draft.paragraphs) m.set(p.id, segment(p.text))
    return m
  }, [draft.paragraphs])

  const setFocus = useCallback((f: Focus | null) => {
    focusRef.current = f
    setFocusState(f)
  }, [])

  const select = useCallback(
    (sel: number) => {
      const f = focusRef.current
      if (!f || f.sel === sel) return
      historyRef.current.push({ t: performance.now(), value: sel })
      if (historyRef.current.length > 60) historyRef.current.shift()
      setFocus({ ...f, sel })
    },
    [setFocus],
  )

  const leave = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    turnRef.current = null
    setTurn(null)
    setFocus(null)
  }, [setFocus])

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
      turnRef.current = null
      setTurn(null)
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
    [setFocus],
  )

  const keep = useCallback(
    (sel: number) => {
      const f = focusRef.current
      if (!f || f.status !== 'ready' || isOriginal(f, sel)) return
      const after = previewFor(f, sel)
      onKeep(f.unit.pid, f.source, after)
      leave()
      hlRef.current = null
      hlHistoryRef.current = []
      setHl(null)
    },
    [leave, onKeep],
  )

  // ---- browsing -------------------------------------------------------------
  /** The unit of `kind` nearest to a camera point, mapped onto the text column. */
  const unitAt = (kind: Kind, x: number, y: number): Unit | null => {
    const box = textRef.current?.getBoundingClientRect()
    if (!box) return null
    const clamp = (n: number) => Math.min(1, Math.max(0, n))
    // The writer's hand usually sits right of center, so that part of the camera maps onto the text.
    const px = box.left + clamp((x - 0.35) / 0.55) * box.width
    const py = box.top + clamp((y - 0.15) / 0.65) * box.height
    let best: HTMLElement | null = null
    let bestScore = Infinity
    for (const el of textRef.current!.querySelectorAll<HTMLElement>('[data-ws]')) {
      const r = el.getBoundingClientRect()
      const dx = Math.max(0, Math.abs(px - (r.left + r.width / 2)) - r.width / 2)
      const dy = Math.max(0, Math.abs(py - (r.top + r.height / 2)) - r.height / 2)
      const score = dx + 4 * dy
      if (score < bestScore) {
        bestScore = score
        best = el
      }
    }
    if (!best) return null
    const pid = best.dataset.pid!
    const start = Number(best.dataset.ws)
    const end = Number(best.dataset.we)
    if (kind === 'word') return { kind, pid, range: { start, end } }
    const p = draftRef.current.paragraphs.find((q) => q.id === pid)
    if (!p) return null
    if (kind === 'paragraph') return { kind, pid, range: { start: 0, end: p.text.length } }
    const s = segments.get(pid)?.sentences[Number(best.dataset.si)]
    return s ? { kind, pid, range: s } : null
  }

  // ---- gestures -------------------------------------------------------------
  /** What was highlighted at time `t`, or the current highlight if it is older than that. */
  const highlightedAt = (t: number): Unit | null => {
    if (!hlRef.current) return null
    return steadyHighlight(hlHistoryRef.current.map((h) => ({ ...h, kind: h.unit.kind })), t, STEADY_MS)
  }

  const handle = (ev: HandsEvent) => {
    const f = focusRef.current
    switch (ev.type) {
      case 'browse': {
        // Browse shapes never leave a focus: the hand passes through them while turning an L.
        if (f) return
        setBrowseKind(ev.unit)
        const u = unitAt(ev.unit, ev.x, ev.y)
        if (u && !sameUnit(u, hlRef.current)) {
          hlRef.current = u
          setHl(u)
          const history = hlHistoryRef.current
          history.push({ t: performance.now(), unit: u })
          if (history.length > 30) history.shift()
        }
        return
      }
      case 'pinch':
        return
      case 'open': {
        if (f?.status === 'failed') return openFocus(f.unit)
        if (f) return
        const opened = highlightedAt(ev.openedAt - FOCUS_LOOKBACK_MS)
        if (opened) openFocus(opened)
        return
      }
      case 'pointL': {
        if (!f || f.status !== 'ready') return
        if (f.unit.kind === 'word') {
          // The ring holds the original (item 0) and the alternatives (items 1..n); sel is item - 1.
          const n = f.alts.length + 1
          const now = performance.now()
          const t = turnRef.current
          if (!t || now - t.lastT > TURN_GAP_MS) turnRef.current = { anchorAngle: ev.angle, anchorPos: f.sel + 1, lastT: now }
          const anchor = turnRef.current!
          anchor.lastT = now
          const pos = dialPos(anchor.anchorPos, anchor.anchorAngle, ev.angle, DIAL_STEP)
          setTurn(pos)
          select(dialPick(pos, n, f.sel + 1) - 1)
        } else if (f.unit.kind === 'sentence') {
          // The tilt counts from where the L started, on the tone that was showing.
          const now = performance.now()
          const t = turnRef.current
          if (!t || now - t.lastT > TURN_GAP_MS) turnRef.current = { anchorAngle: ev.angle, anchorPos: f.sel, lastT: now }
          const anchor = turnRef.current!
          anchor.lastT = now
          const { pos, sel } = toneFromTilt(ev.angle, anchor.anchorAngle, anchor.anchorPos, f.sel, TILT_STEP)
          setTurn(pos)
          select(sel)
        }
        return
      }
      case 'spanStart':
        setSpanSeen(true)
        return
      case 'spanMove':
        // The distance itself picks the version (see LENGTH_STOPS).
        if (f?.unit.kind === 'paragraph' && f.status === 'ready') {
          select(lengthSel(ev.hands, f.sel, { shorter: f.shorter.length > 0, longer: f.longer.length > 0 }))
        }
        return
      case 'spanEnd':
        setSpanSeen(false)
        return
      case 'fist': {
        if (!f) return
        if (f.status === 'failed') return openFocus(f.unit)
        if (f.status !== 'ready') return
        const sel = heldAt(ev.closedAt, f.readyAt, historyRef.current, f.sel)
        if (sel !== null) keep(sel)
        return
      }
      case 'thumbsDown':
        // Thumbs down leaves a focus without keeping; with nothing focused it undoes. While the
        // choices load, hands are ignored and only Esc leaves.
        if (!f) onUndo()
        else if (f.status !== 'loading') leave()
        return
    }
  }
  const handleRef = useRef(handle)
  handleRef.current = handle

  // Lets the end to end tests drive gestures without a real hand. Dev server only.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as { __handsEvent?: (ev: HandsEvent) => void }
    w.__handsEvent = (ev) => handleRef.current(ev)
    return () => {
      delete w.__handsEvent
    }
  }, [])

  // ---- camera ---------------------------------------------------------------
  const onFrame = useCallback((frame: HandFrame) => {
    // Once the L is gone, the ring or knob settles on what was picked.
    if (turnRef.current && performance.now() - turnRef.current.lastT > TURN_GAP_MS) {
      turnRef.current = null
      setTurn(null)
    }
    if (frame.hands.length && !sawHandsRef.current) {
      sawHandsRef.current = true
      setNoHands(false)
    }
    // Dev server only: lets a test or a debugging session record what the tracker saw.
    if (import.meta.env.DEV) (window as unknown as { __handsLog?: HandFrame[] }).__handsLog?.push(frame)
    for (const ev of recognizer.current.update(frame)) handleRef.current(ev)
    drawOverlay(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const wantCamera = cam !== 'explain'
  useEffect(() => {
    const video = videoRef.current
    if (!wantCamera || !video) return
    const ac = new AbortController()
    sawHandsRef.current = false
    void startTracker(
      video,
      {
        onFrame,
        onStatus: (status) => {
          if (ac.signal.aborted) return
          if (status === 'on') setTimeout(() => !ac.signal.aborted && !sawHandsRef.current && setNoHands(true), 5000)
          setCam(status)
        },
      },
      ac.signal,
    )
    return () => {
      ac.abort()
      recognizer.current.reset()
    }
  }, [wantCamera, onFrame])

  useEffect(() => () => abortRef.current?.abort(), [])

  /** Fingertip dots, and for length a line between the two index tips with the time readout. */
  function drawOverlay(frame: HandFrame) {
    const canvas = canvasRef.current
    const video = videoRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !video || !ctx) return
    const W = canvas.clientWidth
    const H = canvas.clientHeight
    const dpr = devicePixelRatio
    if (canvas.width !== W * dpr) canvas.width = W * dpr
    if (canvas.height !== H * dpr) canvas.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    // The video covers the screen, so map through the same crop.
    const vw = video.videoWidth || 640
    const vh = video.videoHeight || 480
    const scale = Math.max(W / vw, H / vh)
    const toScreen = (p: { x: number; y: number }) => ({ x: (W - vw * scale) / 2 + p.x * vw * scale, y: (H - vh * scale) / 2 + p.y * vh * scale })
    const tips = frame.hands.flatMap((h) => (h.landmarks[8] ? [toScreen(h.landmarks[8])] : []))
    const marker = getComputedStyle(canvas).getPropertyValue('--hm-marker').trim() || '#f6e27a'
    const f = focusRef.current
    const readout = readoutRef.current
    if (f?.unit.kind === 'paragraph' && tips.length === 2) {
      const [a, b] = tips as [{ x: number; y: number }, { x: number; y: number }]
      // On the last version either way, the line turns the marker color with end caps at both tips.
      const atLimit = lengthLimit(f) !== null
      ctx.strokeStyle = atLimit ? marker : 'rgba(243,239,230,.8)'
      ctx.lineWidth = atLimit ? 3 : 2
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      if (atLimit) {
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
        const nx = (-(b.y - a.y) / len) * 12
        const ny = ((b.x - a.x) / len) * 12
        for (const p of [a, b]) {
          ctx.moveTo(p.x - nx, p.y - ny)
          ctx.lineTo(p.x + nx, p.y + ny)
        }
      }
      ctx.stroke()
      if (readout) {
        readout.style.display = f.status === 'ready' ? 'block' : 'none'
        readout.style.left = `${(a.x + b.x) / 2}px`
        readout.style.top = `${(a.y + b.y) / 2}px`
      }
    } else if (readout) {
      readout.style.display = 'none'
    }
    // The whole hand, as the tracker sees it, so the writer can tell what shape it reads.
    ctx.strokeStyle = 'rgba(243,239,230,.55)'
    ctx.lineWidth = 2
    for (const hand of frame.hands) {
      const pts = hand.landmarks.map(toScreen)
      ctx.beginPath()
      for (const [a, b] of BONES) {
        const pa = pts[a]
        const pb = pts[b]
        if (!pa || !pb) continue
        ctx.moveTo(pa.x, pa.y)
        ctx.lineTo(pb.x, pb.y)
      }
      ctx.stroke()
      ctx.fillStyle = 'rgba(243,239,230,.85)'
      for (const i of [4, 12, 16, 20]) {
        const p = pts[i]
        if (!p) continue
        ctx.beginPath()
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.fillStyle = marker
    for (const t of tips) {
      ctx.beginPath()
      ctx.arc(t.x, t.y, 7, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // ---- keyboard ---------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || settingsOpenRef.current) return
      e.preventDefault()
      e.stopPropagation()
      if (focusRef.current) leave()
      else onExit()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [leave, onExit])

  // Dev server only: R starts recording what the tracker sees, and R again saves it as a JSON file
  // of hand landmarks (no video), so gestures can be replayed and tuned on real hands.
  const [recording, setRecording] = useState(false)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as { __handsLog?: HandFrame[] }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'r' || e.metaKey || e.ctrlKey || settingsOpenRef.current) return
      if (!w.__handsLog) {
        w.__handsLog = []
        setRecording(true)
        return
      }
      const blob = new Blob([JSON.stringify(w.__handsLog)], { type: 'application/json' })
      delete w.__handsLog
      setRecording(false)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `hands-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      delete w.__handsLog
    }
  }, [])

  // ---- layout of the word fan and tone slider -------------------------------
  useLayoutEffect(() => {
    const place = () => {
      const r = markRef.current?.getBoundingClientRect()
      const f = focusRef.current
      if (!r || !f) {
        setFanCenter(null)
        setToneTop(null)
        return
      }
      if (f.unit.kind === 'word') setFanCenter({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
      // The ring stays between the top bar and the legend.
      const top = document.querySelector('.hm-top')?.getBoundingClientRect().bottom ?? 0
      const bottom = document.querySelector('.hm-legend')?.getBoundingClientRect().top ?? window.innerHeight
      setBounds({ top, bottom })
      // The slider is 34vh tall and centered on the sentence; keep it clear of the top bar.
      if (f.unit.kind === 'sentence') setToneTop(Math.max(r.top + r.height / 2, window.innerHeight * 0.3))
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [focus?.unit, focus?.status])

  // ---- render ---------------------------------------------------------------
  const paragraphs = draft.paragraphs
  const previewText = focus ? previewFor(focus, focus.sel) : null
  const texts = paragraphs.map((p) => (focus && p.id === focus.unit.pid ? previewText! : p.text))
  const total = scriptSeconds(texts, draft.wpm)
  const focusPara = focus ? paragraphs.find((p) => p.id === focus.unit.pid) : undefined

  const label = (() => {
    if (!focus) return <b>Browsing {UNIT_PLURAL[browseKind]}</b>
    const original = focus.source.slice(focus.unit.range.start, focus.unit.range.end)
    if (focus.unit.kind === 'word')
      return (
        <>
          <b>Word</b> <span>{original}</span>
        </>
      )
    if (focus.unit.kind === 'sentence')
      return (
        <>
          <b>Sentence tone</b> <span>{TONE_LABELS[focus.sel]}</span>
        </>
      )
    const s = focus.sel
    return (
      <>
        <b>Paragraph length</b> <span>{s < 0 ? `Shorter, ${-s} of 3` : s > 0 ? `Longer, ${s} of 3` : 'Original'}</span>
      </>
    )
  })()

  const legend = (() => {
    if (!focus)
      return (
        <>
          <span className={browseKind === 'word' ? 'now' : ''}>
            <i>☝</i>Words
          </span>
          <span className={browseKind === 'sentence' ? 'now' : ''}>
            <i>✌</i>Sentences
          </span>
          <span className={browseKind === 'paragraph' ? 'now' : ''}>
            <i>3</i>Paragraphs
          </span>
          <span>
            <i>✋</i>Open your hand to focus
          </span>
          <span>
            <i>👎</i>Undo
          </span>
        </>
      )
    if (focus.status === 'loading')
      return (
        <span>
          <i>Esc</i>Esc to leave
        </span>
      )
    if (focus.status === 'failed')
      return (
        <span>
          <i>👎</i>Leave
        </span>
      )
    const how =
      focus.unit.kind === 'word' ? (
        <>
          <i>L</i>Turn to pick
        </>
      ) : focus.unit.kind === 'sentence' ? (
        <>
          <i>L</i>Tilt left for cold, right for warm
        </>
      ) : (
        <>
          <i>L</i>
          <i>L</i>Closer for shorter, apart for longer
        </>
      )
    return (
      <>
        {/* Lit only while the camera sees the gesture: an L turning or tilting, or two hands for length. */}
        <span className={(focus.unit.kind === 'paragraph' ? spanSeen : turn !== null) ? 'now' : ''}>{how}</span>
        <span>
          <i>✊</i>Keep
        </span>
        <span>
          <i>👎</i>Leave without keeping
        </span>
      </>
    )
  })()

  const renderBrowse = () =>
    paragraphs.map((p) => {
      const segs = segments.get(p.id) ?? { sentences: [], words: [] }
      const paraHl = hl?.kind === 'paragraph' && hl.pid === p.id
      const pieces = segs.sentences.map((s, si) => {
        const words = segs.words.filter((w) => w.sentence === si && w.start >= s.start && w.end <= s.end)
        const out: ReactNode[] = []
        let at = s.start
        for (const w of words) {
          if (w.start > at) out.push(p.text.slice(at, w.start))
          const on = hl?.kind === 'word' && hl.pid === p.id && hl.range.start === w.start
          out.push(
            <span key={w.start} data-pid={p.id} data-ws={w.start} data-we={w.end} data-si={si} className={on ? 'hm-mark' : undefined}>
              {p.text.slice(w.start, w.end)}
            </span>,
          )
          at = w.end
        }
        if (at < s.end) out.push(p.text.slice(at, s.end))
        const sentOn = hl?.kind === 'sentence' && hl.pid === p.id && hl.range.start === s.start
        return (
          <span key={s.start}>
            {si > 0 && ' '}
            <span className={sentOn ? 'hm-mark' : undefined}>{out}</span>
          </span>
        )
      })
      return (
        <p key={p.id}>
          <span className={paraHl ? 'hm-mark' : undefined}>{pieces}</span>
        </p>
      )
    })

  const renderFocus = (f: Focus) => {
    const text = previewText!
    const r = replacementFor(f, f.sel)
    const start = f.unit.range.start
    const end = r === null ? f.unit.range.end : start + (f.unit.kind === 'paragraph' ? text.length : r.length)
    const middle = text.slice(start, end)
    if (f.unit.kind === 'paragraph')
      return (
        <p className="hm-big">
          <span ref={markRef}>
            <Scramble text={text} />
          </span>
        </p>
      )
    if (f.unit.kind === 'word')
      return (
        <p className={f.status === 'ready' ? '' : 'hm-dim'}>
          <span className="hm-dim">{text.slice(0, start)}</span>
          <span ref={markRef} className="hm-mark">
            <Scramble text={middle} />
          </span>
          <span className="hm-dim">{text.slice(end)}</span>
        </p>
      )
    // Sentence: the sentences around it stay faint for context.
    const segs = segment(f.source)
    const idx = segs.sentences.findIndex((s) => s.start === f.unit.range.start)
    const before = segs.sentences[idx - 1]
    const after = segs.sentences[idx + 1]
    return (
      <>
        {before && <p className="hm-dim">{f.source.slice(before.start, before.end)}</p>}
        <p className="hm-big">
          <span ref={markRef}>
            <Scramble text={middle} />
          </span>
        </p>
        {after && <p className="hm-dim">{f.source.slice(after.start, after.end)}</p>}
      </>
    )
  }

  const ringItems = focus?.unit.kind === 'word' && focus.status === 'ready' && fanCenter
    ? [focus.source.slice(focus.unit.range.start, focus.unit.range.end), ...focus.alts]
    : []
  // The ring centers on the word, unless that would push it off screen; then the whole ring moves
  // inside and a line links its center back to the word. Label sizes come from the last render.
  const ringCenter = (() => {
    if (!fanCenter || ringItems.length === 0) return null
    const sizes = ringItems.map((t) => altSizesRef.current.get(t) ?? { w: 0, h: 0 })
    const w = Math.max(...sizes.map((z) => z.w)) / 2 + RING.pad
    const h = Math.max(...sizes.map((z) => z.h)) / 2 + RING.pad
    // Long phrases need a bigger ring; it grows until no labels touch, as tall as the screen allows.
    const { rx, ry } = ringRadii(sizes, RING.rx, RING.ry, Math.max(RING.ry, (bounds.bottom - bounds.top) / 2 - h - 22))
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))
    return {
      x: clamp(fanCenter.x, rx + w, window.innerWidth - rx - w),
      // Room above the top item for the marker.
      y: clamp(fanCenter.y, bounds.top + ry + h + 22, bounds.bottom - ry - h),
      rx,
      ry,
    }
  })()
  // The ring follows the hand, but never so far that another item sits nearer the marker than the
  // picked one. Between turns it rests with the picked item under the marker.
  const ringPos = (() => {
    if (!focus) return 0
    const picked = focus.sel + 1
    if (turn === null) return picked
    const n = ringItems.length
    const off = wrapAngle(((turn - picked) * 2 * Math.PI) / n) / ((2 * Math.PI) / n)
    return picked + Math.max(-0.45, Math.min(0.45, off))
  })()
  const fan = ringCenter && focus
    ? ringItems.map((text, k) => {
        const a = ringAngle(k, ringItems.length, ringPos)
        return {
          text,
          original: k === 0,
          x: ringCenter.x + Math.cos(a) * ringCenter.rx,
          y: ringCenter.y - Math.sin(a) * ringCenter.ry,
          on: focus.sel === k - 1,
        }
      })
    : []
  const markerY = ringCenter ? ringCenter.y - ringCenter.ry - (Math.max(...ringItems.map((t) => altSizesRef.current.get(t)?.h ?? 0)) / 2 + 20) : 0

  // Measures ring labels the first time each shows, so the next render can keep them on screen.
  useLayoutEffect(() => {
    let added = false
    for (const el of document.querySelectorAll<HTMLElement>('.hm-alt')) {
      const text = el.dataset.text ?? ''
      if (altSizesRef.current.has(text)) continue
      const r = el.getBoundingClientRect()
      altSizesRef.current.set(text, { w: r.width, h: r.height })
      added = true
    }
    if (added) setMeasured((m) => m + 1)
  })

  const limit = lengthLimit(focus)
  const origSecs = focusPara ? paragraphSeconds(focusPara.text, draft.wpm) : 0
  const previewSecs = previewText !== null ? paragraphSeconds(previewText, draft.wpm) : 0

  return (
    <div className="hm" role="dialog" aria-label="Write with hands">
      <video ref={videoRef} className="hm-video" muted playsInline />
      <div className="hm-wash" />
      <canvas ref={canvasRef} className="hm-canvas" />

      <div className="hm-top">
        <div className="hm-label">{label}</div>
        <div className="hm-right">
          <span>
            {formatClock(total)} read aloud, goal {formatClock(draft.goalSeconds)}
          </span>
          <button className="hm-exit" onClick={onOpenSettings}>
            Settings
          </button>
          <button className="hm-exit" onClick={onExit}>
            Back to editor<kbd>Esc</kbd>
          </button>
        </div>
      </div>

      {cam === 'explain' ? (
        <div className="hm-explain">
          <b>Edit with your hands</b>
          <p>Your camera turns on so this page can follow your hand poses. Video is processed in this browser and never uploaded or saved.</p>
          <div className="hm-actions">
            <button
              className="hm-btn primary"
              onClick={() => {
                onExplained()
                setCam('starting')
              }}
            >
              Turn on camera
            </button>
            <button className="hm-btn" onClick={onExit}>
              Not now
            </button>
          </div>
        </div>
      ) : (
        <>
          <div ref={textRef} className={`hm-text${fan.length > 0 ? ' hm-ringing' : ''}`}>
            {focus ? renderFocus(focus) : renderBrowse()}
            {focus?.status === 'loading' && (
              <div className="hm-status" role="status">
                <span className="hm-spinner" />
                {LOADING[focus.unit.kind]}
              </div>
            )}
            {focus?.unit.kind === 'paragraph' && focus.status === 'ready' && (!focus.shorter.length || !focus.longer.length) && (
              <div className="hm-status" role="status">
                Couldn't get {focus.shorter.length ? 'longer' : 'shorter'} versions. Leave and focus again to retry.
              </div>
            )}
            {focus?.status === 'failed' && (
              <div className="hm-status" role="alert">
                Couldn't get versions. Check your connection and try again. Your text is unchanged. Close your hand to try again.
              </div>
            )}
            {(cam === 'blocked' || cam === 'error' || (cam === 'on' && noHands)) && (
              <div className="hm-status" role="status">
                {cam === 'blocked'
                  ? 'Camera access is blocked. Allow it in your browser’s site settings, then turn on the camera again.'
                  : cam === 'error'
                    ? 'Couldn’t start hand tracking. Turn the camera off and on to try again.'
                    : 'Can’t see your hands. Move into better light or step back a little.'}
              </div>
            )}
          </div>

          {fan.length > 0 && (
            <>
              <svg className="hm-fan" aria-hidden="true">
                {(ringCenter!.x !== fanCenter!.x || ringCenter!.y !== fanCenter!.y) && (
                  <line x1={ringCenter!.x} y1={ringCenter!.y} x2={fanCenter!.x} y2={fanCenter!.y} className="link" />
                )}
                {fan.map((a, i) => (
                  <line key={i} x1={ringCenter!.x} y1={ringCenter!.y} x2={a.x} y2={a.y} className={a.on ? 'on' : undefined} />
                ))}
                <circle cx={ringCenter!.x} cy={ringCenter!.y} r={3} />
              </svg>
              <span className="hm-pointer" style={{ left: ringCenter!.x, top: markerY }} aria-hidden="true">
                ▼
              </span>
              {fan.map((a, i) => (
                <span
                  key={i}
                  data-text={a.text}
                  className={`hm-alt${a.on ? ' on' : ''}${a.original ? ' orig' : ''}`}
                  style={{ left: a.x, top: a.y }}
                >
                  {a.text}
                </span>
              ))}
            </>
          )}

          {focus?.unit.kind === 'sentence' && focus.status === 'ready' && toneTop !== null && (
            <div className="hm-tone" style={{ top: toneTop } as CSSProperties}>
              <div className="hm-track" />
              {[-2, -1, 0, 1, 2].map((s) => (
                <span key={s} className={`hm-lbl${s === focus.sel ? ' at' : ''}`} style={{ top: `${(s + 2) * 25}%` }}>
                  {TONE_LABELS[s]}
                </span>
              ))}
              <div className="hm-knob" style={{ top: `${((turn ?? focus.sel) + 2) * 25}%` }} />
            </div>
          )}

          <div ref={readoutRef} className={`hm-readout${limit ? ' max' : ''}`} style={{ display: 'none' }}>
            {limit && <em>{limit === 'shortest' ? 'Shortest version' : 'Longest version'}</em>}
            {formatClock(origSecs)} to {formatClock(previewSecs)}
          </div>

          <div className="hm-legend">{legend}</div>
          {recording && <div className="hm-rec">Recording hands. Press R again to save.</div>}
        </>
      )}
    </div>
  )
}
