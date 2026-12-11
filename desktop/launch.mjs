// What the Gestiq icon runs on Windows. `node gestiq.mjs install` fills in the three values below.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const folder = '@FOLDER@'
process.env.PATH = [process.env.PATH, '@PATH@', join(homedir(), '.local', 'bin')].join(';')
process.env.REWRITE_CLI = '@CLI@'

const main = join(folder, 'gestiq.mjs')
if (!existsSync(main)) {
  tell('Gestiq can’t find its folder. If you moved it, open a terminal there and run: node gestiq.mjs install')
} else {
  const { status, stderr } = spawnSync(process.execPath, ['--no-warnings', main, 'start'], { stdio: ['inherit', 'inherit', 'pipe'], encoding: 'utf8' })
  if (status === 1) tell(stderr.trim())
}

function tell(text) {
  const box = 'Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show($env:GESTIQ_TEXT, "Gestiq")'
  const { status } = spawnSync('powershell.exe', ['-NoProfile', '-Command', box], { env: { ...process.env, GESTIQ_TEXT: text }, stdio: 'ignore', windowsHide: true })
  if (status === 0) return
  // No alert, so keep this window open with the message in it until a key is pressed.
  console.log(text)
  process.stdin.once('data', () => process.exit())
}
