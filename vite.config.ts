import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { rewriteApi } from './server/plugin.ts'

export default defineConfig({
  plugins: [react(), rewriteApi()],
  // Only this computer can reach the dev server and its model endpoint.
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts'] },
})
