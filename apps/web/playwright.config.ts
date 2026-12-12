import { defineConfig } from '@playwright/test'

const port = 4322
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: 'e2e',
  reporter: 'list',
  use: {
    baseURL,
    channel: 'chrome',
    viewport: { width: 1100, height: 900 },
  },
  webServer: {
    command: `pnpm preview --host 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    env: { ASTRO_PREVIEW_BACKGROUND: '0' },
  },
})
