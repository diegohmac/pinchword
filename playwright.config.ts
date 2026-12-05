import { defineConfig } from '@playwright/test'

// Its own port, so the tests can run while a dev server is open on 5173.
const port = Number(process.env.E2E_PORT ?? 5174)

// Uses the Chrome already installed on this Mac, so no browser download is needed.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: 'chrome',
    viewport: { width: 1100, height: 900 },
    launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
  },
  webServer: {
    command: `pnpm exec vite --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    env: { VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' },
  },
})
