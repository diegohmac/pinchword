import { useCallback, useEffect, useRef, useState } from 'react'
import type { HandFrame } from '../camera/gestures.ts'
import { startTracker, type TrackerStatus } from '../camera/handTracker.ts'
import { logDevHandsFrame, useDevTracking, type DevPointEvent } from './devHooks.ts'
import { drawOverlay } from './overlay.ts'
import { HandPointer, type HandPoint } from './pointer.ts'
import { HandsRecognizer, type HandsEvent } from './recognizer.ts'

/** Whether the tracker found a hand since the camera turned on. `missing` is after five seconds without one. */
export type HandSeen = 'waiting' | 'missing' | 'seen'

type CameraInputs = {
  enabled: boolean
  onHand: (event: HandsEvent) => void
  onPoint: (point: HandPoint | null, filled: boolean) => void
}

export function useHandsCamera({ enabled, onHand, onPoint }: CameraInputs) {
  const [cam, setCam] = useState<TrackerStatus>('starting')
  const [hand, setHand] = useState<HandSeen>('waiting')
  const [attempt, setAttempt] = useState(0)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const recognizer = useRef(new HandsRecognizer())
  const pointer = useRef(new HandPointer())
  const hookDriven = useRef({ hands: false, point: false })
  const handleHand = useRef(onHand)
  const handlePoint = useRef(onPoint)
  handleHand.current = onHand
  handlePoint.current = onPoint

  const recognize = useCallback((frame: HandFrame, drivePointer: boolean) => {
    const points = drivePointer ? pointer.current.update(frame) : []
    // Gestures go before the pointer, so a click acts on the pick held while the fingers closed.
    const gestures = recognizer.current
    for (const event of gestures.update(frame, drivePointer ? pointer.current.pointingHand : undefined)) {
      handleHand.current(event)
    }
    for (const event of points) {
      if (event.type === 'lost') handlePoint.current(null, false)
      else {
        handlePoint.current({
          ...event, x: event.x * window.innerWidth, y: event.y * window.innerHeight,
          pinching: event.pinching || gestures.pointingPinchActive,
        }, gestures.pointingPinch)
      }
    }
  }, [])

  const paintHands = useCallback((frame: HandFrame) => {
    if (frame.hands.length) setHand('seen')
    drawOverlay(frame, canvasRef, videoRef)
  }, [])

  const reset = useCallback(() => {
    recognizer.current.reset()
    pointer.current.reset()
  }, [])

  const devFrames = useCallback((frames: HandFrame[]) => {
    if (!hookDriven.current.hands) {
      reset()
      if (!hookDriven.current.point) handlePoint.current(null, false)
    }
    hookDriven.current.hands = true
    for (const frame of frames) recognize(frame, true)
    const last = frames.at(-1)
    if (last) paintHands(last)
  }, [paintHands, recognize, reset])

  const devPoint = useCallback((event: DevPointEvent) => {
    hookDriven.current.point = true
    if ('type' in event) handlePoint.current(null, false)
    else {
      const { shape = null, pinching = false, pinch = pinching ? 1 : 0, fist = false, open = shape !== null } = event
      handlePoint.current({ ...event, shape, pinching, pinch, fist, open, t: performance.now() }, pinching)
    }
  }, [])
  useDevTracking(handleHand, devFrames, devPoint)

  const onFrame = useCallback((frame: HandFrame) => {
    logDevHandsFrame(frame)
    if (!hookDriven.current.hands) {
      recognize(frame, !hookDriven.current.point)
      paintHands(frame)
    }
  }, [paintHands, recognize])

  useEffect(() => {
    const video = videoRef.current
    if (!enabled || !video) return
    const ac = new AbortController()
    setHand('waiting')
    let handsTimer: number | undefined
    void startTracker(video, {
      onFrame,
      onStatus: (status) => {
        if (ac.signal.aborted) return
        if (status === 'on') handsTimer = window.setTimeout(() => setHand((now) => (now === 'seen' ? now : 'missing')), 5000)
        setCam(status)
      },
    }, ac.signal)
    return () => {
      ac.abort()
      window.clearTimeout(handsTimer)
      reset()
    }
  }, [enabled, attempt, onFrame, reset])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  return { cam, hand, retry, videoRef, canvasRef }
}
