/**
 * Seeds and profiles for test bots, shared by the bots that run inside the server (Rehearsal rooms,
 * the Try page) and the ones that join over sockets (`npm run rehearse`). Nothing here names a game.
 *
 * A bot's choices in a round depend only on the run's seed, the bot's number and the round's seed,
 * so the same round played again gives the same choices (the Try page's "Play this round again").
 */
import { hashSeed } from '../profile/rng.ts'

/** The seed of one bot's choices in one round: the same run seed, bot and round give the same choices. */
export function botRoundSeed(runSeed: number, bot: number, roundSeed: number): number {
  return hashSeed(`${runSeed}|bot|${bot}|${roundSeed}`)
}

export interface BotProfile {
  /** 0 (poor) to 1 (near perfect), passed to the game's bot. */
  skill: number
  /** Share of the round's clock the bot waits before it plays, from 0.15 to 0.6. */
  wait: number
}

/** A server-run bot's skill and pace, from its number alone (1, 2, 3 ...), so they repeat in every room. */
export function botProfile(bot: number): BotProfile {
  const s = hashSeed(`skill|${bot}`) % 1001
  const w = hashSeed(`wait|${bot}`) % 1001
  return { skill: s / 1000, wait: 0.15 + (0.45 * w) / 1000 }
}

/**
 * When a bot plays: its share of the clock, never later than 1 s before the deadline, and never later
 * than 2 s before the game's next checkpoint (a call at 60 s, for example).
 */
export function botDelayMs(durationMs: number, elapsedMs: number, checkpointsMs: readonly number[], wait: number): number {
  const left = durationMs - elapsedMs
  const nextCheckpoint = checkpointsMs.find((cp) => cp > elapsedMs)
  const budget = nextCheckpoint !== undefined ? nextCheckpoint - elapsedMs - 2000 : left - 1000
  return Math.max(200, Math.min(budget, Math.round(left * wait)))
}
