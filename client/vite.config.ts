import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { ROOM_CODE_PATTERN } from '@duncederby/shared/room-code.ts'
import { profilePlugin } from './src/profile/vite/profile-plugin.ts'

const root = fileURLToPath(new URL('.', import.meta.url))
const SERVER = `http://localhost:${process.env.PORT ?? 8090}`

/**
 * The game's paths, the same as the server serves them in production:
 * /host and /host/<CODE> the host screen, /<CODE> the phone, /stats and /specimen.
 */
export function pagePath(path: string): string | null {
  const clean = path.split('?')[0]?.replace(/\/+$/, '') ?? ''
  if (clean === '/host' || /^\/host\/[A-Za-z]{4}$/.test(clean)) return '/host.html'
  if (clean === '/stats') return '/stats.html'
  if (clean === '/specimen') return '/specimen.html'
  const segment = clean.slice(1)
  if (ROOM_CODE_PATTERN.test(segment)) return '/play.html'
  return null
}

/** Dev server only: serve the right page for the game's paths. */
function gameRoutes(): Plugin {
  return {
    name: 'duncederby-routes',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const page = req.url ? pagePath(req.url) : null
        if (page) req.url = page
        next()
      })
    },
  }
}

export default defineConfig({
  root,
  plugins: [profilePlugin(), gameRoutes()],
  // `host: true` listens on all interfaces so a phone on the same network can open the dev server.
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/socket.io': { target: SERVER, ws: true },
      '/api': SERVER,
      '/health': SERVER,
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    // No data: URLs: the Content-Security-Policy allows files from this origin only.
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: {
        home: `${root}index.html`,
        host: `${root}host.html`,
        play: `${root}play.html`,
        stats: `${root}stats.html`,
        specimen: `${root}specimen.html`,
      },
    },
  },
})
