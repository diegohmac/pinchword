import { useEffect, useMemo, useRef, useState } from 'react'
import { DATA_NOTE } from '../lib/dataNote.ts'
import { paragraphsOf, wordCount, type Draft } from '../lib/doc.ts'
import type { Cli } from '../lib/engines.ts'
import { EditText, type Caret } from './EditText.tsx'
import { useDevHandsRecording } from './devHooks.ts'
import { previewFor } from './focusModel.ts'
import { FocusOptions, useOptionTargets } from './FocusOptions.tsx'
import { FocusText } from './FocusText.tsx'
import { Legend } from './Legend.tsx'
import type { HandPoint } from './pointer.ts'
import { PointerDot } from './PointerDot.tsx'
import type { HandsEvent } from './recognizer.ts'
import { initialCamera, rememberCameraOn, type Camera } from './sessionFlow.ts'
import { TopBar } from './TopBar.tsx'
import { useBrowse } from './useBrowse.ts'
import { useHandsCamera } from './useHandsCamera.ts'
import { useFocus } from './useFocus.ts'

type Props = {
  draft: Draft
  provider: Cli
  /** The writer typed, pasted or deleted. */
  onChange: (text: string) => void
  /** Writes a kept change if the paragraph still reads `before`. */
  onKeep: (paragraphId: string, before: string, after: string) => void
  onOpenSettings: () => void
  /** While Settings is open, Escape belongs to it. */
  settingsOpen: boolean
}

/** The one screen: a plain text editor, with the hands editing on top of it once the camera is on. */
export function HandsMode({ draft, provider, onChange, onKeep, onOpenSettings, settingsOpen }: Props) {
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

  const {
    focus, focusRef, openFocus, previewOption, keepOption, leave, abortRequest, keepLength,
    knobRef, grabbed, grabKnob, moveKnob, releaseKnob,
  } = useFocus(draftRef, onKeep)
  const options = useOptionTargets(focus, focusRef, previewOption)
  const browse = useBrowse(paragraphs, cameraOn && !focus, textRef)
  const browseKind = browse.level

  const handle = (ev: HandsEvent) => {
    if (!cameraOn) return
    const f = focusRef.current
    switch (ev.type) {
      case 'pointingPinchStart':
        if (grabKnob()) options.clearPick()
        return
      case 'pointingPinchEnd':
        releaseKnob()
        return
      case 'pinchDragStart':
      case 'pinchDragMove':
      case 'pinchDragEnd':
        if (!f) browse.scroll(ev)
        return
      case 'fist': {
        if (f?.unit.kind === 'paragraph') {
          options.confirmLength(() => keepLength(ev.closedAt))
          return
        }
        if (!ev.pointing) return
        if (f) return options.confirm(keepOption)
        const opened = browse.pickedUnit()
        if (opened) openFocus(opened)
        return
      }
      case 'thumbsDown':
        if (f) leave()
        return
    }
  }
  const handlePoint = (event: HandPoint | null, filled: boolean, twoHands: boolean) => {
    if (!cameraOn) return
    const dot = dotRef.current
    dot?.classList.toggle('filled', filled)
    if (!event) {
      if (dot) dot.hidden = true
      releaseKnob()
      options.lost()
      browse.lost()
      return
    }
    if (dot) {
      dot.hidden = false
      dot.style.transform = `translate3d(${event.x}px, ${event.y}px, 0) translate(-50%, -50%)`
    }
    if (focusRef.current) {
      if (!moveKnob(event)) options.point(event, twoHands)
    } else browse.point(event)
  }
  const { cam, noHands, videoRef, canvasRef } = useHandsCamera({
    enabled: cameraOn, onHand: handle, onPoint: handlePoint, focusRef,
  })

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
    <main className="hm">
      <TopBar
        focus={focus}
        browseKind={browseKind}
        cameraOn={cameraOn}
        words={words}
        text={draft.text}
        onTurnOnCamera={camera === 'off' ? turnOnCamera : null}
        onOpenSettings={onOpenSettings}
      />

      <div key={focus ? 'options' : 'browse'} ref={textRef}
        className={`hm-text ${focus ? `hm-focus-${focus.unit.kind} hm-focus-${focus.status}` : 'hm-browse'}`}>
        {focus ? (
          <FocusText focus={focus} text={previewText!} />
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
              ? 'Camera access is blocked. Allow it in your browser’s site settings, then turn on the camera again.'
              : cam === 'error'
                ? 'Couldn’t start hand tracking. Turn the camera off and on to try again.'
                : 'Can’t see your hands. Move into better light or step back a little.'}
          </div>
        )}
      </div>

      {focus && (
        <FocusOptions focus={focus} targets={options.registry} keep={keepOption} leave={leave}
          retry={() => openFocus(focus.unit)} knobRef={knobRef} grabbed={grabbed} />
      )}
      {/* The tracked hand, drawn small without the camera image, so the writer can tell which shape it reads. */}
      <div className="hm-peek" hidden={!cameraOn} aria-hidden="true">
        <video ref={videoRef} className="hm-video" muted playsInline />
        <canvas ref={canvasRef} className="hm-canvas" />
      </div>
      {cameraOn && <PointerDot ref={dotRef} inactive={focus?.status === 'loading'} />}
      {cameraOn && <Legend focus={focus} browseKind={browseKind} grabbed={grabbed} />}

      {camera === 'card' && (
        <div className="hm-explain" role="region" aria-label="Edit with your hands">
          <b>Edit with your hands</b>
          <p>Your camera turns on so this page can follow your hands. Video is processed in this browser and never uploaded or saved.</p>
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
