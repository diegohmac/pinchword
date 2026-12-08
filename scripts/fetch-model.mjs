// Downloads the hand tracking model from Google's own storage, checks its pinned SHA-256, and copies MediaPipe's WebAssembly files out of node_modules so the app never
// loads anything from a third party CDN. Redirects are refused, so no other host is ever
// contacted, and a file is written only after its hash matches.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const MODELS = [
  {
    url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    sha256: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
    path: 'public/models/hand_landmarker.task',
  },
]

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

for (const model of MODELS) {
  const dest = join(root, model.path)
  mkdirSync(dirname(dest), { recursive: true })
  if (existsSync(dest) && sha256(readFileSync(dest)) === model.sha256) {
    console.log(`${model.path} already present and verified.`)
    continue
  }
  console.log(`Downloading ${model.url}`)
  const res = await fetch(model.url, { redirect: 'error' })
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}. Nothing was saved.`)
  const buf = Buffer.from(await res.arrayBuffer())
  const got = sha256(buf)
  if (got !== model.sha256) {
    throw new Error(`Checksum mismatch for ${model.url}: expected ${model.sha256}, got ${got}. Nothing was saved.`)
  }
  writeFileSync(dest, buf)
  console.log(`${model.path} saved and verified (${buf.length} bytes).`)
}

const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm')
const wasmDst = join(root, 'public/mediapipe-wasm')
mkdirSync(wasmDst, { recursive: true })
for (const f of readdirSync(wasmSrc)) copyFileSync(join(wasmSrc, f), join(wasmDst, f))
console.log('MediaPipe WebAssembly files copied.')
