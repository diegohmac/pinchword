import { useEffect, useState } from 'react'
import { applyUpdate, fetchUpdate, type UpdateOffer } from '../lib/api.ts'
import { Icon } from './Icon.tsx'

/** How often the page asks the app whether it found a new version. The app itself checks every 4 hours. */
const UPDATE_POLL_MS = 60_000

const logo = new URL('../../electron/icon.svg', import.meta.url).href

type TopBarProps = {
  /** Whether the camera is following the hands, so browsing is on. */
  cameraOn: boolean
  /** The camera was turned on but can't run. The hand panel says why. */
  cameraBroken: boolean
  words: number
  text: string
  /** Shown after the camera card was put off with Not now. */
  onTurnOnCamera: (() => void) | null
  onOpenSettings: () => void
  soundsOn: boolean
  onToggleSounds: () => void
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
  return (
    <button className="hm-exit primary" onClick={() => void copy()} aria-live="polite">
      <Icon name="copy" />{said ?? 'Copy text'}
    </button>
  )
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

export function TopBar({ cameraOn, cameraBroken, words, text, onTurnOnCamera, onOpenSettings, soundsOn, onToggleSounds }: TopBarProps) {
  const soundLabel = soundsOn ? 'Mute gesture sounds' : 'Turn on gesture sounds'
  return (
    <header className="hm-top">
      <div className="hm-brand"><img src={logo} alt="" />Pinchword</div>
      <div className="hm-right">
        <span className="hm-count">{words === 1 ? '1 word' : `${words} words`}</span>
        <UpdateButton />
        {cameraOn && !cameraBroken && <span className="hm-camera-on">Camera on</span>}
        {onTurnOnCamera && (
          <button className="hm-exit" onClick={onTurnOnCamera}>
            Turn on camera
          </button>
        )}
        <button className="hm-exit hm-sound" onClick={onToggleSounds} aria-label={soundLabel} title={soundLabel}>
          <Icon name={soundsOn ? 'sound' : 'muted'} />
        </button>
        <button className="hm-exit" onClick={onOpenSettings}>
          <Icon name="settings" />Settings
        </button>
        <CopyText text={text} />
      </div>
    </header>
  )
}
