import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { fileFor, pageServer } from './page.ts'
import { askShell, joinPaths, registryPath } from './shellPath.ts'

const dir = mkdtempSync(join(tmpdir(), 'pinchword-electron-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('what the window can load', () => {
  it('finds the built page’s files, and no address leads out of them', async () => {
    expect(fileFor('/')).toBe('index.html')
    expect(fileFor('/models/hand_landmarker.task')).toBe('models/hand_landmarker.task')
    for (const path of ['/package.json', '/assets/', '/assets/.hidden', '/assets/../main.js', '/assets/..%2f..%2fpackage.json', '/assets/a/b.js', '//etc/hosts']) {
      expect(fileFor(path), path).toBeNull()
    }
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'assets/app.js'), 'hi')
    const load = pageServer(dir, () => Promise.resolve())
    const found = await load(new Request('app://pinchword/assets/app.js'))
    expect([await found.text(), found.headers.get('content-type')]).toEqual(['hi', 'text/javascript; charset=utf-8'])
    for (const url of ['app://pinchword/assets/gone.js', 'app://other/assets/app.js']) expect((await load(new Request(url))).status, url).toBe(404)
  })

  it('answers a request it can’t use with a reason, and waits for the CLIs’ folders first', async () => {
    let go = () => {}
    const started = new Promise<void>((resolve) => (go = resolve))
    const load = pageServer(dir, () => started)
    const ask = (type: string) => load(new Request('app://pinchword/api/words', { method: 'POST', headers: { 'Content-Type': type }, body: 'not json' })).then((r) => r.json())
    let answered = false
    const waiting = ask('application/json').finally(() => (answered = true))
    await new Promise((r) => setTimeout(r, 30))
    expect(answered).toBe(false)
    go()
    expect(await waiting).toEqual({ error: 'failed', problem: 'failed' })
    expect(await ask('text/plain')).toEqual({ error: 'Requests must come from this page.' })
  })

  it('tells the page about a new version, and acts on it only when the page asks with JSON', async () => {
    let applied = 0
    const load = pageServer(dir, () => Promise.resolve(), { current: () => ({ action: 'restart', version: '0.2.0' }), apply: () => void applied++ })
    const post = (type: string) => load(new Request('app://pinchword/api/update', { method: 'POST', headers: { 'Content-Type': type }, body: '{}' }))
    expect(await (await load(new Request('app://pinchword/api/update'))).json()).toEqual({ offer: { action: 'restart', version: '0.2.0' } })
    expect((await post('text/plain')).status).toBe(403)
    expect(applied).toBe(0)
    expect((await post('application/json')).status).toBe(200)
    expect(applied).toBe(1)
    expect(await (await pageServer(dir, () => Promise.resolve())(new Request('app://pinchword/api/update'))).json()).toEqual({ offer: null })
  })
})

describe.skipIf(process.platform === 'win32')('finding the CLIs from the Dock', () => {
  const shell = (...lines: string[]) => {
    const file = join(dir, 'shell')
    writeFileSync(file, ['#!/bin/sh', ...lines, ''].join('\n'))
    chmodSync(file, 0o755)
    return file
  }
  it('reads the PATH past whatever the shell’s startup files print or leave running', async () => {
    expect(await askShell(shell('echo Welcome back', 'sleep 20 &', 'PATH="/my bin:/usr/bin"; eval "$2"'))).toBe('/my bin:/usr/bin')
  })
  it('gives up on a shell that hangs, fails or isn’t there', async () => {
    expect(await askShell(shell('sleep 20'), 50)).toBeNull()
    expect(await askShell(shell('exit 1'))).toBeNull()
    expect(await askShell('/nowhere/zsh')).toBeNull()
  })
  it('adds the usual places and keeps each folder once, the shell’s first', () => {
    expect(joinPaths('/a:/usr/local/bin', '/usr/bin:/a', '/h')).toBe('/a:/usr/local/bin:/h/.local/bin:/opt/homebrew/bin:/usr/bin')
    expect(joinPaths(null, '/usr/bin', '/h')).toBe('/h/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin')
  })
  it('reads the PATH Windows saved for new programs, filling in its variables', () => {
    const answer = '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\.local\\bin;%AppData%\\npm;%NOPE%\\x\r\n\r\n'
    expect(registryPath(answer, { USERPROFILE: 'C:\\Users\\Zé', APPDATA: 'C:\\Users\\Zé\\AppData\\Roaming' }))
      .toBe('C:\\Users\\Zé\\.local\\bin;C:\\Users\\Zé\\AppData\\Roaming\\npm;%NOPE%\\x')
    expect(registryPath('ERROR: The system was unable to find the specified registry key or value.', {})).toBeNull()
  })
})
