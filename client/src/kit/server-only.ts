/**
 * A Vite plugin that keeps the games' server parts out of the browser: the build fails if any module
 * it bundles is a game's `server.ts` or any `*.server.ts` file. Answer keys and scoring live there,
 * so they can never reach the built bundle by an accidental import. (A failed build, not a silent
 * replacement: a client file that needs server code is a mistake to fix.)
 */
import type { Plugin } from 'vite'

const SERVER_FILE = /[\\/]games[\\/][^\\/]+[\\/](?:.*[\\/])?(?:server|[^\\/]+\.server)\.ts$/

export function isServerOnly(id: string): boolean {
  return SERVER_FILE.test(id.split('?')[0] ?? '')
}

export function serverOnly(): Plugin {
  return {
    name: 'duncederby-server-only',
    enforce: 'pre',
    load(id) {
      if (isServerOnly(id)) {
        this.error(`${id} is server-only (a game's server part): the browser bundle must never import it.`)
      }
      return null
    },
  }
}
