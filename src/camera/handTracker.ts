// Runs MediaPipe Hand Landmarker on the webcam, entirely in this browser.
// The model and WebAssembly are served from this app (see scripts/fetch-model.mjs);
// frames and landmarks never leave the page.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import type { Hand, HandFrame } from './gestures.ts'

export type TrackerStatus = 'starting' | 'on' | 'blocked' | 'error'

export type Tracker = { stop: () => void }

type Callbacks = {
  onFrame: (frame: HandFrame) => void
  onStatus: (status: TrackerStatus, detail?: string) => void
}

let landmarkerPromise: Promise<HandLandmarker> | null = null
function getLandmarker(): Promise<HandLandmarker> {
  landmarkerPromise ??= (async () => {
    const fileset = await FilesetResolver.forVisionTasks('/mediapipe-wasm')
    const options = (delegate: 'GPU' | 'CPU') => ({
      baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
      runningMode: 'VIDEO' as const,
      numHands: 2,
    })
    try {
      return await HandLandmarker.createFromOptions(fileset, options('GPU'))
    } catch {
      return await HandLandmarker.createFromOptions(fileset, options('CPU'))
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
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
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
    landmarker = await getLandmarker()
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
    const hands: Hand[] = result.landmarks.map((lms, i) => ({
      // Mirror once here so x grows to the writer's right, matching the mirrored preview.
      landmarks: lms.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })),
      handedness: (result.handedness[i]?.[0]?.categoryName === 'Left' ? 'Left' : 'Right') as Hand['handedness'],
      score: result.handedness[i]?.[0]?.score ?? 0,
    }))
    cb.onFrame({ t, hands })
  }
  raf = requestAnimationFrame(loop)
  return { stop }
}

const BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
]

/** Draws hand skeletons (already mirrored coordinates) over the preview. */
export function drawHands(canvas: HTMLCanvasElement, hands: Hand[], color: string) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = (canvas.width = canvas.clientWidth * devicePixelRatio)
  const h = (canvas.height = canvas.clientHeight * devicePixelRatio)
  ctx.clearRect(0, 0, w, h)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 2 * devicePixelRatio
  for (const hand of hands) {
    const pts = hand.landmarks
    ctx.beginPath()
    for (const [a, b] of BONES) {
      const pa = pts[a]
      const pb = pts[b]
      if (!pa || !pb) continue
      ctx.moveTo(pa.x * w, pa.y * h)
      ctx.lineTo(pb.x * w, pb.y * h)
    }
    ctx.stroke()
    const tip = pts[8]
    if (tip) {
      ctx.beginPath()
      ctx.arc(tip.x * w, tip.y * h, 4 * devicePixelRatio, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  if (hands.length === 2) {
    const a = hands[0]!.landmarks[8]
    const b = hands[1]!.landmarks[8]
    if (a && b) {
      ctx.setLineDash([4 * devicePixelRatio, 4 * devicePixelRatio])
      ctx.beginPath()
      ctx.moveTo(a.x * w, a.y * h)
      ctx.lineTo(b.x * w, b.y * h)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }
}
