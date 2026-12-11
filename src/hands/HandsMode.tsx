import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DATA_NOTE } from '../lib/dataNote.ts'
import { paragraphsOf, wordCount, type Draft } from '../lib/doc.ts'
import type { Cli } from '../lib/engines.ts'
import { EditText, type Caret } from './EditText.tsx'
import { useDevHandsRecording } from './devHooks.ts'
import { previewFor } from './focusModel.ts'
import { FocusOptions, useOptionDial } from './FocusOptions.tsx'
import { FocusText } from './FocusText.tsx'
import { Legend } from './Legend.tsx'
import { toScreen, type HandPoint } from './pointer.ts'
import { PointerDot } from './PointerDot.tsx'
import type { HandsEvent } from './recognizer.ts'
import { initialCamera, rememberCameraOn, type Camera } from './sessionFlow.ts'
import { TopBar } from './TopBar.tsx'
import { useBrowse } from './useBrowse.ts'
import { useButtons } from './useButtons.ts'
import { useHandsCamera } from './useHandsCamera.ts'
import { useFocus } from './useFocus.ts'

const CAMERA_BLOCKED = `Camera access is blocked. ${/Mac/.test(navigator.userAgent)
  ? 'Open System Settings, Privacy & Security, Camera and allow Gestiq.'
  : 'Open Settings, Privacy & security, Camera and let desktop apps use your camera.'} Then open Gestiq again.`

type Props = {
  draft: Draft
  provider: Cli
  /** The writer typed, pasted or deleted. */
  onChange: (text: string) => void
  /** Writes a kept change if the paragraph still reads `before`. */
  onKeep: (paragraphId: string, before: string, after: string) => void
  onOpenSettings: () => void
  onCloseSettings: () => void
  /** While Settings is open, Escape and the hands belong to it. */
  settingsOpen: boolean
  /** The Settings panel, drawn in here so the ring can move over it. */
  children?: ReactNode
}

/** The one screen: a plain text editor, with the hands editing on top of it once the camera is on. */
export function HandsMode({ draft, provider, onChange, onKeep, onOpenSettings, onCloseSettings, settingsOpen, children }: Props) {
  const settingsOpenRef = useRef(settingsOpen)
  settingsOpenRef.current = settingsOpen
  const [camera, setCamera] = useState<Camera>(() => initialCamera())
  const cameraOn = camera === 'on'
  const turnOnCamera = () => {
    rememberCameraOn()
    setCamera('on')
  }
  const paragraphs = useMemo(() => paragraphsOf(draft.text), [draft.text])
  const caretRef = useRef<Caret | null>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const dotRef = useRef<HTMLDivElement>(null)
  const draftRef = useRef(draft)
  draftRef.current = draft

  const { focus, focusRef, openFocus, previewOption, keepOption, leave, abortRequest } = useFocus(draftRef, onKeep)
  const options = useOptionDial(focus, focusRef, previewOption)
  const browse = useBrowse(paragraphs, cameraOn && !focus, textRef)
  const browseKind = browse.level
  const buttons = useButtons()
  const screenRef = useRef<HTMLElement>(null)
  const panelDrag = useRef<{ scrollTop: number; startY: number } | null>(null)
  const settingsPanel = () => screenRef.current?.querySelector<HTMLElement>('.settings-panel') ?? null

  const scrollSettings = (ev: Extract<HandsEvent, { type: `pinchDrag${string}` }>) => {
    const panel = settingsPanel()
    if (!panel || ev.type !== 'pinchDragMove') {
      panelDrag.current = null
      return
    }
    const y = toScreen(ev).y * window.innerHeight
    panelDrag.current ??= { scrollTop: panel.scrollTop, startY: y }
    panel.scrollTop = panelDrag.current.scrollTop - (y - panelDrag.current.startY)
  }

  const handle = (ev: HandsEvent) => {
    if (!cameraOn) return
    const f = focusRef.current
    switch (ev.type) {
      case 'pinchDragStart':
      case 'pinchDragMove':
      case 'pinchDragEnd':
        if (settingsOpenRef.current) scrollSettings(ev)
        else if (!f) browse.scroll(ev)
        return
      case 'pinchTap': {
        // Only the pointing hand clicks, so the other hand can talk freely.
        if (!ev.pointing) return
        const button = buttons.current()
        const option = button?.dataset.option
        if (button && option === undefined) return button.click()
        if (settingsOpenRef.current) return
        if (f) {
          if (f.status === 'failed') openFocus(f.unit)
          // A pinch that began before the options showed isn't an answer to them.
          if (f.status !== 'ready' || ev.downAt < (f.readyAt ?? 0)) return
          // A label only shows its version first, in case turning left the hand over it.
          if (option !== undefined && Number(option) !== f.sel) options.show(Number(option))
          else keepOption(f.sel)
          return
        }
        const opened = browse.pickedUnit()
        if (opened) openFocus(opened)
        return
      }
      case 'thumbsDown':
        if (settingsOpenRef.current) onCloseSettings()
        else if (f) leave()
        return
    }
  }
  const handlePoint = (event: HandPoint | null, filled: boolean) => {
    if (!cameraOn) return
    const dot = dotRef.current
    dot?.classList.toggle('filled', filled)
    dot?.style.setProperty('--pinch', String(event?.pinch ?? 0))
    if (!event) {
      if (dot) dot.hidden = true
      dot?.classList.remove('dial')
      buttons.lost()
      options.lost()
      browse.lost()
      return
    }
    const panel = settingsPanel()
    if (panel) options.lost()
    const turned = focusRef.current && !panel ? options.point(event) : null
    if (dot) {
      dot.hidden = false
      dot.classList.toggle('dial', turned !== null)
      if (turned !== null) dot.style.setProperty('--turn', `${turned}deg`)
      // The dial stays where the hand grabbed it, since turning a hand also moves it.
      else dot.style.transform = `translate3d(${event.x}px, ${event.y}px, 0) translate(-50%, -50%)`
    }
    if (turned !== null) return buttons.lost()
    const onButton = buttons.point(event, panel ?? screenRef.current ?? document)
    if (panel || focusRef.current) return
    if (!onButton) browse.point(event)
    // Only what's lit can open, so the text lets go while the hand is on a button.
    else if (!event.pinching) browse.lost()
  }
  const { cam, noHands, videoRef, canvasRef } = useHandsCamera({ enabled: cameraOn, onHand: handle, onPoint: handlePoint })

  useEffect(() => abortRequest, [abortRequest])

  // ---- keyboard ---------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc only leaves an options screen; in the text it does nothing.
      if (e.key !== 'Escape' || settingsOpenRef.current || !focusRef.current) return
      e.preventDefault()
      e.stopPropagation()
      leave()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [focusRef, leave])

  const recording = useDevHandsRecording(settingsOpenRef)

  // ---- render ---------------------------------------------------------------
  const previewText = focus ? previewFor(focus, focus.sel) : null
  const words = wordCount(focus ? paragraphs.map((p) => (p.id === focus.unit.pid ? previewText! : p.text)).join('\n\n') : draft.text)

  return (
    <main className="hm" ref={screenRef}>
      <TopBar
        focus={focus}
        browseKind={browseKind}
        cameraOn={cameraOn}
        words={words}
        text={draft.text}
        onTurnOnCamera={camera === 'off' ? turnOnCamera : null}
        onOpenSettings={onOpenSettings}
      />

      <div ref={textRef} className={focus ? 'hm-text hm-browse hm-focusing' : 'hm-text hm-browse'}>
        {focus ? (
          <FocusText focus={focus} text={draft.text} paragraphs={paragraphs}>
            <FocusOptions focus={focus} keep={keepOption} preview={options.mousePreview}
              retry={() => openFocus(focus.unit)} leave={leave} />
          </FocusText>
        ) : (
          <>
            <EditText text={draft.text} paragraphs={paragraphs} segments={browse.segments} level={browseKind}
              picked={browse.picked} onChange={onChange} caretRef={caretRef} />
            {!draft.text.trim() && <p className="hm-empty-note">{DATA_NOTE[provider]}</p>}
          </>
        )}
        {cameraOn && (cam === 'blocked' || cam === 'error' || (cam === 'on' && noHands)) && (
          <div className="hm-status" role="status">
            {cam === 'blocked'
              ? CAMERA_BLOCKED
              : cam === 'error'
                ? 'Couldn’t start hand tracking. Turn the camera off and on to try again.'
                : 'Can’t see your hands. Move into better light or step back a little.'}
          </div>
        )}
      </div>

      {/* The tracked hand, drawn small without the camera image, so the writer can tell which shape it reads. */}
      <div className="hm-peek" hidden={!cameraOn} aria-hidden="true">
        <video ref={videoRef} className="hm-video" muted playsInline />
        <canvas ref={canvasRef} className="hm-canvas" />
      </div>
      {cameraOn && <PointerDot ref={dotRef} />}
      {cameraOn && <Legend focus={focus} browseKind={browseKind} settingsOpen={settingsOpen} grabbed={options.grabbed} />}
      {children}

      {camera === 'card' && (
        <div className="hm-explain" role="region" aria-label="Edit with your hands">
          <b>Edit with your hands</b>
          <p>Your camera turns on so Gestiq can follow your hands. Video is processed on this computer and never uploaded or saved.</p>
          <div className="hm-actions">
            <button className="hm-btn primary" onClick={turnOnCamera}>
              Turn on camera
            </button>
            <button className="hm-btn" onClick={() => setCamera('off')}>
              Not now
            </button>
          </div>
        </div>
      )}
      {import.meta.env.DEV && recording && <div className="hm-rec">Recording hands. Press R again to save.</div>}
    </main>
  )
}
