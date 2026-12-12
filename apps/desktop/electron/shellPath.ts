// Apps opened from the Dock or Finder get a bare PATH, without the folders where Claude Code and Codex
// live. This asks the person's own shell for theirs, as a new terminal window would have it. On Windows
// every app starts with the full PATH, but keeps it, so a CLI installed later is found through the registry.
import { execFile, spawn } from 'node:child_process'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'

const MARK = '__PINCHWORD_PATH__'

/** The PATH a new terminal window has, or null when the shell doesn't say in time. */
export function askShell(shell: string, timeoutMs = 5_000): Promise<string | null> {
  return new Promise((resolve) => {
    // Its own session, so an interactive shell can't wait for a terminal that isn't there.
    const child = spawn(shell, ['-ilc', `printf '%s' "${MARK}""$PATH""${MARK}"`], { stdio: ['ignore', 'pipe', 'ignore'], detached: true })
    let out = ''
    const done = (path: string | null) => {
      clearTimeout(timer)
      resolve(path)
    }
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid!, 'SIGKILL')
      } catch {
        // Already gone.
      }
      done(null)
    }, timeoutMs)
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      out += text
      // Startup files can print things of their own, and can leave something running, so don't wait for the end.
      const path = out.split(MARK)[1]
      if (out.split(MARK).length > 2 && path) done(path)
    })
    child.on('error', () => done(null))
    child.on('close', () => done(null))
  })
}

/** The shell's folders, then the usual places, then what the app already had. Each one once. */
export const joinPaths = (fromShell: string | null, current: string, home = homedir()) =>
  [...new Set([...(fromShell ?? '').split(':'), join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', ...current.split(':')])]
    .filter(Boolean).join(':')

/** The value of `Path` in a `reg query` answer, with its %NAME% parts filled in from `env`. */
export function registryPath(answer: string, env: NodeJS.ProcessEnv): string | null {
  const value = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/im.exec(answer)?.[1]?.trim()
  if (!value) return null
  return value.replace(/%([^%;]+)%/g, (whole, name: string) => Object.entries(env).find(([key]) => key.toUpperCase() === name.toUpperCase())?.[1] ?? whole)
}

const readRegistryPath = (key: string) => new Promise<string | null>((resolve) => {
  execFile('reg', ['query', key, '/v', 'Path'], { timeout: 5_000, windowsHide: true }, (error, out) => resolve(error ? null : registryPath(out, process.env)))
})

/** Adds the folders Windows has saved for new programs since this one started. */
async function refreshWindowsPath() {
  const saved = await Promise.all([
    readRegistryPath('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'),
    readRegistryPath('HKCU\\Environment'),
  ])
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH') ?? 'Path'
  const folders = [...(process.env[key] ?? '').split(';'), ...saved.flatMap((path) => path?.split(';') ?? [])]
  process.env[key] = [...new Set(folders.filter(Boolean))].join(';')
}

/** Makes the CLIs findable. Windows gives every app the full PATH at its start, so there it only looks again later. */
export async function findCliFolders(again = false): Promise<void> {
  if (process.platform === 'win32') return again ? refreshWindowsPath() : undefined
  const shell = process.env.SHELL || userInfo().shell || '/bin/zsh'
  process.env.PATH = joinPaths(await askShell(shell), process.env.PATH ?? '')
}
