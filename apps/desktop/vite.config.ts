import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { rewritePlugin } from './server/plugin.ts'

export default defineConfig({
  plugins: [react(), rewritePlugin()],
  // Only this computer can reach the dev server and its model endpoint.
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: {
    outDir: 'dist/page',
    // The licences of the packages inside app.js, which have to travel with it.
    license: { fileName: 'licenses.md' },
    chunkSizeWarningLimit: 1000,
  },
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'electron/**/*.test.ts', 'scripts/**/*.test.ts'] },
})
