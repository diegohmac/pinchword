// The model and WebAssembly are served locally. Frames and landmarks stay in the browser.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import type { Hand, HandFrame } from './gestures.ts'

type Delegate = 'GPU' | 'CPU'

export type TrackerStatus = 'starting' | 'on' | 'blocked' | 'error'

export type Tracker = { stop: () => void }

type Callbacks = {
  onFrame: (frame: HandFrame) => void
  onStatus: (status: TrackerStatus, detail?: string) => void
}

export const CAMERA_WIDTH = 640
export const CAMERA_HEIGHT = 480
/** Target for the 95th percentile of detection time. */
export const FRAME_BUDGET_MS = 28

let landmarkerPromise: Promise<{ landmarker: HandLandmarker; delegate: Delegate }> | null = null
function getLandmarker() {
  landmarkerPromise ??= (async () => {
    const fileset = await FilesetResolver.forVisionTasks('/mediapipe-wasm')
    const create = async (delegate: Delegate) => ({
      landmarker: await HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
        runningMode: 'VIDEO',
        numHands: 2,
      }),
      delegate,
    })
    try {
      return await create('GPU')
    } catch {
      return await create('CPU')
    }
  })().catch((e) => {
    landmarkerPromise = null
    throw e
  })
  return landmarkerPromise
}

export async function startTracker(video: HTMLVideoElement, cb: Callbacks, signal: AbortSignal): Promise<Tracker> {
  let stopped = false
  let stream: MediaStream | null = null
  let raf = 0
  const stop = () => {
    stopped = true
    cancelAnimationFrame(raf)
    stream?.getTracks().forEach((t) => t.stop())
    video.srcObject = null
  }
  // Turning the camera off during startup stops it at once, even mid permission prompt or model load.
  signal.addEventListener('abort', stop, { once: true })
  if (signal.aborted) return { stop }

  cb.onStatus('starting')
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: CAMERA_WIDTH }, height: { ideal: CAMERA_HEIGHT }, facingMode: 'user' },
      audio: false,
    })
  } catch (e) {
    const name = e instanceof DOMException ? e.name : ''
    cb.onStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'blocked' : 'error', String(e))
    return { stop }
  }
  if (stopped) {
    stream.getTracks().forEach((t) => t.stop())
    return { stop }
  }
  video.srcObject = stream
  video.muted = true
  video.playsInline = true
  await video.play().catch(() => {})

  let landmarker: HandLandmarker
  try {
    const hands = await getLandmarker()
    landmarker = hands.landmarker
    if (import.meta.env.DEV) devStats?.start(hands.delegate)
  } catch (e) {
    stop()
    cb.onStatus('error', String(e))
    return { stop }
  }
  if (stopped) return { stop }
  cb.onStatus('on')

  let lastVideoTime = -1
  const loop = () => {
    if (stopped) return
    raf = requestAnimationFrame(loop)
    if (video.readyState < 2 || video.currentTime === lastVideoTime) return
    lastVideoTime = video.currentTime
    const t = performance.now()
    const result = landmarker.detectForVideo(video, t)
    const handMs = performance.now() - t
    const hands: Hand[] = result.landmarks.map((lms, i) => ({
      // Mirror once here so x grows to the writer's right, matching the mirrored preview.
      landmarks: lms.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })),
      handedness: (result.handedness[i]?.[0]?.categoryName === 'Left' ? 'Left' : 'Right') as Hand['handedness'],
      score: result.handedness[i]?.[0]?.score ?? 0,
    }))
    cb.onFrame({ t, hands })

    if (import.meta.env.DEV) devStats?.frame(t, handMs, video)
  }
  raf = requestAnimationFrame(loop)
  return { stop }
}

// ---- dev only: frame timing, read as window.__trackerStats ---------------------------------

const STATS_WINDOW = 300

class Rolling {
  private xs: number[] = []
  push(x: number) {
    this.xs.push(x)
    if (this.xs.length > STATS_WINDOW) this.xs.shift()
  }
  summary() {
    const n = this.xs.length
    if (!n) return { n, mean: null, p95: null }
    const sorted = [...this.xs].sort((a, b) => a - b)
    const round = (x: number) => Math.round(x * 10) / 10
    return { n, mean: round(this.xs.reduce((a, b) => a + b, 0) / n), p95: round(sorted[Math.min(n - 1, Math.floor(n * 0.95))]!) }
  }
}

function createDevStats() {
  let s = fresh('GPU')
  let lastHand = -1
  let size = ''
  function fresh(handDelegate: Delegate) {
    return {
      handDelegate,
      handMs: new Rolling(),
      handIntervalMs: new Rolling(),
    }
  }
  const fps = (interval: number | null) => (interval ? Math.round((1000 / interval) * 10) / 10 : null)
  const snapshot = () => {
    const handInterval = s.handIntervalMs.summary()
    return {
      handDelegate: s.handDelegate,
      camera: size,
      frameBudgetMs: FRAME_BUDGET_MS,
      handMs: s.handMs.summary(),
      handIntervalMs: handInterval,
      handFps: fps(handInterval.mean),
    }
  }
  return {
    start(handDelegate: Delegate) {
      s = fresh(handDelegate)
      lastHand = -1
      Object.defineProperty(window, '__trackerStats', { configurable: true, get: snapshot })
    },
    frame(t: number, handMs: number, video: HTMLVideoElement) {
      size = `${video.videoWidth}x${video.videoHeight}`
      s.handMs.push(handMs)
      if (lastHand >= 0) s.handIntervalMs.push(t - lastHand)
      lastHand = t
    },
  }
}

const devStats = import.meta.env.DEV ? createDevStats() : null
