import { useEffect, useState } from 'react'
import { applyUpdate, fetchUpdate, type UpdateOffer } from '../lib/api.ts'
import { TONE_LABELS, type Focus, type Kind } from './focusModel.ts'

/** How often the page asks the app whether it found a new version. The app itself checks every 4 hours. */
const UPDATE_POLL_MS = 60_000

const UNIT_PLURAL: Record<Kind, string> = { word: 'words', sentence: 'sentences', paragraph: 'paragraphs' }

type TopBarProps = {
  focus: Focus | null
  browseKind: Kind
  /** Whether the camera is following the hands, so browsing is on. */
  cameraOn: boolean
  /** The camera was turned on but can't run. The corner says why. */
  cameraBroken: boolean
  words: number
  text: string
  /** Shown after the camera card was put off with Not now. */
  onTurnOnCamera: (() => void) | null
  onOpenSettings: () => void
}

/** Copies the whole text, then says how that went for two seconds. */
function CopyText({ text }: { text: string }) {
  const [said, setSaid] = useState<string | null>(null)
  useEffect(() => {
    if (!said) return
    const t = window.setTimeout(() => setSaid(null), 2000)
    return () => window.clearTimeout(t)
  }, [said])
  const copy = () => navigator.clipboard.writeText(text).then(() => setSaid('Copied'), () => setSaid('Couldn’t copy'))
  return <button className="hm-exit" onClick={() => void copy()} aria-live="polite">{said ?? 'Copy text'}</button>
}

/** Shows once the app has a new version: restart into it, or get it from the website. */
function UpdateButton() {
  const [offer, setOffer] = useState<UpdateOffer | null>(null)
  useEffect(() => {
    let live = true
    const ask = () => void fetchUpdate().then((found) => live && setOffer(found))
    ask()
    const timer = window.setInterval(ask, UPDATE_POLL_MS)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [])
  if (!offer) return null
  return (
    <button className="hm-exit hm-update" onClick={() => void applyUpdate()}>
      {offer.action === 'restart' ? 'Restart to update' : 'Get the new version'}
    </button>
  )
}

export function TopBar({ focus, browseKind, cameraOn, cameraBroken, words, text, onTurnOnCamera, onOpenSettings }: TopBarProps) {
  const label = (() => {
    if (!focus) return <b>{cameraOn ? `Browsing ${UNIT_PLURAL[browseKind]}` : 'Pinchword'}</b>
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

  return (
    <div className="hm-top">
      <div className="hm-label">{label}</div>
      <div className="hm-right">
        <span>{words === 1 ? '1 word' : `${words} words`}</span>
        <UpdateButton />
        {cameraOn && !cameraBroken && <span className="hm-camera-on">Camera on</span>}
        {onTurnOnCamera && (
          <button className="hm-exit" onClick={onTurnOnCamera}>
            Turn on camera
          </button>
        )}
        <button className="hm-exit" onClick={onOpenSettings}>
          Settings
        </button>
        <CopyText text={text} />
      </div>
    </div>
  )
}
