import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { drawHands, startTracker, type Tracker } from './camera/handTracker.ts'
import { GestureRecognizer, lockDirection, ratioToStop, slideToStop, type GestureEvent, type HandFrame } from './camera/gestures.ts'
import { fistKeepStop } from './camera/fist.ts'
import { CameraPanel, type CameraMode, type GestureHint } from './components/CameraPanel.tsx'
import { HandsMode } from './hands/HandsMode.tsx'
import { LengthControl } from './components/LengthControl.tsx'
import { ReadBar } from './components/ReadBar.tsx'
import { StartScreen } from './components/StartScreen.tsx'
import { TimedRead } from './components/TimedRead.tsx'
import { fetchClaudeFast, fetchDefaults, requestVariants, setRequestSettings } from './lib/api.ts'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type EngineSettings } from './lib/engines.ts'
import { SettingsPanel } from './components/SettingsPanel.tsx'
import { joinScript, loadDraft, saveDraft, scriptTitle, splitScript, STOP_FACTORS, targetWords, type Direction, type Draft } from './lib/doc.ts'
import { DEFAULT_WPM, PAUSE, paragraphSeconds, scriptSeconds } from './lib/duration.ts'
import { canUndo, editReducer, idle, keepable, previewText, type EditState, type Stop, type UndoEntry, type Variant } from './lib/edit.ts'

type Toast = { text: string; undo: boolean }

// Where a stop sits on the two hands scale, so a new span on an open edit starts from the current stop.
const STOP_ANCHOR: Record<Direction, [number, number, number, number]> = {
  shorter: [1, 0.81, 0.67, 0.53],
  longer: [1, 1.23, 1.41, 1.6],
}

export function App() {
  // Model settings: the writer's own once they pick any, otherwise the server's defaults.
  const [settings, setSettingsState] = useState<EngineSettings>(() => loadSettings() ?? DEFAULT_SETTINGS)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [claudeFast, setClaudeFast] = useState<boolean | null>(null)
  const [draft, setDraft] = useState<Draft | null>(() => loadDraft())
  const [screen, setScreen] = useState<'start' | 'edit'>(() => (loadDraft() ? 'edit' : 'start'))
  const [edit, dispatch] = useReducer(editReducer, idle)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastRef = useRef(toast)
  toastRef.current = toast
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [cameraSel, setCameraSel] = useState<string | null>(null)
  const [timing, setTiming] = useState(0) // 0 = closed, otherwise a key that restarts the timer
  const [camMode, setCamMode] = useState<CameraMode>('off')
  const [hint, setHint] = useState<GestureHint>(null)
  const [noHandsYet, setNoHandsYet] = useState(false)
  const [handsOpen, setHandsOpen] = useState(false)

  const revisionRef = useRef(0)
  const requestRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const editSourceRef = useRef<'pointer' | 'camera'>('pointer')
  const explainedRef = useRef(false)
  const undoRef = useRef<UndoEntry[]>([])

  useEffect(() => {
    if (!loadSettings()) void fetchDefaults().then(setSettingsState)
  }, [])
  setRequestSettings(settings)
  const changeSettings = useCallback((s: EngineSettings) => {
    setSettingsState(s)
    saveSettings(s)
  }, [])
  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  // Ask once whether Claude's fast mode is on for this account, when it could matter.
  useEffect(() => {
    if (settingsOpen && settings.cli === 'claude' && claudeFast === null) void fetchClaudeFast().then(setClaudeFast)
  }, [settingsOpen, settings.cli, claudeFast])
  useEffect(() => {
    if (draft) saveDraft(draft)
  }, [draft])

  const wpm = draft?.wpm ?? DEFAULT_WPM
  const paragraphs = draft?.paragraphs ?? []

  // ---- text changes -------------------------------------------------------
  const bumpRevision = () => {
    revisionRef.current += 1
    dispatch({ type: 'docChanged', revision: revisionRef.current })
  }
  const setParagraphText = (id: string, text: string) => {
    setDraft((d) => (d ? { ...d, paragraphs: d.paragraphs.map((p) => (p.id === id ? { ...p, text } : p)) } : d))
    bumpRevision()
  }

  // Any outcome other than loading ends the request.
  useEffect(() => {
    if (edit.status !== 'loading') {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [edit.status])

  // ---- length edits -------------------------------------------------------
  const draftRef = useRef(draft)
  draftRef.current = draft
  const editRef = useRef<EditState>(edit)
  editRef.current = edit
  // When the current versions arrived, so a fist that began before they showed can't keep one.
  const readyRef = useRef<{ requestId: number; t: number } | null>(null)
  // Every stop change in the open edit, from any input, so a fist keeps what was showing when the hand closed.
  const historyRef = useRef<{ t: number; stop: Stop }[]>([])
  // Versions already received during this edit, so switching direction and back with the camera doesn't wait again.
  const versionsRef = useRef(new Map<string, Variant[]>())
  useEffect(() => {
    if (edit.status === 'idle') versionsRef.current.clear()
  }, [edit.status])
  useEffect(() => {
    readyRef.current = edit.status === 'ready' ? { requestId: edit.requestId, t: performance.now() } : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit.status, edit.status === 'idle' ? 0 : edit.requestId])

  const openEdit = useCallback((paragraphId: string, direction: Direction, source: 'pointer' | 'camera') => {
    const d = draftRef.current
    const p = d?.paragraphs.find((x) => x.id === paragraphId)
    if (!d || !p || !p.text.trim()) return
    abortRef.current?.abort()
    abortRef.current = null
    const requestId = ++requestRef.current
    editSourceRef.current = source
    historyRef.current = [{ t: performance.now(), stop: 0 }]
    cam.current.stop = 0
    dispatch({ type: 'open', paragraphId, direction, sourceText: p.text, revision: revisionRef.current, requestId })
    const key = [paragraphId, direction, revisionRef.current, p.text].join('\u0000')
    const cached = versionsRef.current.get(key)
    if (cached) {
      dispatch({ type: 'received', requestId, variants: cached })
      return
    }
    const ac = new AbortController()
    abortRef.current = ac
    requestVariants(
      {
        script: joinScript(d.paragraphs),
        paragraph: p.text,
        direction,
        targets: targetWords(p.text, direction).map((words) => ({ words })),
      },
      ac.signal,
    )
      .then((variants) => {
        versionsRef.current.set(key, variants)
        dispatch({ type: 'received', requestId, variants })
      })
      .catch((e: unknown) => {
        if (ac.signal.aborted) return
        console.warn('[versions]', e)
        dispatch({ type: 'failed', requestId, error: e instanceof Error ? e.message : String(e) })
      })
  }, [])

  const cancel = useCallback(() => dispatch({ type: 'close' }), [])

  const moveStop = useCallback((stop: Stop) => {
    const h = historyRef.current
    h.push({ t: performance.now(), stop })
    if (h.length > 60) h.shift()
    cam.current.stop = stop
    dispatch({ type: 'move', stop })
    // cam is a ref declared with the camera code below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const keep = useCallback(
    (stopOverride?: Stop) => {
      const s = editRef.current
      const d = draftRef.current
      if (s.status !== 'ready' || !d) return
      const state = stopOverride === undefined ? s : { ...s, stop: stopOverride }
      const p = d.paragraphs.find((x) => x.id === s.paragraphId)
      const text = keepable(state, p?.text, revisionRef.current)
      if (!p || text === null) return
      const delta = paragraphSeconds(text, d.wpm) - paragraphSeconds(p.text, d.wpm)
      setParagraphText(p.id, text)
      undoRef.current.push({ paragraphId: p.id, before: p.text, after: text, deltaSeconds: delta, direction: s.direction })
      const n = Math.round(Math.abs(delta))
      const verb = s.direction === 'shorter' ? 'shortened' : 'lengthened'
      setToast({ text: n >= 1 ? `Paragraph ${verb} by ${n} s` : `Paragraph ${verb}`, undo: true })
      dispatch({ type: 'close' })
    },
    // setParagraphText only uses stable setters and refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const undo = useCallback(() => {
    const last = undoRef.current.pop()
    if (!last) return
    const p = draftRef.current?.paragraphs.find((x) => x.id === last.paragraphId)
    if (canUndo(last, p?.text)) {
      setParagraphText(last.paragraphId, last.before)
      setToast(null)
    } else {
      setToast({ text: 'This paragraph changed since, so it can’t be undone.', undo: false })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 8000)
    return () => clearTimeout(id)
  }, [toast])

  // ---- keyboard -----------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = editRef.current
      const typing = e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement
      const onButton = e.target instanceof HTMLButtonElement
      if (s.status !== 'idle') {
        if (e.key === 'Escape') {
          e.preventDefault()
          cancel()
          return
        }
        if (typing) return
        if (e.key === 'Enter' && !onButton) {
          e.preventDefault()
          keep()
          return
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault()
          const next = Math.min(3, Math.max(0, s.stop + (e.key === 'ArrowRight' ? 1 : -1))) as Stop
          moveStop(next)
          return
        }
      }
      if (!typing && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cancel, keep, moveStop, undo])

  // ---- camera ---------------------------------------------------------------
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const cursorRef = useRef<HTMLDivElement | null>(null)
  const trackerRef = useRef<Tracker | null>(null)
  const recognizerRef = useRef(new GestureRecognizer())
  const cam = useRef({
    selected: null as string | null,
    spanPending: false,
    spanDir: null as Direction | null,
    anchor: 1,
    stop: 0 as Stop,
    // Where a one hand slide along the track began.
    slide: null as { baseX: number; baseStop: Stop; lastT: number } | null,
    hint: null as GestureHint,
    hintUntil: 0,
    sawHands: false,
  })

  const showHint = (h: GestureHint, holdMs = 0) => {
    const c = cam.current
    const now = performance.now()
    if (holdMs === 0 && now < c.hintUntil) return
    c.hintUntil = holdMs ? now + holdMs : 0
    if (c.hint !== h) {
      c.hint = h
      setHint(h)
    }
  }

  const moveCameraStop = (stop: Stop) => {
    if (stop === cam.current.stop) return
    editSourceRef.current = 'camera'
    moveStop(stop)
  }

  const handleGesture = (ev: GestureEvent) => {
    const c = cam.current
    const s = editRef.current
    switch (ev.type) {
      case 'point': {
        const x = Math.min(1, Math.max(0, (ev.x - 0.15) / 0.7)) * window.innerWidth
        const y = Math.min(1, Math.max(0, (ev.y - 0.15) / 0.7)) * window.innerHeight
        const cursor = cursorRef.current
        if (cursor) {
          cursor.style.display = 'block'
          cursor.style.left = `${x}px`
          cursor.style.top = `${y}px`
        }
        if (s.status === 'ready') {
          // Versions are showing: one pointing hand slides along the track.
          const now = performance.now()
          if (!c.slide || now - c.slide.lastT > 300) c.slide = { baseX: ev.x, baseStop: s.stop, lastT: now }
          c.slide.lastT = now
          showHint('slide')
          moveCameraStop(slideToStop(c.slide.baseX, c.slide.baseStop, ev.x, s.stop))
          return
        }
        showHint('point')
        if (s.status !== 'idle') return
        const rows = [...document.querySelectorAll<HTMLElement>('[data-pid]')]
        let best: HTMLElement | null = null
        let bestDist = Infinity
        for (const r of rows) {
          const b = r.getBoundingClientRect()
          const dist = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0
          if (dist < bestDist) {
            bestDist = dist
            best = r
          }
        }
        const id = best?.dataset.pid ?? null
        if (id && id !== c.selected) {
          c.selected = id
          setCameraSel(id)
        }
        return
      }
      case 'spanStart':
        showHint('span')
        if (cursorRef.current) cursorRef.current.style.display = 'none'
        if (s.status === 'idle') {
          c.spanPending = !!c.selected
        } else if (s.status === 'ready' || s.status === 'loading') {
          c.spanDir = s.direction
          c.anchor = STOP_ANCHOR[s.direction][s.stop]
          c.stop = s.stop
          editSourceRef.current = 'camera'
        }
        return
      case 'spanMove': {
        showHint('span')
        if (c.spanPending && s.status === 'idle' && c.selected) {
          const dir = lockDirection(ev.ratio)
          if (!dir) return
          c.spanPending = false
          c.spanDir = dir
          c.anchor = 1
          openEdit(c.selected, dir, 'camera')
        }
        if (!c.spanDir) return
        // The hands' scale runs through the original at 1, so going past it switches direction.
        const scale = ev.ratio * c.anchor
        const flip = lockDirection(scale)
        if (s.status !== 'idle' && flip && flip !== c.spanDir) {
          c.spanDir = flip
          openEdit(s.paragraphId, flip, 'camera')
        }
        moveCameraStop(ratioToStop(scale, c.spanDir, c.stop))
        return
      }
      case 'spanEnd':
        c.spanPending = false
        c.spanDir = null
        return
      case 'fist': {
        showHint('fist', 700)
        if (s.status !== 'ready') return
        const held = fistKeepStop({
          closedAt: ev.closedAt,
          requestId: s.requestId,
          ready: readyRef.current,
          history: historyRef.current,
          currentStop: s.stop,
        })
        if (held !== null) keep(held)
        return
      }
      case 'palm':
        showHint('palm', 700)
        if (s.status !== 'idle') cancel()
        return
      case 'thumbsDown':
        showHint('thumbsDown', 700)
        if (toastRef.current?.undo) undo()
        return
      case 'handsLowered':
        // Lowering your hands only rests them. An open hand cancels.
        if (cursorRef.current) cursorRef.current.style.display = 'none'
        c.spanPending = false
        c.spanDir = null
        c.slide = null
        return
    }
  }
  const gestureRef = useRef(handleGesture)
  gestureRef.current = handleGesture

  const onFrame = useCallback((frame: HandFrame) => {
    const c = cam.current
    if (frame.hands.length && !c.sawHands) {
      c.sawHands = true
      setNoHandsYet(false)
    }
    const canvas = canvasRef.current
    if (canvas) drawHands(canvas, frame.hands, getComputedStyle(document.documentElement).getPropertyValue('--primary') || '#4a7dff')
    for (const ev of recognizerRef.current.update(frame)) gestureRef.current(ev)
  }, [])

  useEffect(() => {
    if (camMode !== 'starting' || trackerRef.current || !videoRef.current) return
    const video = videoRef.current
    const ac = new AbortController()
    trackerRef.current = { stop: () => ac.abort() }
    void startTracker(
      video,
      {
        onFrame,
        onStatus: (status) => {
          if (ac.signal.aborted) return
          if (status === 'on') {
            cam.current.sawHands = false
            setNoHandsYet(false)
            setTimeout(() => !ac.signal.aborted && !cam.current.sawHands && setNoHandsYet(true), 5000)
          }
          setCamMode(status)
        },
      },
      ac.signal,
    )
  }, [camMode, onFrame])

  const turnOffCamera = useCallback(() => {
    trackerRef.current?.stop()
    trackerRef.current = null
    recognizerRef.current.reset()
    cam.current.selected = null
    cam.current.spanPending = false
    cam.current.spanDir = null
    cam.current.slide = null
    if (cursorRef.current) cursorRef.current.style.display = 'none'
    setCameraSel(null)
    setHint(null)
    setCamMode('off')
  }, [])
  useEffect(() => () => trackerRef.current?.stop(), [])

  // A change kept in hands mode, with the same undo as the editor.
  const keepFromHands = useCallback((paragraphId: string, before: string, after: string) => {
    const d = draftRef.current
    const p = d?.paragraphs.find((x) => x.id === paragraphId)
    if (!d || !p || p.text !== before || before === after) return
    const delta = paragraphSeconds(after, d.wpm) - paragraphSeconds(before, d.wpm)
    setParagraphText(paragraphId, after)
    undoRef.current.push({ paragraphId, before, after, deltaSeconds: delta, direction: delta < 0 ? 'shorter' : 'longer' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const openHands = () => {
    if (camMode !== 'off') turnOffCamera()
    dispatch({ type: 'close' })
    setHandsOpen(true)
  }
  const closeHands = useCallback(() => setHandsOpen(false), [])
  const markExplained = useCallback(() => {
    explainedRef.current = true
  }, [])

  const onCameraButton = () => {
    if (camMode === 'off') {
      if (explainedRef.current) setCamMode('starting')
      else setCamMode('explain')
    } else {
      turnOffCamera()
    }
  }

  // ---- screens --------------------------------------------------------------
  if (screen === 'start' || !draft) {
    return (
      <div className="app">
        <StartScreen
          provider={settings.cli}
          initialText={draft ? joinScript(draft.paragraphs) : ''}
          initialGoal={draft?.goalSeconds ?? null}
          onStart={(text, goalSeconds) => {
            setDraft({ paragraphs: splitScript(text), goalSeconds, wpm: draft?.wpm ?? DEFAULT_WPM })
            undoRef.current = []
            dispatch({ type: 'close' })
            bumpRevision()
            setScreen('edit')
          }}
        />
      </div>
    )
  }

  const nonEmpty = paragraphs.filter((p) => p.text.trim())
  const lastId = nonEmpty[nonEmpty.length - 1]?.id
  const withPause = (id: string, secs: number) => secs + (id === lastId ? 0 : PAUSE.paragraph)
  const segments = nonEmpty.map((p) => ({ id: p.id, secs: withPause(p.id, paragraphSeconds(p.text, wpm)) }))
  const preview = previewText(edit)
  const editingId = edit.status === 'idle' ? null : edit.paragraphId
  const previewSecs = preview !== null && editingId ? withPause(editingId, paragraphSeconds(preview, wpm)) : null
  const activeId = edit.status === 'idle' ? (cameraSel ?? focusId ?? hoverId) : null

  return (
    <div className="app">
      <div className="win">
        <div className="head">
          <div className="bar">
            <div className="title">{scriptTitle(paragraphs)}</div>
            <button className="btn" onClick={() => setTiming((k) => (k ? 0 : Date.now()))}>
              Time my read
            </button>
            <button className="btn" onClick={openHands}>
              Write with hands
            </button>
            <button className={`btn${camMode !== 'off' && camMode !== 'explain' ? ' on' : ''}`} onClick={onCameraButton}>
              {camMode !== 'off' && camMode !== 'explain' ? 'Camera on' : 'Use camera'}
            </button>
            <button
              className="btn"
              onClick={() =>
                navigator.clipboard
                  .writeText(joinScript(paragraphs))
                  .then(() => setToast({ text: 'Script copied', undo: false }))
                  .catch(() => setToast({ text: 'Couldn’t copy. Select the text and copy it instead.', undo: false }))
              }
            >
              Copy script
            </button>
            <button
              className="btn"
              onClick={() => {
                turnOffCamera()
                dispatch({ type: 'close' })
                setTiming(0)
                setScreen('start')
              }}
            >
              New script
            </button>
            <button className="btn" onClick={() => setSettingsOpen((o) => !o)} aria-expanded={settingsOpen}>
              Settings
            </button>
          </div>
          <ReadBar segments={segments} selectedId={editingId} previewSecs={previewSecs} goalSeconds={draft.goalSeconds} />
          {timing !== 0 && (
            <TimedRead
              key={timing}
              paragraphs={paragraphs.map((p) => p.text)}
              estimateSeconds={scriptSeconds(paragraphs.map((p) => p.text), wpm)}
              onUsePace={(pace) => {
                setDraft((d) => (d ? { ...d, wpm: pace } : d))
                setTiming(0)
              }}
              onClose={() => setTiming(0)}
            />
          )}
          <CameraPanel
            mode={camMode}
            hint={hint}
            noHandsYet={noHandsYet}
            videoRef={videoRef}
            canvasRef={canvasRef}
            onTurnOn={() => {
              explainedRef.current = true
              setCamMode('starting')
            }}
            onNotNow={() => setCamMode('off')}
            onTurnOff={turnOffCamera}
          />
        </div>

        <div className="doc">
          {paragraphs.map((p) => {
            const editing = editingId === p.id
            const dim = editingId !== null && !editing
            const shownText = editing && preview !== null ? preview : p.text
            const secs = Math.round(paragraphSeconds(shownText, wpm))
            return (
              <div
                key={p.id}
                data-pid={p.id}
                className={`p${activeId === p.id ? ' active' : ''}${dim ? ' dim' : ''}`}
                onMouseEnter={() => setHoverId(p.id)}
                onMouseLeave={() => setHoverId((h) => (h === p.id ? null : h))}
              >
                <div className={`secs${editing ? ' now' : ''}`}>
                  {secs} s<i style={{ width: Math.min(54, secs * 2) }} />
                </div>
                <div>
                  {editing ? (
                    <div className={`txt${preview !== null ? ' preview' : ''}`} data-testid="editing-text">
                      {shownText}
                    </div>
                  ) : (
                    <AutoTextarea
                      value={p.text}
                      onChange={(t) => setParagraphText(p.id, t)}
                      onFocus={() => setFocusId(p.id)}
                      onBlur={() => setFocusId((f) => (f === p.id ? null : f))}
                    />
                  )}
                  {activeId === p.id && p.text.trim() && (
                    <div className="handle">
                      <button className="chip pri" onMouseDown={(e) => e.preventDefault()} onClick={() => openEdit(p.id, 'shorter', 'pointer')}>
                        Shorten
                      </button>
                      <button className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => openEdit(p.id, 'longer', 'pointer')}>
                        Lengthen
                      </button>
                    </div>
                  )}
                  {editing && edit.status !== 'idle' && (
                    <LengthControl
                      state={edit}
                      labels={stopLabels(edit, wpm)}
                      canKeep={keepable(edit, p.text, revisionRef.current) !== null}
                      camera={camMode === 'on'}
                      onMove={(stop) => {
                        editSourceRef.current = 'pointer'
                        moveStop(stop)
                      }}
                      onKeep={() => keep()}
                      onCancel={cancel}
                      onToggleOriginal={() => dispatch({ type: 'toggleOriginal' })}
                      onRetry={() => openEdit(edit.paragraphId, edit.direction, editSourceRef.current)}
                    />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {handsOpen && (
        <HandsMode
          draft={draft}
          explained={explainedRef.current}
          onExplained={markExplained}
          onKeep={keepFromHands}
          onUndo={undo}
          onExit={closeHands}
          onOpenSettings={() => setSettingsOpen(true)}
          settingsOpen={settingsOpen}
        />
      )}
      {settingsOpen && <SettingsPanel settings={settings} claudeFast={claudeFast} onChange={changeSettings} onClose={closeSettings} />}
      <div ref={cursorRef} className="cursor" style={{ display: 'none' }} aria-hidden="true" />
      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button onClick={undo}>Undo</button>}
        </div>
      )}
    </div>
  )
}

function stopLabels(edit: Exclude<EditState, { status: 'idle' }>, wpm: number): [string, string, string, string] {
  const original = paragraphSeconds(edit.sourceText, wpm)
  const at = (stop: 1 | 2 | 3) => {
    const v = edit.status === 'ready' ? edit.variants.find((x) => x.stop === stop) : undefined
    const secs = v ? paragraphSeconds(v.text, wpm) : original * (STOP_FACTORS[edit.direction][stop - 1] ?? 1)
    return `${Math.round(secs)} s`
  }
  return [`Original ${Math.round(original)} s`, at(1), at(2), at(3)]
}

function AutoTextarea(props: { value: string; onChange: (v: string) => void; onFocus: () => void; onBlur: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [props.value])
  return (
    <textarea
      ref={ref}
      className="txt"
      rows={1}
      aria-label="Paragraph"
      spellCheck
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
    />
  )
}
