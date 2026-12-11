// The Gestiq icon on the desktop. It runs a small launcher kept outside this folder (in the Mac app itself,
// or in the computer's folder for app data), so it can still say what's wrong when this folder has moved.
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Cli } from '../src/lib/engines.ts'

const HERE = import.meta.dirname
const BUNDLE_ID = 'io.github.diegohmac.gestiq'

const TAKEN = 'There’s already something called Gestiq on your desktop, and it isn’t this app. Move or rename it, then run this again.'

/** What putIcon keeps in the folder for app data on Windows and Linux. */
const DATA_FILES = ['launch.mjs', 'launch.sh', 'icon.ico', 'icon.png']

type Target = { folder: string; node: string; path: string; cli: Cli }

const shellQuote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`

/** The launcher for this system, with where to find things filled in. */
export function launcher(file: 'launch.sh' | 'launch.mjs', { folder, node, path, cli }: Target): string {
  const values: Record<string, string> = { FOLDER: folder, NODE: node, PATH: path, CLI: cli }
  const text = readFileSync(join(HERE, file), 'utf8').replaceAll('\r\n', '\n')
  return file === 'launch.sh'
    ? text.replace(/@(\w+)@/g, (_, name: string) => shellQuote(values[name]!))
    : text.replace(/'@(\w+)@'/g, (_, name: string) => JSON.stringify(values[name]!))
}

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Gestiq</string>
  <key>CFBundleIdentifier</key><string>${BUNDLE_ID}</string>
  <key>CFBundleExecutable</key><string>Gestiq</string>
  <key>CFBundleIconFile</key><string>Gestiq</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <!-- It only opens the browser, so it shows no Dock icon of its own. -->
  <key>LSUIElement</key><true/>
  <!-- The program is a script. Without this, a Mac with Apple silicon can ask to install Rosetta. -->
  <key>LSArchitecturePriority</key><array><string>arm64</string><string>x86_64</string></array>
</dict></plist>
`

/** A line of a .desktop file that runs the launcher. */
export const desktopEntry = (data: string) => `[Desktop Entry]
Type=Application
Name=Gestiq
Comment=Edit your writing with your hands
Exec=/bin/sh "${join(data, 'launch.sh').replace(/["`$\\]/g, '\\\\$&').replaceAll('%', '%%')}"
Icon=${join(data, 'icon.png')}
Terminal=false
Categories=Utility;
`

export const cmdFile = (node: string, script: string) =>
  ['@echo off', 'chcp 65001 >nul', `start "Gestiq" /min "${node.replaceAll('%', '%%')}" "${script.replaceAll('%', '%%')}"`, ''].join('\r\n')

/** Runs a PowerShell script, with values passed beside it so none of them can be read as code. Null when it fails. */
function powershell(script: string, values: Record<string, string> = {}): string | null {
  const { status, stdout } = spawnSync('powershell.exe', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`], {
    env: { ...process.env, ...values }, encoding: 'utf8', windowsHide: true,
  })
  return status === 0 ? stdout.trim() : null
}

/** The desktop's folder from what `reg query` prints, with names like %USERPROFILE% filled in. */
export function desktopFromRegistry(printed: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const value = /^\s*Desktop\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(printed)?.[1]
  return value?.replace(/%([^%]+)%/g, (whole, name: string) => env[name] ?? whole) ?? null
}

/** Asked, not assumed: OneDrive moves the desktop, and its name changes with the language. */
function windowsDesktop(): string {
  const asked = powershell(`[Environment]::GetFolderPath('Desktop')`)
  if (asked) return asked
  // Some computers don't let PowerShell answer. The registry knows too, and 65001 makes it print UTF-8.
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders'
  const { stdout } = spawnSync('cmd.exe', ['/d', '/s', '/c', `"chcp 65001 >nul & reg query "${key}" /v Desktop"`], {
    encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true,
  })
  return desktopFromRegistry(stdout ?? '') ?? join(homedir(), 'Desktop')
}

/** Whether what's at this path was put there by Gestiq. */
function isOurs(path: string): boolean {
  const file = path.endsWith('.app') ? join(path, 'Contents', 'Info.plist') : path
  if (!existsSync(file)) return false
  const data = readFileSync(file)
  return [BUNDLE_ID, 'launch.mjs', 'gestiq/launch.sh'].some((mark) => data.includes(mark) || data.includes(Buffer.from(mark, 'utf16le')))
}

type Places = { icons: string[]; data: string | null; launcher: string; onDesktop: boolean }

/** Where the icon goes. `data` holds the launcher where the icon can't hold it itself. */
function places(): Places {
  const home = homedir()
  if (process.platform === 'darwin') {
    const app = join(home, 'Desktop', 'Gestiq.app')
    return { icons: [app], data: null, launcher: join(app, 'Contents', 'MacOS', 'Gestiq'), onDesktop: true }
  }
  if (process.platform === 'win32') {
    const desktop = windowsDesktop()
    const data = join(process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'Gestiq')
    return { icons: [join(desktop, 'Gestiq.lnk'), join(desktop, 'Gestiq.cmd')], data, launcher: join(data, 'launch.mjs'), onDesktop: true }
  }
  const share = process.env.XDG_DATA_HOME || join(home, '.local', 'share')
  const data = join(share, 'gestiq')
  const asked = spawnSync('xdg-user-dir', ['DESKTOP'], { encoding: 'utf8' }).stdout?.trim()
  const desktop = asked && asked !== home ? asked : join(home, 'Desktop')
  const onDesktop = existsSync(desktop)
  return {
    icons: [...(onDesktop ? [join(desktop, 'gestiq.desktop')] : []), join(share, 'applications', 'gestiq.desktop')],
    data, launcher: join(data, 'launch.sh'), onDesktop,
  }
}

/** Fails when the desktop has something else by this name, before anything is changed. */
export function checkDesktop() {
  if (places().icons.some((icon) => existsSync(icon) && !isOurs(icon))) throw new Error(TAKEN)
}

/** The CLI chosen when the icon was last made. */
export function iconCli(): Cli | null {
  const { launcher } = places()
  const cli = existsSync(launcher) && /REWRITE_CLI\s*=\s*['"](claude|codex)['"]/.exec(readFileSync(launcher, 'utf8'))?.[1]
  return (cli || null) as Cli | null
}

/** Makes the icon, or makes it again. Returns where it is, in words. */
export function putIcon(folder: string, cli: Cli): string {
  checkDesktop()
  const at = places()
  const target: Target = { folder, cli, node: process.execPath, path: process.env.PATH ?? '' }
  for (const icon of at.icons) rmSync(icon, { recursive: true, force: true })
  if (process.platform === 'darwin') {
    const contents = join(at.icons[0]!, 'Contents')
    mkdirSync(join(contents, 'MacOS'), { recursive: true })
    mkdirSync(join(contents, 'Resources'))
    writeFileSync(join(contents, 'Info.plist'), PLIST)
    copyFileSync(join(HERE, 'icon.icns'), join(contents, 'Resources', 'Gestiq.icns'))
    writeFileSync(at.launcher, launcher('launch.sh', target), { mode: 0o755 })
    return 'on your desktop'
  }
  mkdirSync(at.data!, { recursive: true })
  if (process.platform === 'win32') {
    writeFileSync(at.launcher, launcher('launch.mjs', target))
    const image = join(at.data!, 'icon.ico')
    copyFileSync(join(HERE, 'icon.ico'), image)
    const [link, cmd] = at.icons as [string, string]
    // 7 is a minimised window.
    const made = powershell(
      '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:GESTIQ_LINK); $s.TargetPath = $env:GESTIQ_NODE; $s.Arguments = \'"\' + $env:GESTIQ_SCRIPT + \'"\'; $s.IconLocation = $env:GESTIQ_ICON; $s.WindowStyle = 7; $s.Save()',
      { GESTIQ_LINK: link, GESTIQ_NODE: process.execPath, GESTIQ_SCRIPT: at.launcher, GESTIQ_ICON: image },
    )
    // Some computers don't let PowerShell make shortcuts. This one works the same, without the picture.
    if (made === null || !existsSync(link)) writeFileSync(cmd, cmdFile(process.execPath, at.launcher))
    return 'on your desktop'
  }
  writeFileSync(at.launcher, launcher('launch.sh', target))
  copyFileSync(join(HERE, 'icon.png'), join(at.data!, 'icon.png'))
  for (const icon of at.icons) {
    mkdirSync(join(icon, '..'), { recursive: true })
    writeFileSync(icon, desktopEntry(at.data!))
    chmodSync(icon, 0o755)
  }
  if (!at.onDesktop) return 'in your apps menu'
  // Ubuntu asks before it opens a desktop icon unless it's marked as trusted.
  try {
    execFileSync('gio', ['set', at.icons[0]!, 'metadata::trusted', 'true'], { stdio: 'ignore' })
  } catch {
    // Not a GNOME desktop.
  }
  return 'on your desktop'
}

/** Takes away what putIcon made, and nothing else. */
export function removeIcon() {
  const { icons, data } = places()
  for (const icon of icons) if (isOurs(icon)) rmSync(icon, { recursive: true, force: true })
  if (!data || !existsSync(data)) return
  // Only the files putIcon writes there. Anything else in that folder isn't Gestiq's to delete.
  for (const file of DATA_FILES) rmSync(join(data, file), { force: true })
  if (!readdirSync(data).length) rmdirSync(data)
}
