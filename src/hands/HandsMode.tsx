import { useEffect, useReducer, useRef } from 'react'
import type { Draft } from '../lib/doc.ts'
import { scriptSeconds } from '../lib/duration.ts'
import { BrowseText } from './BrowseText.tsx'
import { useDevHandsRecording } from './devHooks.ts'
import { previewFor } from './focusModel.ts'
import { FocusOptions, useOptionTargets } from './FocusOptions.tsx'
import { FocusText } from './FocusText.tsx'
import { Legend } from './Legend.tsx'
import { LevelIndicator } from './LevelIndicator.tsx'
import type { HandPoint } from './pointer.ts'
import { PointerDot } from './PointerDot.tsx'
import type { HandsEvent } from './recognizer.ts'
import { initialSession, sessionFlow } from './sessionFlow.ts'
import { TopBar } from './TopBar.tsx'
import { useBrowse } from './useBrowse.ts'
import { useHandsCamera } from './useHandsCamera.ts'
import { useFocus } from './useFocus.ts'

type Props = {
  draft: Draft
  explained: boolean
  onExplained: () => void
  /** Writes a kept change if the paragraph still reads `before`. */
  onKeep: (paragraphId: string, before: string, after: string) => void
  onExit: () => void
  onOpenSettings: () => void
  /** While Settings is open, Escape belongs to it. */
  settingsOpen: boolean
}

export function HandsMode({ draft, explained, onExplained, onKeep, onExit, onOpenSettings, settingsOpen }: Props) {
  const settingsOpenRef = useRef(settingsOpen)
  settingsOpenRef.current = settingsOpen
  const [stage, dispatch] = useReducer(sessionFlow, explained, initialSession)
  const textRef = useRef<HTMLDivElement>(null)
  const dotRef = useRef<HTMLDivElement>(null)
  const draftRef = useRef(draft)
  draftRef.current = draft

  const {
    focus, focusRef, openFocus, previewOption, keepOption, leave, abortRequest, keepLength,
    knobRef, grabbed, grabKnob, moveKnob, releaseKnob,
  } = useFocus(draftRef, onKeep)
  const options = useOptionTargets(focus, focusRef, previewOption)
  const browse = useBrowse(draft.paragraphs, stage === 'write' && !focus, textRef)
  const browseKind = browse.level

  const handle = (ev: HandsEvent) => {
    if (stage !== 'write') return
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
        else onExit()
        return
    }
  }
  const handlePoint = (event: HandPoint | null, filled: boolean, twoHands: boolean) => {
    if (stage !== 'write') return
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
    enabled: stage === 'write', onHand: handle, onPoint: handlePoint, focusRef,
  })

  useEffect(() => abortRequest, [abortRequest])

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
  }, [focusRef, leave, onExit])

  const recording = useDevHandsRecording(settingsOpenRef)

  // ---- render ---------------------------------------------------------------
  const paragraphs = draft.paragraphs
  const previewText = focus ? previewFor(focus, focus.sel) : null
  const texts = paragraphs.map((p) => (focus && p.id === focus.unit.pid ? previewText! : p.text))
  const total = scriptSeconds(texts, draft.wpm)

  return (
    <div className="hm" role="dialog" aria-label="Write with hands">
      <video ref={videoRef} className="hm-video" muted playsInline />
      <div className="hm-wash" />
      <canvas ref={canvasRef} className="hm-canvas" />

      <TopBar
        focus={focus}
        browseKind={browseKind}
        total={total}
        goalSeconds={draft.goalSeconds}
        onOpenSettings={onOpenSettings}
        onExit={onExit}
      />

      {stage === 'explain' ? (
        <div className="hm-explain">
          <b>Edit with your hands</b>
          <p>Your camera turns on so this page can follow your hands. Video is processed in this browser and never uploaded or saved.</p>
          <div className="hm-actions">
            <button
              className="hm-btn primary"
              onClick={() => {
                onExplained()
                dispatch({ type: 'consent' })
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
          {!focus && <LevelIndicator level={browseKind} />}
          <div key={focus ? 'options' : 'browse'} ref={textRef}
            className={`hm-text ${focus ? `hm-focus-${focus.unit.kind} hm-focus-${focus.status}` : 'hm-browse'}`}>
            {focus ? (
              <FocusText focus={focus} text={previewText!} />
            ) : (
              <BrowseText paragraphs={paragraphs} segments={browse.segments} level={browseKind} picked={browse.picked} />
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

          {focus && (
            <FocusOptions focus={focus} targets={options.registry} keep={keepOption} leave={leave}
              retry={() => openFocus(focus.unit)} wpm={draft.wpm} knobRef={knobRef} grabbed={grabbed} />
          )}
          <PointerDot ref={dotRef} inactive={focus?.status === 'loading'} />
          <Legend focus={focus} browseKind={browseKind} grabbed={grabbed} />
        </>
      )}
      {import.meta.env.DEV && recording && <div className="hm-rec">Recording hands. Press R again to save.</div>}
    </div>
  )
}
