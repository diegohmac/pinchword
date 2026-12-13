import { useCallback, useEffect, useRef, useState } from 'react'
import recording from './gestures.wav?url'

const KEY = 'pinchword:gesture-sounds'

function initialSounds() {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

// The demo's open, keep and four rising ticks share one recording. Each slot
// includes the tail of the click and silence before the next one.
const SLOT = 0.18
type Cue = 'open' | 'keep' | number
type Player = { context: AudioContext; buffer: AudioBuffer }

async function playCue(ready: Promise<Player | null>, cue: Cue) {
  const started = performance.now()
  const player = await ready
  if (!player) return
  const { context, buffer } = player
  if (context.state === 'suspended') await context.resume()
  // Avoid a burst of old clicks if the output device took time to wake up.
  if (context.state !== 'running' || performance.now() - started > 150) return
  const source = context.createBufferSource()
  source.buffer = buffer
  const slot = cue === 'open' ? 0 : cue === 'keep' ? 1 : 2 + Math.max(0, Math.min(3, cue))
  // For longer lists, extend the pitch range beyond the four recorded ticks.
  if (typeof cue === 'number') source.detune.value = (cue - (slot - 2)) * 150
  source.connect(context.destination)
  source.start(0, slot * SLOT, SLOT)
}

export function useGestureSounds(cameraOn: boolean) {
  const [enabled, setEnabled] = useState(initialSounds)
  const player = useRef<Promise<Player | null> | null>(null)

  useEffect(() => {
    if (!cameraOn || !enabled) return
    const cancel = new AbortController()
    let context: AudioContext | undefined
    async function prepare() {
      const response = await fetch(recording, { signal: cancel.signal })
      const bytes = await response.arrayBuffer()
      if (cancel.signal.aborted) return null
      context = new AudioContext()
      const buffer = await context.decodeAudioData(bytes)
      return cancel.signal.aborted ? null : { context, buffer }
    }
    // Audio is optional. Editing still works without an output device.
    player.current = prepare().catch(() => null)
    return () => {
      cancel.abort()
      player.current = null
      void context?.close().catch(() => {})
    }
  }, [cameraOn, enabled])

  const play = useCallback((cue: Cue) => {
    if (player.current) void playCue(player.current, cue).catch(() => {})
  }, [])

  function toggle() {
    setEnabled(!enabled)
    try {
      localStorage.setItem(KEY, enabled ? 'off' : 'on')
    } catch {
      // The preference still applies for this session.
    }
  }
  return { enabled, toggle, play }
}
