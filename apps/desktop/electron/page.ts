// What the app's window can load: the built page, and answers to what it asks for. Nothing listens on the
// network. Addresses start with app://pinchword, and only this app's own window understands them.
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { answer } from '../server/api.ts'
import type { Offer } from './updates.ts'

export const ORIGIN = 'app://pinchword'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
}

/** The file behind an address, relative to the built page. Null for any name the build couldn't have made. */
export function fileFor(path: string): string | null {
  if (path === '/') return 'index.html'
  return /^\/(assets|models|mediapipe-wasm)\/\w[\w.-]*$/.test(path) ? path.slice(1) : null
}

/**
 * An answer as a stream that's still open while the CLI writes. Electron doesn't say when the page gives up
 * on a request, but it does close the stream, and that's what stops the CLI. The status is sent before the
 * answer is known, so a failure is told by the answer itself.
 */
function ask(request: Request, path: string, ready: () => Promise<unknown>): Response {
  const cancel = new AbortController()
  const type = request.headers.get('content-type')
  const body = new ReadableStream<Uint8Array>({
    async start(stream) {
      const write = (text: string) => stream.enqueue(new TextEncoder().encode(text))
      // Space before JSON means nothing, and it opens the stream right away.
      write(' ')
      const sent = request.text()
      await ready()
      const reply = await answer({ method: request.method, path, type, body: () => sent }, cancel.signal, (message) => console.warn(message))
      if (cancel.signal.aborted) return
      write(JSON.stringify(reply.body))
      stream.close()
    },
    cancel: () => cancel.abort(),
  })
  return new Response(body, { headers: { 'Content-Type': 'application/json' } })
}

/** The part of electron/updates.ts the page can reach. */
export type PageUpdates = { current: () => Offer; apply: () => void }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Whether a new version is waiting, and the button that acts on it. */
function update(request: Request, updates: PageUpdates | undefined): Response {
  if (request.method === 'GET') return json({ offer: updates?.current() ?? null })
  if (request.method !== 'POST') return json({ error: 'Not found.' }, 404)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Requests must come from this page.' }, 403)
  updates?.apply()
  return json({ ok: true })
}

/** Answers everything the window loads. Requests to the app wait for `ready`, which finds the CLIs. */
export const pageServer = (folder: string, ready: () => Promise<unknown>, updates?: PageUpdates) => async (request: Request): Promise<Response> => {
  const { host, pathname } = new URL(request.url)
  if (host === 'pinchword' && pathname === '/api/update') return update(request, updates)
  if (host === 'pinchword' && pathname.startsWith('/api/')) return ask(request, pathname, ready)
  const file = host === 'pinchword' && request.method === 'GET' ? fileFor(pathname) : null
  const data = file && (await readFile(join(folder, file)).catch(() => null))
  if (!file || !data) return new Response('Not found.', { status: 404 })
  return new Response(new Uint8Array(data), {
    headers: { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' },
  })
}
