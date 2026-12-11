// The app itself, as built: its window, its permissions, its saved text and the CLIs it runs. The gestures
// are tested in the browser, where the page has hooks for them. The CLIs and the camera are fakes.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test'

const ROOT = join(import.meta.dirname, '..')
const WORDS = ['practically', 'pretty much', 'nearly', 'totally']
const SENTENCE = 'The old phone looked basically broken.'

class Computer {
  readonly home = mkdtempSync(join(tmpdir(), "gestiq's home "))
  app: ElectronApplication | null = null

  async open(): Promise<Page> {
    this.app = await _electron.launch({
      args: [ROOT, `--user-data-dir=${join(this.home, 'data')}`, '--use-fake-device-for-media-stream'],
      env: { ...process.env as Record<string, string>, PATH: `${this.home}:/usr/bin:/bin`, TMPDIR: this.home },
    })
    return this.app.firstWindow()
  }
  claude(...lines: string[]) {
    const file = join(this.home, 'claude')
    writeFileSync(file, ['#!/bin/sh', ...lines, ''].join('\n'))
    chmodSync(file, 0o755)
  }
  has = (file: string) => existsSync(join(this.home, file))
}
const test = base.extend<{ computer: Computer }>({
  computer: async ({}, use) => {
    const computer = new Computer()
    await use(computer)
    await computer.app?.close().catch(() => {})
    rmSync(computer.home, { recursive: true, force: true, maxRetries: 3 })
  },
})
test.skip(process.platform === 'win32', 'The fake CLIs are shell scripts.')

const askWords = (page: Page, cancelAfter?: number) => page.evaluate(async ({ sentence, cancelAfter }) => {
  const cancel = new AbortController()
  if (cancelAfter !== undefined) setTimeout(() => cancel.abort(), cancelAfter)
  const body = JSON.stringify({ script: sentence, sentence, word: 'basically', occurrence: 0 })
  return fetch('/api/words', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: cancel.signal })
    .then((r) => r.json() as Promise<unknown>).catch((e: Error) => e.name)
}, { sentence: SENTENCE, cancelAfter })

test('the app opens the editor, gets versions from the CLI, and has the text the next time', async ({ computer }) => {
  computer.claude('cat > "$0.in"', `printf '%s' '${JSON.stringify({ structured_output: { alternatives: WORDS } })}'`)
  const page = await computer.open()
  await expect(page).toHaveTitle('Gestiq')
  await page.getByLabel('Text').fill(SENTENCE)
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  // The label only says this once the camera runs and the hand model has loaded from inside the app.
  await expect(page.locator('.hm-label')).toHaveText('Browsing paragraphs')
  await expect(page.locator('.hm-status')).toContainText('Can’t see your hands.', { timeout: 20_000 })
  expect(await askWords(page)).toEqual({ alternatives: WORDS })
  expect(readFileSync(join(computer.home, 'claude.in'), 'utf8')).toContain('basically')
  await page.screenshot({ path: 'test-results/shots/app.png' })

  await page.getByRole('button', { name: 'Copy text' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()

  // Closing the window ends the app on every system.
  const ended = computer.app!.waitForEvent('close')
  await page.close()
  await ended
  await expect((await computer.open()).getByLabel('Text')).toHaveValue(SENTENCE)
})

test('leaving stops the CLI, and so does closing the app', async ({ computer }) => {
  computer.claude('cat > /dev/null', 'touch "$0.started"', '(sleep 1.5; touch "$0.finished") &', 'wait')
  const page = await computer.open()
  expect(await askWords(page, 400)).toBe('AbortError')
  expect(computer.has('claude.started')).toBe(true)
  await page.waitForTimeout(1_800)
  expect(computer.has('claude.finished')).toBe(false)

  rmSync(join(computer.home, 'claude.started'))
  void askWords(page).catch(() => {})
  await expect.poll(() => computer.has('claude.started')).toBe(true)
  await computer.app!.close()
  await new Promise((r) => setTimeout(r, 1_800))
  expect(computer.has('claude.finished')).toBe(false)
})

test('the page can reach nothing but the app, and gets the camera but not the microphone', async ({ computer }) => {
  let reached = 0
  const other = createServer((_, res) => {
    reached++
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }).end('hello')
  })
  await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
  const address = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`
  const page = await computer.open()
  const tried = await page.evaluate(async (address) => {
    const media = (want: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(want).then(() => 'allowed', (e: Error) => e.name)
    const opened = window.open(address)
    const image = new Image()
    image.src = address
    return {
      node: typeof (window as { require?: unknown }).require + typeof (window as { process?: unknown }).process,
      fetch: await fetch(address).then(() => 'allowed', () => 'refused'),
      opened: opened === null ? 'refused' : 'allowed',
      camera: await media({ video: true }), microphone: await media({ audio: true }), both: await media({ video: true, audio: true }),
    }
  }, address)
  expect(tried).toEqual({ node: 'undefinedundefined', fetch: 'refused', opened: 'refused', camera: 'allowed', microphone: 'NotAllowedError', both: 'NotAllowedError' })

  // Past the page's own rules too: the main process refuses what the page's policy would.
  await computer.app!.evaluate(({ session }, address) => session.defaultSession.fetch(address).catch(() => {}), address)
  await page.evaluate((address) => void (location.href = address), address)
  await page.waitForTimeout(300)
  expect(page.url()).toBe('app://gestiq/')
  expect(reached).toBe(0)
  other.close()
})

test('opening Gestiq twice keeps one window', async ({ computer }) => {
  await computer.open()
  const first = computer.app!
  const second = await _electron.launch({ args: [ROOT, `--user-data-dir=${join(computer.home, 'data')}`] }).then((app) => app.waitForEvent('close').then(() => 'closed'), () => 'closed')
  expect(second).toBe('closed')
  expect(first.windows()).toHaveLength(1)
})
