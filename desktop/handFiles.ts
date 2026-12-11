// Fetches what hand tracking needs into public/, so the app never loads anything from another site: the
// hand model from Google's storage, and MediaPipe's WebAssembly from its npm package. Both are checked
// against a pinned hash before anything is written, and redirects are refused.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const PUBLIC = join(import.meta.dirname, '..', 'public')

const MODEL = {
  url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  integrity: 'sha256-+8KjAIDDxVcJO13fwzRpgTLrNBBEzO4yLM+LzzYHzeE=',
}
// The same version and hash as in pnpm-lock.yaml, so the page and these files always match.
export const PACKAGE = {
  url: 'https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.2.3.tgz',
  integrity: 'sha512-sxJyfhbN+EamexhaaCmUlw7v8vWWMum7VDsORe6d4c8Dk/xlI4qiIgoSw9cE9hpvYhVRRVLIA8y605FbqWkNeQ==',
}

export const matches = (data: Buffer, integrity: string) => {
  const algorithm = integrity.slice(0, integrity.indexOf('-'))
  return `${algorithm}-${createHash(algorithm).update(data).digest('base64')}` === integrity
}

async function download({ url, integrity }: { url: string; integrity: string }): Promise<Buffer> {
  const res = await fetch(url, { redirect: 'error' })
  if (!res.ok) throw new Error(`${url} answered ${res.status}.`)
  const data = Buffer.from(await res.arrayBuffer())
  if (!matches(data, integrity)) throw new Error(`${url} isn't the file Gestiq expects.`)
  return data
}

/** The files directly inside one folder of an npm package. */
export function filesIn(tgz: Buffer, folder: string): Map<string, Buffer> {
  const tar = gunzipSync(tgz)
  const files = new Map<string, Buffer>()
  // Each file is a 512 byte header, then its content padded to the next 512 bytes.
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const text = (from: number, length: number) => tar.toString('utf8', at + from, at + from + length).replace(/\0.*$/s, '')
    const size = parseInt(text(124, 12), 8)
    const path = [text(345, 155), text(0, 100)].filter(Boolean).join('/')
    const name = path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : ''
    if (/^\w[\w.-]*$/.test(name)) files.set(name, tar.subarray(at + 512, at + 512 + size))
    at += 512 + Math.ceil(size / 512) * 512
  }
  return files
}

export async function fetchHandFiles(to = PUBLIC): Promise<void> {
  const model = join(to, 'models', 'hand_landmarker.task')
  if (!existsSync(model) || !matches(readFileSync(model), MODEL.integrity)) {
    const data = await download(MODEL)
    mkdirSync(join(to, 'models'), { recursive: true })
    writeFileSync(model, data)
  }
  const wasm = join(to, 'mediapipe-wasm')
  // Written last, so a download that was cut short starts again.
  const done = join(wasm, 'package.txt')
  if (!existsSync(done) || readFileSync(done, 'utf8') !== PACKAGE.integrity) {
    const files = filesIn(await download(PACKAGE), 'package/wasm')
    mkdirSync(wasm, { recursive: true })
    for (const [name, data] of files) writeFileSync(join(wasm, name), data)
    writeFileSync(done, PACKAGE.integrity)
  }
}

if (import.meta.main) await fetchHandFiles()
