import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { rewritePlugin } from './server/plugin.ts'

export default defineConfig({
  plugins: [react(), rewritePlugin()],
  // Only this computer can reach the dev server and its model endpoint.
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  // The icon opens this built page. It's in the repo, so opening Gestiq needs no packages, and the names
  // stay the same so a change shows up as a change. The server takes the hand files from public/ itself.
  build: {
    outDir: 'page',
    copyPublicDir: false,
    // The licences of the packages inside app.js, which have to travel with it.
    license: { fileName: 'licenses.md' },
    chunkSizeWarningLimit: 1000,
    rolldownOptions: { output: { entryFileNames: 'assets/app.js', assetFileNames: 'assets/app[extname]' } },
  },
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'desktop/**/*.test.ts'] },
})
