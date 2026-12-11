import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ROOT, serve } from './serve.ts'

const freePort = () => new Promise<number>((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as AddressInfo
    probe.close(() => resolve(port))
  })
})
let server: Server | null = null
afterEach(() => {
  server?.closeAllConnections()
  server?.close()
})
async function up(tickMs?: number) {
  const port = await freePort()
  server = await serve(port, tickMs)
  // Sends the path exactly as written, which fetch wouldn't.
  return (path: string, { method = 'GET', headers = {}, body = '' }: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    new Promise<{ status: number; type?: string; text: string }>((resolve, reject) => {
      request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
        let text = ''
        res.setEncoding('utf8').on('data', (d) => (text += d)).on('end', () => resolve({ status: res.statusCode!, type: res.headers['content-type'], text }))
      }).on('error', reject).end(body)
    })
}
const stopped = (s: Server) => new Promise<void>((resolve) => (s.listening ? s.once('close', resolve) : resolve()))

describe('the installed app’s server', () => {
  it('serves the built page and its files, and nothing else in the folder', async () => {
    const get = await up()
    expect(await get('/')).toMatchObject({ status: 200, type: 'text/html; charset=utf-8' })
    expect(await get('/assets/app.js')).toMatchObject({ status: 200, type: 'text/javascript; charset=utf-8' })
    for (const path of ['/package.json', '/assets/../../package.json', '/assets/..%2f..%2fpackage.json', '/models/../../README.md', '/assets/.hidden', '/assets/', '//etc/hosts', '/server/cli.ts']) {
      expect((await get(path)).status, path).toBe(404)
    }
  })

  it('answers only its own page, also when another name points here', async () => {
    const get = await up()
    expect((await get('/', { headers: { host: 'evil.example' } })).status).toBe(403)
    const json = { 'content-type': 'application/json' }
    const ask = (headers: Record<string, string>) => get('/api/words', { method: 'POST', headers, body: '{}' })
    expect((await ask({ ...json, origin: 'https://evil.example' })).status).toBe(403)
    expect((await ask({ 'content-type': 'text/plain' })).status).toBe(403)
    expect((await get('/api/stop', { method: 'POST', headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await get('/api/running')).text).toBe('{"app":"gestiq"}')
  })

  it('stops when asked, and by itself once no tab says it’s open', async () => {
    const first = await up()
    const done = stopped(server!)
    expect((await first('/api/stop', { method: 'POST' })).status).toBe(200)
    await done

    const get = await up(20)
    const quiet = stopped(server!)
    const started = Date.now()
    // Twenty ticks are 400 ms. A tab that keeps saying it's open holds it for longer than that.
    while (Date.now() - started < 700) {
      await get('/api/still-open', { method: 'POST' })
      await new Promise((r) => setTimeout(r, 50))
    }
    expect(server!.listening).toBe(true)
    await quiet
  })
})

describe('the built page', () => {
  it('is up to date with the code. When this fails, run pnpm build', () => {
    const out = mkdtempSync(join(tmpdir(), 'gestiq-page-'))
    try {
      execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], {
        cwd: ROOT, env: { ...process.env, NODE_ENV: 'production' },
      })
      const files = (readdirSync(out, { recursive: true }) as string[]).sort()
      expect((readdirSync(join(ROOT, 'page'), { recursive: true }) as string[]).sort()).toEqual(files)
      for (const file of files.filter((f) => /\.\w+$/.test(f))) {
        expect(readFileSync(join(out, file)).equals(readFileSync(join(ROOT, 'page', file))), file).toBe(true)
      }
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  }, 60_000)
})
