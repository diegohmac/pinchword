// The corner that's about the writer's hand: the hand as the tracker sees it, what to do while there's none,
// and what went wrong with the camera. Nothing about the camera ever shows in the writing area.
import type { RefObject } from 'react'
import type { TrackerStatus } from '../camera/handTracker.ts'
import { BONES, TIPS } from './overlay.ts'
import type { HandSeen } from './useHandsCamera.ts'

type Props = {
  on: boolean
  cam: TrackerStatus
  hand: HandSeen
  videoRef: RefObject<HTMLVideoElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  retry: () => void
}

/** An open hand, as the tracker would draw it: the same points in the same order. */
const OPEN_HAND: [number, number][] = [
  [60, 92], [44, 84], [33, 72], [25, 61], [18, 52], [46, 54], [41, 38], [38, 26], [36, 15], [59, 51], [58, 32],
  [57, 19], [57, 7], [71, 54], [74, 37], [76, 25], [77, 14], [82, 61], [88, 48], [92, 39], [95, 30],
]

const ALLOW_CAMERA = /Mac/.test(navigator.userAgent)
  ? 'Allow it in System Settings, Privacy & Security, Camera. Then open Pinchword again.'
  : 'Let desktop apps use it in Settings, Privacy & security, Camera. Then open Pinchword again.'

export function HandBox({ on, cam, hand, videoRef, canvasRef, retry }: Props) {
  const broken = cam === 'blocked' || cam === 'error'
  return (
    <>
      {/* The video has to stay in the page to feed the tracker, also while a problem shows instead. */}
      <div className="hm-peek" hidden={!on || broken}>
        <video ref={videoRef} className="hm-video" muted playsInline aria-hidden="true" />
        <canvas ref={canvasRef} className="hm-canvas" aria-hidden="true" />
        {hand !== 'seen' && (
          <>
            <svg className="hm-ghost" viewBox="0 0 113 98" aria-hidden="true">
              {BONES.map(([a, b]) => <path key={`${a} ${b}`} d={`M${OPEN_HAND[a]}L${OPEN_HAND[b]}`} />)}
              {[...TIPS, 8].map((i) => <circle key={i} cx={OPEN_HAND[i]![0]} cy={OPEN_HAND[i]![1]} r={i === 8 ? 3.4 : 1.9} />)}
            </svg>
            <p role="status">
              {hand === 'waiting' ? 'Raise a hand' : <>Can’t find your hand<small>Try more light, or step back</small></>}
            </p>
          </>
        )}
      </div>
      {on && broken && (
        <div className="hm-explain hm-problem" role="alert">
          <b>{cam === 'blocked' ? 'Pinchword can’t use your camera' : 'Couldn’t start hand tracking'}</b>
          {cam === 'blocked' ? <p>{ALLOW_CAMERA}</p> : (
            <div className="hm-actions">
              <button className="hm-btn primary" onClick={retry}>Try again</button>
            </div>
          )}
        </div>
      )}
    </>
  )
}
