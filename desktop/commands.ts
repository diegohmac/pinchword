// What `node gestiq.mjs` does: install, start (what the icon runs) and uninstall.
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { CLI_NAMES, type Cli } from '../src/lib/engines.ts'
import { DEFAULT_PORT, HOST, ROOT, serve } from '../server/serve.ts'
import { fetchHandFiles } from './handFiles.ts'
import { checkDesktop, iconCli, putIcon, removeIcon } from './icon.ts'

const PORT = Number(process.env.GESTIQ_PORT) || DEFAULT_PORT
const URL = `http://${HOST}:${PORT}`
const USAGE = 'Use one of these:\nnode gestiq.mjs install --cli claude\nnode gestiq.mjs install --cli codex\nnode gestiq.mjs start\nnode gestiq.mjs uninstall'

export async function main(command: string | undefined, args: string[]) {
  if (command === 'install') return install(readCli(args))
  if (args.length) throw new Error(USAGE)
  if (command === 'start') return start()
  if (command === 'uninstall') return uninstall()
  // What `start` leaves running in the background. Not for people.
  if (command === 'serve') return void (await serve(PORT))
  throw new Error(USAGE)
}

/** The CLI asked for. Null when none was named, as when installing again after moving the folder. */
export function readCli(args: string[]): Cli | null {
  if (!args.length) return null
  const [flag, cli, ...rest] = args
  if (flag !== '--cli' || (cli !== 'claude' && cli !== 'codex') || rest.length) throw new Error(USAGE)
  return cli
}

/** Who answers at Gestiq's address: Gestiq, something else, or nobody. */
async function whoAnswers(): Promise<'gestiq' | 'other' | null> {
  try {
    const res = await fetch(`${URL}/api/running`, { signal: AbortSignal.timeout(2_000), redirect: 'error' })
    return ((await res.json()) as { app?: unknown }).app === 'gestiq' ? 'gestiq' : 'other'
  } catch (e) {
    return (e as { cause?: { code?: string } }).cause?.code === 'ECONNREFUSED' ? null : 'other'
  }
}

async function stop() {
  if ((await whoAnswers()) !== 'gestiq') return
  await fetch(`${URL}/api/stop`, { method: 'POST' }).catch(() => {})
  for (let i = 0; i < 50 && (await whoAnswers()) === 'gestiq'; i++) await wait(100)
}

async function install(asked: Cli | null) {
  const cli = asked ?? iconCli() ?? 'claude'
  checkDesktop()
  try {
    await fetchHandFiles()
  } catch (e) {
    throw new Error('Couldn’t download the hand tracking files, so Gestiq isn’t installed yet. Check your connection, then run this again.', { cause: e })
  }
  // One that's already running has the code from before an update, so the next double click starts a new one.
  await stop()
  const where = putIcon(ROOT, cli)
  console.log([
    'Gestiq is installed.',
    `Icon: Gestiq, ${where}`,
    `Folder: ${ROOT}`,
    `Versions come from: ${CLI_NAMES[cli]}`,
    '',
    'Double click the icon to open it.',
    'To change the code, run: pnpm install, then pnpm dev',
    'To remove it, run: node gestiq.mjs uninstall',
  ].join('\n'))
}

async function uninstall() {
  await stop()
  removeIcon()
  console.log([
    'Gestiq is uninstalled. It has stopped running and its icon is gone.',
    '',
    `Its folder is still here: ${ROOT}`,
    'It holds any changes made to the code, so ask before deleting it.',
  ].join('\n'))
}

const portTaken = () => new Error(`Gestiq couldn’t start. Another program is using port ${PORT}. Close that program, then double click the icon again.`)

async function start() {
  const now = await whoAnswers()
  if (now === 'other') throw portTaken()
  if (now === 'gestiq') return openBrowser()
  if (process.platform === 'win32') {
    // Windows shows a window for as long as Gestiq runs, so it runs right here.
    try {
      await serve(PORT)
    } catch (e) {
      // A second double click can get here while the first is starting.
      if ((await whoAnswers()) === 'gestiq') return openBrowser()
      throw (e as { code?: string }).code === 'EADDRINUSE' ? portTaken() : e
    }
    console.log('Gestiq is running. Closing this window stops it.')
    return openBrowser()
  }
  const child = spawn(process.execPath, [join(ROOT, 'gestiq.mjs'), 'serve'], { cwd: ROOT, detached: true, stdio: 'ignore' })
  child.unref()
  for (let i = 0; i < 100; i++) {
    const answer = await whoAnswers()
    if (answer === 'gestiq') return openBrowser()
    if (answer === 'other') throw portTaken()
    await wait(100)
  }
  throw new Error('Gestiq couldn’t start.')
}

function openBrowser() {
  const [command, ...args] = process.platform === 'darwin' ? ['open', URL]
    : process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler', URL] : ['xdg-open', URL]
  const child = spawn(command!, args, { detached: true, stdio: 'ignore' })
  child.on('error', () => console.log(`Open ${URL} in your browser.`))
  child.unref()
}
