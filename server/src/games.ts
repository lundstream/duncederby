/**
 * The games on this server, found by reading the games folder at start: every folder
 * `games/<id>/` with a `server.ts` is a game. Nothing here names a game; adding one is adding a
 * folder, and removing a folder removes the game (its history in the log stays readable).
 *
 * Folders starting with `_` or `.` are skipped. A folder without `server.ts` is skipped with a
 * warning; a game whose definition is incomplete stops the server with the problems, so a broken
 * game is found at start and not by a player.
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { type GameBot, type GameServer, gameProblems } from '@duncederby/shared/game/contract.ts'

/** The repository's games folder (also /app/games in the Docker image). */
export const DEFAULT_GAMES_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../games')

export interface GameRegistry {
  readonly dir: string
  get(id: string): GameServer | undefined
  /** Every game, sorted by id. */
  list(): GameServer[]
  /** The game's bot (`bot.ts`), loaded on first use; null when the game has none. */
  bot(id: string): Promise<GameBot | null>
}

export class GameLoadError extends Error {}

export async function loadGames(dir: string = DEFAULT_GAMES_DIR, options: { quiet?: boolean } = {}): Promise<GameRegistry> {
  const games = new Map<string, GameServer>()
  const problems: string[] = []
  const folders = existsSync(dir) ? readdirSync(dir).filter((f) => !f.startsWith('_') && !f.startsWith('.') && statSync(join(dir, f)).isDirectory()) : []
  for (const folder of folders.sort()) {
    const entry = join(dir, folder, 'server.ts')
    if (!existsSync(entry)) {
      if (!options.quiet) console.warn(`[games] games/${folder} has no server.ts: skipped`)
      continue
    }
    const mod = (await import(pathToFileURL(entry).href)) as { default?: GameServer }
    const p = gameProblems(mod.default, folder)
    if (p.length) problems.push(...p)
    else games.set(folder, mod.default as GameServer)
  }
  if (problems.length) throw new GameLoadError(`Some games are not complete:\n- ${problems.join('\n- ')}`)
  return registryOf(dir, games)
}

/** A registry over games already loaded (tests). */
export function registryOf(dir: string, games: ReadonlyMap<string, GameServer>): GameRegistry {
  const bots = new Map<string, Promise<GameBot | null>>()
  return {
    dir,
    get: (id) => games.get(id),
    list: () => [...games.values()].sort((a, b) => (a.facts.id < b.facts.id ? -1 : 1)),
    bot(id) {
      let b = bots.get(id)
      if (!b) {
        const file = join(dir, id, 'bot.ts')
        b = existsSync(file) && games.has(id) ? import(pathToFileURL(file).href).then((m: { default?: GameBot }) => m.default ?? null) : Promise.resolve(null)
        bots.set(id, b)
      }
      return b
    },
  }
}
