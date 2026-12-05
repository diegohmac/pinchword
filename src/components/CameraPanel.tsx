import type { RefObject } from 'react'

export type CameraMode = 'off' | 'explain' | 'starting' | 'on' | 'blocked' | 'error'
export type GestureHint = 'point' | 'span' | 'slide' | 'fist' | 'palm' | 'thumbsDown' | null

type Props = {
  mode: CameraMode
  hint: GestureHint
  noHandsYet: boolean
  videoRef: RefObject<HTMLVideoElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  onTurnOn: () => void
  onNotNow: () => void
  onTurnOff: () => void
}

const GESTURES: { key: Exclude<GestureHint, null>; icon: string; text: string }[] = [
  { key: 'point', icon: '☝', text: 'Point to move between paragraphs' },
  {
    key: 'span',
    icon: '↔',
    text: 'Raise both hands, then bring them closer to shorten or apart to lengthen. Keep going past the original to switch.',
  },
  { key: 'slide', icon: '☝', text: 'Once versions show, slide one pointing hand left or right to change the version' },
  { key: 'fist', icon: '✊', text: 'Close one hand to keep the version' },
  { key: 'palm', icon: '✋', text: 'Hold up an open hand to cancel' },
  { key: 'thumbsDown', icon: '👎', text: 'Thumbs down to undo the last version you kept' },
]

export function CameraPanel({ mode, hint, noHandsYet, videoRef, canvasRef, onTurnOn, onNotNow, onTurnOff }: Props) {
  if (mode === 'off') return null
  if (mode === 'explain') {
    return (
      <div className="camcards" style={{ paddingTop: 14 }}>
        <div className="state" style={{ marginTop: 0 }}>
          <b>Edit with your hands</b>
          <br />
          Your camera turns on so this page can follow your hand poses. Video is processed in this browser and never uploaded or saved.
          <div className="actions">
            <button className="btn primary" onClick={onTurnOn}>
              Turn on camera
            </button>
            <button className="btn" onClick={onNotNow}>
              Not now
            </button>
          </div>
        </div>
      </div>
    )
  }
  return (
    <>
      <div className="cam">
        <div className="vid">
          <video ref={videoRef} muted playsInline />
          <canvas ref={canvasRef} />
          {mode === 'on' && <span className="rec">Video stays on this device</span>}
        </div>
        <div>
          <ul className="gest">
            {GESTURES.map((g) => (
              <li key={g.key} className={hint === g.key ? 'now' : ''}>
                <span className="ic">{g.icon}</span>
                <span>{g.text}</span>
              </li>
            ))}
          </ul>
          <p className="note">Keyboard and mouse still work while the camera is on.</p>
        </div>
      </div>
      {(mode === 'blocked' || mode === 'error' || (mode === 'on' && noHandsYet)) && (
        <div className="camcards">
          <div className="state" style={{ marginTop: 0 }} role="status">
            {mode === 'blocked'
              ? 'Camera access is blocked. Allow it in your browser’s site settings, then turn on the camera again. '
              : mode === 'error'
                ? 'Couldn’t start hand tracking. Turn the camera off and on to try again. '
                : 'Can’t see your hands. Move into better light or step back a little. '}
            <button className="link" onClick={onTurnOff}>
              Turn off camera
            </button>
          </div>
        </div>
      )}
    </>
  )
}
