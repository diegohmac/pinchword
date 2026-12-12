// `pnpm dev`: opens Pinchword in its window with the page coming from Vite, so edits show up as they're saved.
// Closing the window ends it. Changes in electron/ need another `pnpm dev`.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { build, createServer } from 'vite'

// Outside Electron, its package is the path of the program to run.
const electron = createRequire(import.meta.url)('electron') as unknown as string
await build({ configFile: 'electron/vite.config.ts', logLevel: 'warn' })
const server = await createServer()
await server.listen()
const window = spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, PINCHWORD_DEV_PAGE: 'http://127.0.0.1:5173' } })
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => window.kill(signal))
window.on('exit', () => void server.close().finally(() => process.exit()))
