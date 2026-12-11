import type { Plugin } from 'vite'
import { rewriteApi } from './api.ts'

/** Adds the editor's local model endpoints to the Vite dev server. */
export function rewritePlugin(): Plugin {
  return {
    name: 'rewrite-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        rewriteApi(req, res, (message) => server.config.logger.warn(message)).then((answered) => answered || next(), next)
      })
    },
  }
}
