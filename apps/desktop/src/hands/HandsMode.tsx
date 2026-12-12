import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { paragraphsOf, wordCount, type Draft } from '../lib/doc.ts'
import { openInstallPage, type Installed } from '../lib/api.ts'
import type { Cli } from '../lib/engines.ts'
import { EXAMPLE } from '../lib/example.ts'
import { areaOf, edgeAt, edgeSize, useEdgeScroll } from './edgeScroll.ts'
import { EditText, type Caret } from './EditText.tsx'
import { useDevHandsRecording } from './devHooks.ts'
import { previewFor } from './focusModel.ts'
import { FocusOptions, useOptionDial } from './FocusOptions.tsx'
import { FocusText } from './FocusText.tsx'
import { HandBox } from './HandBox.tsx'
import { Legend, ModeLabel, SettingsLegend } from './Legend.tsx'
import type { HandPoint } from './pointer.ts'
import { PointerDot } from './PointerDot.tsx'
import type { HandsEvent } from './recognizer.ts'
import { initialCamera, rememberCameraOn, type Camera } from './sessionFlow.ts'
import { TextEdges } from './TextEdges.tsx'
import { TopBar } from './TopBar.tsx'
import { useBrowse } from './useBrowse.ts'
import { useButtons } from './useButtons.ts'
import { useHandsCamera } from './useHandsCamera.ts'
import { useFocus } from './useFocus.ts'

type Props = {
  draft: Draft
  provider: Cli
  /** Which CLIs this computer has, or null when that isn't known. */
  installed: Installed | null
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
export function HandsMode({ draft, provider, installed, onChange, onKeep, onOpenSettings, onCloseSettings, settingsOpen, children }: Props) {
  const settingsOpenRef = useRef(settingsOpen)
  settingsOpenRef.current = settingsOpen
  const [camera, setCamera] = useState<Camera>(() => initialCamera())
  // Without a CLI the hands can't open anything, so the card about installing one comes before the camera's.
  const [installLater, setInstallLater] = useState(false)
  const needsCli = installed !== null && !installed.claude && !installed.codex && !installLater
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
  const settingsPanel = () => screenRef.current?.querySelector<HTMLElement>('.settings-panel') ?? null
  const edges = useEdgeScroll()

  /** Whether the hand is in an edge of what it can scroll: Settings while open, otherwise the text while browsing. */
  const pointAtEdge = (event: HandPoint, panel: HTMLElement | null): boolean => {
    const scroller = panel ?? (focusRef.current ? null : textRef.current)
    let hit = scroller && !event.pinching ? edgeAt(areaOf(scroller), event, edgeSize(window.innerHeight), !panel) : null
    // Past the text's border, the top bar's buttons come first.
    if (hit && !panel) {
      const { top, bottom } = scroller!.getBoundingClientRect()
      if ((event.y < top || event.y > bottom) && buttons.point(event, screenRef.current ?? document)) hit = null
    }
    return edges.point(scroller, hit)
  }

  const handle = (ev: HandsEvent) => {
    if (!cameraOn) return
    const f = focusRef.current
    switch (ev.type) {
      // A pinch that travels isn't a click, and does nothing else.
      case 'pinchDragStart':
      case 'pinchDragMove':
      case 'pinchDragEnd':
        return
      case 'pinchTap': {
        // Only the pointing hand clicks, so the other hand can talk freely.
        if (!ev.pointing) return
        if (f && ev.gathered && options.steppedSince(ev.downAt)) return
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
      edges.stop()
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
    if (turned !== null) {
      edges.stop()
      // Until it turns, this can still be the start of a pinch, so the button under the hand stays lit.
      if (options.steppedSince(event.t)) buttons.lost()
      return
    }
    // Nothing in an edge lights up, so pinching there opens and presses nothing.
    if (pointAtEdge(event, panel)) {
      buttons.lost()
      browse.clear()
      return
    }
    const onButton = buttons.point(event, panel ?? screenRef.current ?? document)
    if (panel || focusRef.current) return
    if (!onButton) browse.point(event)
    // Only what's lit can open, so the text lets go while the hand is on a button.
    else if (!event.pinching) browse.lost()
  }
  const { cam, hand, retry, videoRef, canvasRef } = useHandsCamera({ enabled: cameraOn, onHand: handle, onPoint: handlePoint })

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

  const fillExample = () => {
    onChange(EXAMPLE)
    // The button goes away, so the cursor goes back to the text.
    textRef.current?.querySelector('textarea')?.focus({ preventScroll: true })
  }

  // ---- render ---------------------------------------------------------------
  const setup = needsCli || camera === 'card'
  const previewText = focus ? previewFor(focus, focus.sel) : null
  const words = wordCount(focus ? paragraphs.map((p) => (p.id === focus.unit.pid ? previewText! : p.text)).join('\n\n') : draft.text)

  return (
    <main className="hm" ref={screenRef}>
      <TopBar
        cameraOn={cameraOn}
        cameraBroken={cam === 'blocked' || cam === 'error'}
        words={words}
        text={draft.text}
        onTurnOnCamera={camera === 'off' ? turnOnCamera : null}
        onOpenSettings={onOpenSettings}
      />

      <div className="hm-workspace">
        <div className="hm-page">
          <div ref={textRef} className="hm-text">
            {focus ? (
              <FocusText focus={focus} text={draft.text} paragraphs={paragraphs}>
                <FocusOptions focus={focus} keep={keepOption} preview={options.mousePreview}
                  retry={() => openFocus(focus.unit)} leave={leave} />
              </FocusText>
            ) : (
              <>
                <EditText text={draft.text} paragraphs={paragraphs} segments={browse.segments} level={browseKind}
                  picked={browse.picked} onChange={onChange} caretRef={caretRef} />
                {!draft.text.trim() && <button className="hm-chip hm-example" onClick={fillExample}>Try an example</button>}
              </>
            )}
          </div>

          {cameraOn && !focus && <TextEdges textRef={textRef} content={draft.text}
            lit={edges.lit?.element === textRef.current ? edges.lit.edge : null} />}
        </div>

        <aside className={setup ? 'hm-side hm-setup' : 'hm-side'} hidden={!cameraOn && !setup}>
          {needsCli && (
            <div className="hm-explain" role="region" aria-label="Install Claude Code or Codex">
              <b>Install Claude Code or Codex</b>
              <p>Pinchword writes its versions with Claude Code or Codex, through your own account. Neither is on this computer yet.</p>
              <p>Install one and sign in once in a terminal. Pinchword finds it when you come back.</p>
              <div className="hm-actions">
                <button className="hm-btn primary" onClick={() => openInstallPage('claude')}>Get Claude Code</button>
                <button className="hm-btn" onClick={() => openInstallPage('codex')}>Get Codex</button>
                <button className="hm-btn" onClick={() => setInstallLater(true)}>Not now</button>
              </div>
            </div>
          )}
          {camera === 'card' && !needsCli && (
            <div className="hm-explain" role="region" aria-label="Edit with your hands">
              <b>Edit with your hands</b>
              <p>Your camera turns on so Pinchword can follow your hands. Video never leaves this computer.</p>
              <p>When you open a word, sentence or paragraph, your text goes to {provider === 'claude' ? 'Claude' : 'Codex'} to write the versions.</p>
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
          <HandBox on={cameraOn} cam={cam} hand={hand} videoRef={videoRef} canvasRef={canvasRef} retry={retry} />
          {cameraOn && (
            <div className="hm-guidance">
              <ModeLabel focus={focus} browseKind={browseKind} />
              {!settingsOpen && <Legend focus={focus} browseKind={browseKind} grabbed={options.grabbed} />}
            </div>
          )}
        </aside>

        {settingsOpen && (
          <div className="hm-settings">
            {children}
            {cameraOn && <SettingsLegend />}
          </div>
        )}
      </div>
      {cameraOn && <PointerDot ref={dotRef} />}
      {import.meta.env.DEV && recording && <div className="hm-rec">Recording hands. Press R again to save.</div>}
    </main>
  )
}
