// Builds the app's main process into dist/main.js. The page has its own config at the top of the project.
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// The website's domain, or null. With one, an installed app checks downloads.<domain> for new versions.
const { domain } = JSON.parse(readFileSync(new URL('../../../distribution.json', import.meta.url), 'utf8')) as { domain: string | null }
const updates = domain ? { downloads: `https://downloads.${domain}`, website: `https://${domain}/#download` } : null

export default defineConfig({
  publicDir: false,
  // pnpm release sets PINCHWORD_MAC_SIGNED when it signs the Mac app with the Developer ID.
  define: { __UPDATES__: JSON.stringify(updates), __MAC_SIGNED__: JSON.stringify(process.env.PINCHWORD_MAC_SIGNED === 'true') },
  build: { ssr: 'electron/main.ts', outDir: 'dist', emptyOutDir: false, target: 'node24', rolldownOptions: { external: ['electron'], output: { entryFileNames: 'main.js' } } },
  ssr: { noExternal: true },
})
