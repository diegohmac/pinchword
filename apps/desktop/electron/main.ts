// The Pinchword app: one window with the page in it. The page runs sandboxed, has no access to Node, and gets
// its files and its versions only through electron/page.ts.
import { app, autoUpdater, BrowserWindow, Menu, nativeTheme, protocol, session, shell, systemPreferences, type MenuItemConstructorOptions } from 'electron'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { anyRuns, resolveCli, stopRuns } from '../server/cli.ts'
import { INSTALL_PAGES } from '../src/lib/engines.ts'
import { stageWithSquirrel } from './macUpdate.ts'
import { ORIGIN, pageServer } from './page.ts'
import mlDsa65 from './release-mldsa65-public.pem?raw'
import ed25519 from './release-public.pem?raw'
import { findCliFolders } from './shellPath.ts'
import { CHECK_EVERY_MS, createUpdates, type Updates } from './updates.ts'

/** Where updates come from, set from distribution.json when the app is built. Null without a repo. */
declare const __UPDATES__: { downloads: string; website: string } | null
/** Whether pnpm release signed this build with the Developer ID, which lets a Mac update itself. */
declare const __MAC_SIGNED__: boolean

const mac = process.platform === 'darwin'
/** `pnpm dev` runs the page from Vite. An installed app never does. */
const devPage = app.isPackaged ? undefined : process.env.PINCHWORD_DEV_PAGE
const origin = devPage ?? ORIGIN
/** The installer gives an installed app its icon. Running from the code, Electron would show its own. */
const devIcon = app.isPackaged ? undefined : join(app.getAppPath(), 'electron', 'icon.png')
// Running from the code keeps its text and settings apart from the installed app's.
if (!app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), 'Pinchword Dev'))

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

const ours = (url: string) => {
  const { protocol: scheme, host } = new URL(url)
  return `${scheme}//${host}` === origin
}

/** Whether the system lets Pinchword use the camera. A Mac asks the person the first time. */
async function cameraAllowed(): Promise<boolean> {
  // The tests' camera is a fake, so there's nothing to ask for.
  if (!app.isPackaged && app.commandLine.hasSwitch('use-fake-device-for-media-stream')) return true
  if (mac) return systemPreferences.askForMediaAccess('camera')
  return process.platform !== 'win32' || systemPreferences.getMediaAccessStatus('camera') !== 'denied'
}

function guard() {
  const { defaultSession } = session
  // The page has no reason to load anything from anywhere else, so it can't.
  defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const local = /^(data|blob|devtools):/.test(details.url)
    const reload = devPage !== undefined && details.url.startsWith(devPage.replace('http', 'ws'))
    callback({ cancel: !local && !reload && !ours(details.url) })
  })
  // The camera without sound, and Copy text. Nothing else.
  defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    if (!ours(details.requestingUrl)) return callback(false)
    if (permission === 'clipboard-sanitized-write') return callback(true)
    const types = 'mediaTypes' in details ? details.mediaTypes : undefined
    if (permission !== 'media' || types?.length !== 1 || types[0] !== 'video') return callback(false)
    cameraAllowed().then(callback, () => callback(false))
  })
  defaultSession.setPermissionCheckHandler((_contents, permission, from, details) =>
    ours(from) && (permission === 'clipboard-sanitized-write' || (permission === 'media' && details.mediaType === 'video')))
}

/**
 * The updater, in an installed app built for a repo. Running from the code, the end to end tests can point
 * it at their own server and keys instead. Its requests go through a session of their own, since the window's
 * refuses everything that isn't the page.
 */
function startUpdates(): Updates | null {
  const test = !app.isPackaged && process.env.PINCHWORD_UPDATES_URL
    ? { downloads: process.env.PINCHWORD_UPDATES_URL, website: process.env.PINCHWORD_UPDATES_SITE ?? '', keys: { ed25519: process.env.PINCHWORD_UPDATES_KEY ?? '', mlDsa65: process.env.PINCHWORD_UPDATES_KEY_MLDSA65 ?? '' } }
    : null
  const config = test ?? (app.isPackaged && __UPDATES__ ? { ...__UPDATES__, keys: { ed25519, mlDsa65 } } : null)
  if (!config) return null
  const network = session.fromPartition('updates')
  const found = createUpdates({
    platform: process.platform,
    version: app.getVersion(),
    downloads: config.downloads,
    website: config.website,
    publicKeys: config.keys,
    folder: join(app.getPath('temp'), 'Pinchword update'),
    fetch: (url, init) => network.fetch(url, { ...init, cache: 'no-store' }),
    run: (file, args) => spawn(file, args, { detached: true, stdio: 'ignore' }).unref(),
    openExternal: (url) => void shell.openExternal(url),
    stageMac: mac && app.isPackaged && __MAC_SIGNED__ ? (zip) => stageWithSquirrel(autoUpdater, zip) : undefined,
    warn: (message) => console.warn(message),
  })
  void found.clear().then(found.check)
  setInterval(() => void found.check(), CHECK_EVERY_MS).unref()
  return found
}

function menu() {
  const view: MenuItemConstructorOptions = {
    label: 'View',
    submenu: [
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
      ...(app.isPackaged ? [] : [{ type: 'separator' } as const, { role: 'reload' } as const, { role: 'toggleDevTools' } as const]),
    ],
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: mac ? 'appMenu' : 'fileMenu' }, { role: 'editMenu' }, view, { role: 'windowMenu' }]))
}

function openWindow() {
  const window = new BrowserWindow({
    // Shown once it fills the screen, so it doesn't appear small first. The size is where un-maximizing returns to.
    title: 'Pinchword', width: 1200, height: 840, minWidth: 480, minHeight: 400, show: false,
    // The page's own paper, so the window doesn't flash while it loads.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#16171a' : '#fbfaf6',
    // On Windows the menu shows when Alt is pressed.
    autoHideMenuBar: true,
    ...(devIcon && { icon: devIcon }),
    // Macs check spelling themselves. Elsewhere Electron would download a dictionary from Google.
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: !app.isPackaged, spellcheck: mac },
  })
  const { webContents } = window
  // The page can't leave the app. It can only ask for a CLI's install guide, which opens in the browser.
  webContents.setWindowOpenHandler(({ url }) => {
    if (Object.values(INSTALL_PAGES).includes(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  webContents.on('will-navigate', (event) => ours(event.url) || event.preventDefault())
  // Electron has no right click menu of its own.
  webContents.on('context-menu', (_event, { editFlags, isEditable, selectionText, misspelledWord, dictionarySuggestions }) => {
    if (!isEditable && !selectionText) return
    const spelling = misspelledWord ? dictionarySuggestions.map((word) => ({ label: word, click: () => webContents.replaceMisspelling(word) })) : []
    Menu.buildFromTemplate([
      ...spelling, ...(spelling.length ? [{ type: 'separator' } as const] : []),
      { role: 'cut', enabled: editFlags.canCut }, { role: 'copy', enabled: editFlags.canCopy }, { role: 'paste', enabled: editFlags.canPaste },
      { type: 'separator' }, { role: 'selectAll' },
    ]).popup({ window })
  })
  window.maximize()
  window.show()
  void window.loadURL(`${origin}/`)
}

// A second copy would show the same text and overwrite the first one's, so it brings that one forward.
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows()
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  let updates: Updates | null = null
  app.on('window-all-closed', () => app.quit())
  // Last thing before the app is gone: a downloaded update installs now.
  app.on('quit', () => updates?.installOnQuit())
  app.on('will-quit', (event) => {
    if (!anyRuns()) return
    // Wait for Claude Code or Codex to be gone, so nothing outlives the app. Quitting again only works
    // once this event is over.
    event.preventDefault()
    void stopRuns().then(() => setImmediate(() => app.quit()))
  })
  // Requests to the app wait for the shell's PATH. Coming back to the window asks again while a CLI is
  // missing, since installing one can add a folder, but not more than every 10 seconds.
  let cliFolders = app.isPackaged ? findCliFolders() : Promise.resolve()
  let askedAt = Date.now()
  app.on('browser-window-focus', () => {
    if (!app.isPackaged || Date.now() - askedAt < 10_000 || (resolveCli('claude') && resolveCli('codex'))) return
    askedAt = Date.now()
    cliFolders = cliFolders.then(() => findCliFolders(true))
  })
  const ready = () => cliFolders
  void app.whenReady().then(() => {
    if (mac && devIcon) app.dock?.setIcon(devIcon)
    updates = startUpdates()
    const restart = {
      current: () => updates?.current() ?? null,
      apply: () => {
        if (!updates?.apply()) return
        // macOS's updater restarts into the new version itself. Its own quit can't wait for a CLI, so those stop first.
        if (mac) void stopRuns().then(() => autoUpdater.quitAndInstall())
        else app.quit()
      },
    }
    protocol.handle('app', pageServer(join(import.meta.dirname, 'page'), ready, restart))
    guard()
    menu()
    openWindow()
  })
}
