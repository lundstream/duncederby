/**
 * Half Baked's bot: it sees what a player sees (the cake from the round's seed), aims at the best
 * cut it can find on that cake, and misses by a seeded amount that shrinks with its skill. The same
 * seed and skill always give the same cut.
 */
import type { GameBot } from '@duncederby/shared/game/contract.ts'
import { createRng } from '@duncederby/shared/profile/rng.ts'
import { bestCut, generateCake } from './cake.ts'
import { judgeCut } from './scoring.ts'
import type { CutView, HalfBakedTask } from './view.ts'

/** Normally distributed number (mean 0, standard deviation 1) from a uniform generator. */
function gauss(next: () => number): number {
  const u = Math.max(1e-9, next())
  const v = next()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

/** The spread of the aim in columns: 0.3 at skill 1 (near perfect) to 15 at skill 0 (poor). */
export function aimSpread(skill: number): number {
  return 0.3 + (1 - Math.max(0, Math.min(1, skill))) * 14.7
}

const bot: GameBot = {
  submission(round) {
    const task = round.task as HalfBakedTask
    const cake = generateCake(task.cakeSeed)
    const best = bestCut(cake).cut
    const rng = createRng(round.seed >>> 0)
    const position = Math.max(0, Math.min(cake.width, best + Math.round(gauss(() => rng.next()) * aimSpread(round.skill))))
    return { position }
  },
  describe(entry) {
    const c = entry as CutView | null
    return c ? judgeCut(c.left, c.right).headline : 'no cut'
  },
}

export default bot
