// Downloads the hand tracking model from Google's own storage, checks it against a
// pinned SHA-256, and copies MediaPipe's WebAssembly files out of node_modules so the
// app never loads anything from a third party CDN.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
const MODEL_SHA256 = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
const modelPath = join(root, 'public/models/hand_landmarker.task')

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

mkdirSync(dirname(modelPath), { recursive: true })
if (existsSync(modelPath) && sha256(readFileSync(modelPath)) === MODEL_SHA256) {
  console.log('Model already present and verified.')
} else {
  console.log(`Downloading ${MODEL_URL}`)
  const res = await fetch(MODEL_URL)
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  const got = sha256(buf)
  if (got !== MODEL_SHA256) throw new Error(`Checksum mismatch: expected ${MODEL_SHA256}, got ${got}. Nothing was saved.`)
  writeFileSync(modelPath, buf)
  console.log('Model saved and verified.')
}

const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm')
const wasmDst = join(root, 'public/mediapipe-wasm')
mkdirSync(wasmDst, { recursive: true })
for (const f of readdirSync(wasmSrc)) copyFileSync(join(wasmSrc, f), join(wasmDst, f))
console.log('MediaPipe WebAssembly files copied.')
