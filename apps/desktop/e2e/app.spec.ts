// The app itself, as built: its window, its permissions, its saved text and the CLIs it runs. The gestures
// are tested in the browser, where the page has hooks for them. The CLIs and the camera are fakes.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { signRelease } from '../electron/release.ts'
import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test'

const ROOT = join(import.meta.dirname, '..')
const WORDS = ['practically', 'pretty much', 'nearly', 'totally']
const SENTENCE = 'The old phone looked basically broken.'

class Computer {
  readonly home = mkdtempSync(join(tmpdir(), "pinchword's home "))
  app: ElectronApplication | null = null

  async open(env: Record<string, string> = {}): Promise<Page> {
    this.app = await _electron.launch({
      args: [ROOT, `--user-data-dir=${join(this.home, 'data')}`, '--use-fake-device-for-media-stream'],
      env: { ...process.env as Record<string, string>, PATH: `${this.home}:/usr/bin:/bin`, TMPDIR: this.home, ...env },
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

test('the app opens the editor filling the screen, gets versions from the CLI, and has the text the next time', async ({ computer }) => {
  computer.claude('cat > "$0.in"', `printf '%s' '${JSON.stringify({ structured_output: { alternatives: WORDS } })}'`)
  const page = await computer.open()
  await expect(page).toHaveTitle('Pinchword')
  expect(await computer.app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMaximized())).toBe(true)
  await page.getByLabel('Text').fill(SENTENCE)
  const recording = page.waitForResponse(response => response.url().endsWith('.wav'))
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  const audio = await recording
  expect(audio.url()).toMatch(/^app:\/\/pinchword\/assets\/gestures-.*\.wav$/)
  expect(audio.headers()['content-type']).toBe('audio/wav')
  expect((await audio.body()).toString('ascii', 0, 4)).toBe('RIFF')
  // The label only says this once the camera runs and the hand model has loaded from inside the app.
  await expect(page.locator('.hm-label')).toHaveText('Browsing paragraphs')
  await expect(page.locator('.hm-peek')).toContainText('Can’t find your hand', { timeout: 20_000 })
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
  expect(page.url()).toBe('app://pinchword/')
  expect(reached).toBe(0)
  other.close()
})

test('opening Pinchword twice keeps one window', async ({ computer }) => {
  await computer.open()
  const first = computer.app!
  const second = await _electron.launch({ args: [ROOT, `--user-data-dir=${join(computer.home, 'data')}`] }).then((app) => app.waitForEvent('close').then(() => 'closed'), () => 'closed')
  expect(second).toBe('closed')
  expect(first.windows()).toHaveLength(1)
})

test('a Mac finds a newer signed version and offers the website, and ignores one we signed with only one key', async ({ computer }) => {
  test.skip(process.platform !== 'darwin', 'Only a Mac sends people to the website.')
  const ours = generateKeyPairSync('ed25519')
  const oursMlDsa = generateKeyPairSync('ml-dsa-65')
  const theirsMlDsa = generateKeyPairSync('ml-dsa-65')
  const file = { path: 'download/v9.0.0/Pinchword-Mac.dmg', size: 1, sha512: Buffer.alloc(64).toString('base64') }
  let record = ''
  let asked = 0
  const downloads = createServer((req, res) => {
    asked++
    if (req.url === '/latest/download/release.json') res.writeHead(200, { 'Content-Type': 'application/json' }).end(record)
    else res.writeHead(404).end()
  })
  await new Promise<void>((resolve) => downloads.listen(0, '127.0.0.1', resolve))
  const env = {
    PINCHWORD_UPDATES_URL: `http://127.0.0.1:${(downloads.address() as AddressInfo).port}`,
    PINCHWORD_UPDATES_SITE: 'https://pinchword.test/#download',
    PINCHWORD_UPDATES_KEY: ours.publicKey.export({ type: 'spki', format: 'pem' }) as string,
    PINCHWORD_UPDATES_KEY_MLDSA65: oursMlDsa.publicKey.export({ type: 'spki', format: 'pem' }) as string,
  }
  const button = (page: Page) => page.getByRole('button', { name: 'Get the new version' })
  // The page asks the app once a minute, so it's reloaded to ask now.
  const found = async (page: Page) => {
    await expect.poll(() => asked).toBeGreaterThan(0)
    await page.waitForTimeout(300)
    await page.reload()
    await expect(page.locator('.hm-top')).toBeVisible()
    await page.waitForTimeout(300)
    return button(page).isVisible()
  }

  record = signRelease({ version: '9.0.0', date: '2026-12-12', files: { mac: file } }, { ed25519: ours.privateKey, mlDsa65: theirsMlDsa.privateKey })
  expect(await found(await computer.open(env))).toBe(false)
  await computer.app!.close()

  asked = 0
  record = signRelease({ version: '9.0.0', date: '2026-12-12', files: { mac: file } }, { ed25519: ours.privateKey, mlDsa65: oursMlDsa.privateKey })
  const page = await computer.open(env)
  expect(await found(page)).toBe(true)
  await page.screenshot({ path: 'test-results/shots/update.png' })
  await computer.app!.evaluate(({ shell }) => {
    const opened: string[] = ((globalThis as { opened?: string[] }).opened = [])
    shell.openExternal = async (url: string) => void opened.push(url)
  })
  await button(page).click()
  await expect.poll(() => computer.app!.evaluate(() => (globalThis as { opened?: string[] }).opened)).toEqual(['https://pinchword.test/#download'])
  downloads.close()
})

test('without a CLI the app sends people to the install guide in their browser, and finds the CLI when they come back', async ({ computer }) => {
  const page = await computer.open()
  const card = page.getByRole('region', { name: 'Install Claude Code or Codex' })
  await expect(card).toBeVisible()
  await computer.app!.evaluate(({ shell }) => {
    const opened: string[] = ((globalThis as { opened?: string[] }).opened = [])
    shell.openExternal = async (url: string) => void opened.push(url)
  })
  // A hand presses buttons from code, with no click behind it.
  await card.getByRole('button', { name: 'Get Codex' }).evaluate((button) => (button as HTMLButtonElement).click())
  // Any other address stays shut.
  await page.evaluate(() => void window.open('https://example.com/', '_blank'))
  await card.getByRole('button', { name: 'Get Claude Code' }).click()
  await expect.poll(() => computer.app!.evaluate(() => (globalThis as { opened?: string[] }).opened))
    .toEqual(['https://developers.openai.com/codex/cli', 'https://code.claude.com/docs/en/quickstart'])
  expect(computer.app!.windows()).toHaveLength(1)

  computer.claude('exit 0')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(card).toHaveCount(0)
  await expect(page.getByText('Edit with your hands')).toBeVisible()
})
