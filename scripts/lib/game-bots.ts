/**
 * The games' bots for scripts that play over sockets (npm run rehearse, the tests): a bot module is
 * `games/<id>/bot.ts`, found by the game id the server names in each round. Nothing here names a game.
 */
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { GameBot } from '../../shared/src/game/contract.ts'
import { hashSeed } from '../../shared/src/profile/rng.ts'

export const GAMES_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../games')

const cache = new Map<string, Promise<GameBot | null>>()

/** The game's bot, or null when the game has none. */
export function loadBot(game: string): Promise<GameBot | null> {
  let b = cache.get(game)
  if (!b) {
    const file = join(GAMES_DIR, game, 'bot.ts')
    b =
      /^[a-z][a-z0-9-]*$/.test(game) && existsSync(file)
        ? import(pathToFileURL(file).href).then((m: { default?: GameBot }) => m.default ?? null)
        : Promise.resolve(null)
    cache.set(game, b)
  }
  return b
}

/** The seed of one bot's choices in one round: the same run seed, bot and round give the same choices. */
export function botRoundSeed(runSeed: number, bot: number, roundSeed: number): number {
  return hashSeed(`${runSeed}|bot|${bot}|${roundSeed}`)
}
