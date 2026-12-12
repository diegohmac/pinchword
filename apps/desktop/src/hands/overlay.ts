import type { RefObject } from 'react'
import type { HandFrame } from '../camera/gestures.ts'

/** Which of the tracker's 21 points are joined. */
export const BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
]

/** The tips of every finger but the index, which gets a larger dot. */
export const TIPS = [4, 12, 16, 20]

export function drawOverlay(
  frame: HandFrame,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  videoRef: RefObject<HTMLVideoElement | null>,
) {
  const canvas = canvasRef.current
  const video = videoRef.current
  const ctx = canvas?.getContext('2d')
  if (!canvas || !video || !ctx) return
  const W = canvas.clientWidth
  const H = canvas.clientHeight
  const dpr = devicePixelRatio
  if (canvas.width !== W * dpr) canvas.width = W * dpr
  if (canvas.height !== H * dpr) canvas.height = H * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, W, H)
  // Map the landmarks through the same crop as the video in the panel.
  const vw = video.videoWidth || 640
  const vh = video.videoHeight || 480
  const scale = Math.max(W / vw, H / vh)
  const toScreen = (p: { x: number; y: number }) => ({ x: (W - vw * scale) / 2 + p.x * vw * scale, y: (H - vh * scale) / 2 + p.y * vh * scale })
  const tips = frame.hands.flatMap((h) => (h.landmarks[8] ? [toScreen(h.landmarks[8])] : []))
  const style = getComputedStyle(canvas)
  const marker = style.getPropertyValue('--hm-marker').trim() || '#f2cf45'
  // The whole hand, as the tracker sees it, so the writer can tell what shape it reads.
  ctx.fillStyle = marker
  ctx.strokeStyle = marker
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  for (const hand of frame.hands) {
    const pts = hand.landmarks.map(toScreen)
    ctx.beginPath()
    for (const [a, b] of BONES) {
      const pa = pts[a]
      const pb = pts[b]
      if (!pa || !pb) continue
      ctx.moveTo(pa.x, pa.y)
      ctx.lineTo(pb.x, pb.y)
    }
    ctx.stroke()
    for (const i of TIPS) {
      const p = pts[i]
      if (!p) continue
      ctx.beginPath()
      ctx.arc(p.x, p.y, 2, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  for (const t of tips) {
    ctx.beginPath()
    ctx.arc(t.x, t.y, 4, 0, Math.PI * 2)
    ctx.fill()
  }
}
