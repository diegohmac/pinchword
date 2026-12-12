// Builds the app's main process into dist/main.js. The page has its own config at the top of the project.
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// With a GitHub repo, an installed app checks its releases for new versions. A Mac that can't update itself is sent
// to the website's downloads, or to the newest release's page without a domain.
const { domain, repo } = JSON.parse(readFileSync(new URL('../../../distribution.json', import.meta.url), 'utf8')) as { domain: string | null; repo: string | null }
const releases = repo ? `https://github.com/${repo}/releases` : null
const updates = releases ? { downloads: releases, website: domain ? `https://${domain}/#download` : `${releases}/latest` } : null

export default defineConfig({
  publicDir: false,
  // pnpm release sets PINCHWORD_MAC_SIGNED when it signs the Mac app with the Developer ID.
  define: { __UPDATES__: JSON.stringify(updates), __MAC_SIGNED__: JSON.stringify(process.env.PINCHWORD_MAC_SIGNED === 'true') },
  build: { ssr: 'electron/main.ts', outDir: 'dist', emptyOutDir: false, target: 'node24', rolldownOptions: { external: ['electron'], output: { entryFileNames: 'main.js' } } },
  ssr: { noExternal: true },
})
