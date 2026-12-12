import { useEffect, useState, type RefObject } from 'react'
import type { HandFrame } from '../camera/gestures.ts'
import type { HandPoint, Point } from './pointer.ts'
import type { HandsEvent } from './recognizer.ts'

export type DevPointEvent = (Point & Partial<Pick<HandPoint, 'shape' | 'pinching' | 'pinch' | 'fist' | 'open'>>) | { type: 'lost' }

type DevWindow = {
  __handsEvent?: (ev: HandsEvent) => void
  __handsFrames?: (frames: HandFrame[]) => void
  __pointEvent?: (ev: DevPointEvent) => void
  __handsLog?: HandFrame[]
}

// Lets the end to end tests drive gestures without a real hand. Dev server only.
export function useDevTracking(
  handleRef: RefObject<(ev: HandsEvent) => void>,
  frames: (frames: HandFrame[]) => void,
  point: (ev: DevPointEvent) => void,
) {
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as DevWindow
    w.__handsEvent = (ev) => handleRef.current(ev)
    w.__handsFrames = frames
    w.__pointEvent = point
    return () => {
      delete w.__handsEvent
      delete w.__handsFrames
      delete w.__pointEvent
    }
  }, [handleRef, frames, point])
}

export function logDevHandsFrame(frame: HandFrame) {
  if (import.meta.env.DEV) (window as unknown as DevWindow).__handsLog?.push(frame)
}

// Dev server only: R records landmarks and R again saves them to a JSON file.
export function useDevHandsRecording(settingsOpenRef: RefObject<boolean>) {
  const [recording, setRecording] = useState(false)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as DevWindow
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'r' || e.metaKey || e.ctrlKey || settingsOpenRef.current) return
      if (!w.__handsLog) {
        w.__handsLog = []
        setRecording(true)
        return
      }
      const blob = new Blob([JSON.stringify(w.__handsLog)], { type: 'application/json' })
      delete w.__handsLog
      setRecording(false)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `hands-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      delete w.__handsLog
    }
  }, [settingsOpenRef])

  return recording
}
