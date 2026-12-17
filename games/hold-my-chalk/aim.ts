/**
 * How the bot aims and misjudges (DOM-free, so the 1,000-desk report and the tests use the bot's own
 * arithmetic): a skilled bot aims a few millimetres short of the edge and misjudges by a few tens of
 * milliseconds; a poor one aims well short and misjudges by a quarter of a second. Only additions and
 * multiplications of seeded numbers: the same press on every engine.
 */
import { createRng, type Rng } from '@duncederby/shared/profile/rng.ts'
import { firstMsAt, generateDesk } from './desk.ts'

/** About normally distributed (mean 0, deviation 1): the sum of four uniform numbers, centred and scaled. */
function wobble(rng: Rng): number {
  return (rng.next() + rng.next() + rng.next() + rng.next() - 2) * 1.7320508
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))

/** How far short of the edge a bot of this skill aims, in mm, before its own variety: 8 at skill 1, 160 at skill 0. */
export function aimShort(skill: number): number {
  return 8 + (1 - clamp01(skill)) * 152
}

/** The spread of a bot's timing in ms: 35 at skill 1, 255 at skill 0. */
export function timingSpread(skill: number): number {
  return 35 + (1 - clamp01(skill)) * 220
}

/** The press a bot makes, from the desk's seed, its own seed and its skill. */
export function botPress(deskSeed: number, seed: number, skill: number): number {
  const desk = generateDesk(deskSeed)
  const rng = createRng(seed >>> 0)
  const short = Math.max(0, Math.round(aimShort(skill) * (0.6 + 0.8 * rng.next())))
  const aimAt = firstMsAt(desk, desk.lengthMm - short) ?? desk.edgeMs - 1
  const t = Math.round(aimAt + wobble(rng) * timingSpread(skill))
  return Math.max(0, Math.min(desk.edgeMs + 2000, t))
}
