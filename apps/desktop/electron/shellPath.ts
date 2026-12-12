// Apps opened from the Dock or Finder get a bare PATH, without the folders where Claude Code and Codex
// live. This asks the person's own shell for theirs, as a new terminal window would have it.
import { spawn } from 'node:child_process'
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

/** Makes the CLIs findable. Windows gives every app the full PATH already. */
export async function findCliFolders(): Promise<void> {
  if (process.platform === 'win32') return
  const shell = process.env.SHELL || userInfo().shell || '/bin/zsh'
  process.env.PATH = joinPaths(await askShell(shell), process.env.PATH ?? '')
}
