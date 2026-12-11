// The whole way an agent and then a person go: install into a home folder of its own, run what the icon
// runs, use the page it opens, and uninstall. The CLIs and the command that opens a browser are fakes.
import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test as base } from '@playwright/test'

const ROOT = join(import.meta.dirname, '..')
const PORT = 4379
const APP = `http://127.0.0.1:${PORT}`
const WORDS = ['practically', 'pretty much', 'nearly', 'totally']
const run = promisify(execFile)
const mac = process.platform === 'darwin'

class Computer {
  // A space and a quote, since real home folders have both.
  readonly home = mkdtempSync(join(tmpdir(), "gestiq's home "))
  readonly desktop = join(this.home, 'Desktop')
  readonly icon = join(this.desktop, mac ? 'Gestiq.app' : 'gestiq.desktop')
  readonly launcher = mac ? join(this.icon, 'Contents/MacOS/Gestiq') : join(this.home, '.local/share/gestiq/launch.sh')
  private readonly bin = join(this.home, 'bin')
  private readonly env = {
    // Both colour settings together, as under Playwright, make Node print a warning of its own.
    ...process.env, NO_COLOR: undefined, FORCE_COLOR: undefined, HOME: this.home, XDG_DATA_HOME: '', GESTIQ_PORT: String(PORT), PATH: `${this.bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
  }

  constructor() {
    mkdirSync(this.desktop)
    mkdirSync(this.bin)
    const note = (file: string) => `#!/bin/sh\nprintf '%s\\n' "$@" >> '${this.home.replaceAll("'", "'\\''")}/${file}'\n`
    for (const open of ['open', 'xdg-open']) this.command(open, note('opened'))
    for (const alert of ['osascript', 'zenity']) this.command(alert, note('alerts'))
    const reply = JSON.stringify({ structured_output: { alternatives: WORDS } })
    this.command('claude', `${note('runs')}cat >> "$HOME/inputs"\nprintf '%s' '${reply}'\n`)
  }
  private command(name: string, text: string) {
    writeFileSync(join(this.bin, name), text)
    chmodSync(join(this.bin, name), 0o755)
  }
  read(file: string) {
    return existsSync(join(this.home, file)) ? readFileSync(join(this.home, file), 'utf8') : ''
  }
  gestiq(...args: string[]) {
    return run(process.execPath, [join(ROOT, 'gestiq.mjs'), ...args], { env: this.env, cwd: this.home })
  }
  /** What a double click does. Icons get a bare PATH, not the terminal's. */
  doubleClick() {
    return run('/bin/sh', [this.launcher], { env: { ...this.env, PATH: '/usr/bin:/bin' }, cwd: '/' })
  }
}

const test = base.extend<{ computer: Computer }>({
  computer: async ({}, use) => {
    const computer = new Computer()
    await use(computer)
    await computer.gestiq('uninstall').catch(() => {})
    rmSync(computer.home, { recursive: true, force: true })
  },
})
test.skip(process.platform === 'win32', 'Windows has its own launcher.')

const running = () => fetch(`${APP}/api/running`).then((r) => r.ok, () => false)

test('installing makes an icon that opens Gestiq, and uninstalling takes only that away', async ({ page, computer }) => {
  const { stdout } = await computer.gestiq('install', '--cli', 'claude')
  expect(stdout).toBe([
    'Gestiq is installed.', 'Icon: Gestiq, on your desktop', `Folder: ${ROOT}`, 'Versions come from: Claude Code', '',
    'Double click the icon to open it.', 'To change the code, run: pnpm install, then pnpm dev', 'To remove it, run: node gestiq.mjs uninstall', '',
  ].join('\n'))
  expect(await running()).toBe(false)

  await computer.doubleClick()
  await expect.poll(() => computer.read('opened')).toBe(`${APP}\n`)
  expect(await running()).toBe(true)
  await computer.doubleClick()
  await expect.poll(() => computer.read('opened')).toBe(`${APP}\n${APP}\n`)

  // The built page runs, hand tracking loads from this server alone, and versions come from the CLI.
  const outside: string[] = []
  page.on('request', (r) => r.url().startsWith(APP) || /^(data|blob):/.test(r.url()) || outside.push(r.url()))
  const stillOpen = page.waitForRequest('**/api/still-open')
  await page.goto(APP)
  await stillOpen
  await page.getByLabel('Text').fill('The old phone looked basically broken.')
  const model = page.waitForResponse('**/models/hand_landmarker.task')
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  expect((await model).status()).toBe(200)
  await expect(page.locator('.hm-label')).toHaveText('Browsing paragraphs')
  const words = await page.evaluate(async () => {
    const sentence = 'The old phone looked basically broken.'
    const res = await fetch('/api/words', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ script: sentence, sentence, word: 'basically', occurrence: 0 }),
    })
    return res.json() as Promise<unknown>
  })
  expect(words).toEqual({ alternatives: WORDS })
  expect(computer.read('inputs')).toContain('basically')
  expect(outside).toEqual([])

  // The text is still there after Gestiq stopped and was opened again.
  writeFileSync(join(computer.desktop, 'mine.txt'), 'keep')
  const share = join(computer.home, '.local/share/gestiq')
  mkdirSync(share, { recursive: true })
  writeFileSync(join(share, 'notes.txt'), 'keep')
  await computer.gestiq('install')
  expect(await running()).toBe(false)
  await computer.doubleClick()
  await page.goto(APP)
  await expect(page.getByLabel('Text')).toHaveValue('The old phone looked basically broken.')

  const removed = await computer.gestiq('uninstall')
  expect(removed.stdout).toBe(`Gestiq is uninstalled. It has stopped running and its icon is gone.\n\nIts folder is still here: ${ROOT}\nIt holds any changes made to the code, so ask before deleting it.\n`)
  expect(await running()).toBe(false)
  expect(readdirSync(computer.desktop)).toEqual(['mine.txt'])
  expect(readdirSync(share)).toEqual(['notes.txt'])
})

test('installing again without naming a CLI keeps the one already chosen', async ({ computer }) => {
  await computer.gestiq('install', '--cli', 'codex')
  expect((await computer.gestiq('install')).stdout).toContain('Versions come from: Codex\n')
  await computer.doubleClick()
  expect(await (await fetch(`${APP}/api/settings`)).json()).toMatchObject({ defaults: { cli: 'codex' } })
})

test('something else called Gestiq on the desktop is left alone', async ({ computer }) => {
  if (mac) mkdirSync(computer.icon)
  else writeFileSync(computer.icon, 'mine')
  await expect(computer.gestiq('install', '--cli', 'claude')).rejects.toMatchObject({ stderr: 'There’s already something called Gestiq on your desktop, and it isn’t this app. Move or rename it, then run this again.\n' })
  await computer.gestiq('uninstall')
  expect(existsSync(computer.icon)).toBe(true)
})

test('the icon says why Gestiq can’t start', async ({ computer }) => {
  await computer.gestiq('install', '--cli', 'claude')
  const other = createServer((_, res) => res.end('hello')).listen(PORT, '127.0.0.1')
  await expect(computer.doubleClick()).rejects.toMatchObject({ code: 1 })
  expect(computer.read('alerts')).toContain(`Gestiq couldn’t start. Another program is using port ${PORT}. Close that program, then double click the icon again.`)
  other.closeAllConnections()
  await new Promise((r) => other.close(r))

  writeFileSync(computer.launcher, readFileSync(computer.launcher, 'utf8').replace(/^folder=.*$/m, "folder='/nowhere'"))
  await expect(computer.doubleClick()).rejects.toMatchObject({ code: 1 })
  expect(computer.read('alerts')).toContain('Gestiq can’t find its folder. If you moved it, open a terminal there and run: node gestiq.mjs install')
  expect(computer.read('opened')).toBe('')
})
