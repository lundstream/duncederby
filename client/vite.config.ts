import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { ROOM_CODE_PATTERN } from '@duncederby/shared/room-code.ts'
import { profilePlugin } from './src/profile/vite/profile-plugin.ts'
import { serverOnly } from './src/kit/server-only.ts'

const root = fileURLToPath(new URL('.', import.meta.url))
const SERVER = `http://localhost:${process.env.PORT ?? 8090}`

/**
 * The game's paths, the same as the server serves them in production: /host the organizer's page,
 * /<CODE> the phone, /stage/<CODE> the stage, /control/<CODE> the Host's controls, /specimen.
 * /stats is the server's (it checks the admin session), so the dev server forwards it.
 */
export function pagePath(path: string): string | null {
  const clean = path.split('?')[0]?.replace(/\/+$/, '') ?? ''
  if (clean === '/host') return '/host.html'
  if (/^\/stage\/[A-Za-z]{4}$/.test(clean)) return '/stage.html'
  if (/^\/control\/[A-Za-z]{4}$/.test(clean)) return '/control.html'
  if (clean === '/specimen') return '/specimen.html'
  // The Try page: the server serves it behind the admin session; here the page alone (its data needs the admin).
  if (clean === '/try') return '/try.html'
  if (/^\/solo\/[a-z][a-z0-9-]*\/\d+$/.test(clean)) return '/solo.html'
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
  plugins: [profilePlugin(), gameRoutes(), serverOnly()],
  // `host: true` listens on all interfaces so a phone on the same network can open the dev server.
  server: {
    // The games live next to the client (../games): the dev server may read them.
    fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/socket.io': { target: SERVER, ws: true },
      '/api': SERVER,
      '/health': SERVER,
      // The statistics pages need the server's admin check (and a built client).
      '/stats': SERVER,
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
        stage: `${root}stage.html`,
        control: `${root}control.html`,
        stats: `${root}stats.html`,
        admin: `${root}admin.html`,
        specimen: `${root}specimen.html`,
        solo: `${root}solo.html`,
        try: `${root}try.html`,
      },
    },
  },
})
