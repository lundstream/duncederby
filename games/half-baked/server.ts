/**
 * Half Baked on the server: one vertical cut through a seeded cake, scored by counting the cake's
 * pixels on each side (`splitAt`), exactly what the player sees. A participant locks one cut (a
 * column boundary); there are no other actions and no private answers.
 *
 * Outcome: rank = |left - right| in pixels (the same cake for everyone in a round, so pixels compare
 * directly); measure = |left - right| / (left + right), for comparisons across rounds of different
 * cake sizes. Equal deviations are a tie. Timing: only the locked cut counts, never when it came.
 */
import { defineGame, type Outcome, PlayerError, type SoloStep } from '@duncederby/shared/game/contract.ts'
import { hashSeed } from '@duncederby/shared/profile/rng.ts'
import { bestCut, type Cake, generateCake, splitAt } from './cake.ts'
import { facts } from './game.ts'
import type { CutView, HalfBakedShow, HalfBakedTask } from './view.ts'

export interface HalfBakedRound {
  seed: number
  cake: Cake
}

/** Ten cakes on rolling steps for solo play, the same for every player. */
export const SOLO_STEPS: readonly SoloStep[] = Array.from({ length: 10 }, (_, i) => ({ seed: hashSeed(`solo|${i + 1}`), label: `Cake ${i + 1}` }))

export function deviationOf(c: Pick<CutView, 'left' | 'right'>): number {
  return Math.abs(c.left - c.right)
}

export default defineGame<HalfBakedRound, CutView>({
  facts,
  steps: SOLO_STEPS,
  task: (seed) => ({ seed, cake: generateCake(seed) }),
  publicTask: (t): HalfBakedTask => ({ cakeSeed: t.seed }),
  submission(t, input) {
    const position = (input as { position?: unknown } | null)?.position
    if (!Number.isInteger(position) || (position as number) < 0 || (position as number) > t.cake.width) throw new PlayerError('That is not a cut on this cake.')
    const { left, right } = splitAt(t.cake, position as number)
    return { position: position as number, left, right }
  },
  resolve(_t, subs) {
    const out = new Map<string, Outcome>()
    for (const [id, c] of subs) {
      if (!c) out.set(id, null)
      else out.set(id, { rank: deviationOf(c), measure: { num: deviationOf(c), den: c.left + c.right } })
    }
    return out
  },
  lockedView: (_t, c) => ({ position: c.position }),
  entryView: (_t, c) => ({ position: c.position, left: c.left, right: c.right }),
  show(t, subs, _outcomes, ctx): HalfBakedShow {
    const spread = new Array<number>(t.cake.width + 1).fill(0)
    for (const [id, c] of subs) if (c && id !== ctx.host) spread[c.position] = (spread[c.position] as number) + 1
    const best = bestCut(t.cake).cut
    const split = splitAt(t.cake, best)
    return { optimum: { position: best, left: split.left, right: split.right }, spread }
  },
  logEntry(_t, c) {
    const d = deviationOf(c)
    return { position: c.position, left: c.left, right: c.right, deviation: d, share: Math.round((d / (c.left + c.right)) * 1e6) / 1e6 }
  },
})
