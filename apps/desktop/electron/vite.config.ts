// Builds the app's main process into dist/main.js. The page has its own config at the top of the project.
import { defineConfig } from 'vite'

export default defineConfig({
  publicDir: false,
  build: { ssr: 'electron/main.ts', outDir: 'dist', emptyOutDir: false, target: 'node24', rolldownOptions: { external: ['electron'], output: { entryFileNames: 'main.js' } } },
  ssr: { noExternal: true },
})
