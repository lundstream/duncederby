/**
 * Hold My Chalk on the server: the desk from the seed, one locked press per participant, and the
 * outcome. A press is the elapsed time in whole milliseconds since that phone's own start cue; the
 * server checks its range and computes where the chalk was from the desk alone. It never takes a
 * position from a client.
 *
 * The clock is the room's, the same for every game: a press counts when it reaches the server before
 * the round's zero plus the grace window, whatever time it names. A client could name any time in the
 * range; for a party game that is accepted (decisions.md), there is no check against it.
 *
 * Outcome, a total order (lower rank is better, equal ranks tie, arrival never matters):
 * - a chalk on the desk: its distance to the edge in mm (0 on the very edge);
 * - a fallen chalk: the desk's length plus its overshoot, so every fall ranks below every chalk on
 *   the desk, and a smaller overshoot above a larger one;
 * - no press: "No entry", which the formats put last.
 * The measure is the same number over the desk's length, comparable across desks.
 */
import { defineGame, type Outcome, PlayerError, type SoloStep } from '@duncederby/shared/game/contract.ts'
import { hashSeed } from '@duncederby/shared/profile/rng.ts'
import { bestStop, type Desk, generateDesk, MAX_PRESS_MS, stopAt } from './desk.ts'
import { facts } from './game.ts'
import { BINS, type ChalkShow, type ChalkTask, type LockedStop, type StopView } from './view.ts'

export interface ChalkRound {
  seed: number
  desk: Desk
}

/** Ten desks on rolling steps for solo play, the same for every player. */
export const SOLO_STEPS: readonly SoloStep[] = Array.from({ length: 10 }, (_, i) => ({ seed: hashSeed(`chalk solo|${i + 1}`), label: `Desk ${i + 1}` }))

/** The rank of a stop: its distance on the desk, or the desk's length plus its overshoot once it fell. */
export function rankOf(desk: Pick<Desk, 'lengthMm'>, s: Pick<StopView, 'fell' | 'distanceMm'>): number {
  return s.fell ? desk.lengthMm + s.distanceMm : s.distanceMm
}

/** The press of an input, or a refusal: a whole number of milliseconds from 0 to MAX_PRESS_MS. */
export function pressOf(input: unknown): number {
  const ms = (input as { elapsedMs?: unknown } | null)?.elapsedMs
  if (typeof ms !== 'number' || !Number.isInteger(ms) || ms < 0 || ms > MAX_PRESS_MS) throw new PlayerError('That is not a press on this desk.')
  return ms
}

export default defineGame<ChalkRound, StopView>({
  facts,
  steps: SOLO_STEPS,
  task: (seed) => ({ seed, desk: generateDesk(seed) }),
  publicTask: (t): ChalkTask => ({ deskSeed: t.seed }),
  submission(t, input) {
    const elapsedMs = pressOf(input)
    return { elapsedMs, ...stopAt(t.desk, elapsedMs) }
  },
  resolve(t, subs) {
    const out = new Map<string, Outcome>()
    for (const [id, s] of subs) {
      if (!s) out.set(id, null)
      else {
        const rank = rankOf(t.desk, s)
        out.set(id, { rank, measure: { num: rank, den: t.desk.lengthMm } })
      }
    }
    return out
  },
  // Before the release its owner learns only that the press is in: the chalk is behind the books.
  lockedView: (): LockedStop => ({ stopped: true }),
  entryView: (_t, s): StopView => ({ elapsedMs: s.elapsedMs, positionMm: s.positionMm, fell: s.fell, distanceMm: s.distanceMm }),
  show(t, subs, _outcomes, ctx): ChalkShow {
    const bins = new Array<number>(BINS).fill(0)
    let fell = 0
    for (const [id, s] of subs) {
      if (!s || id === ctx.host) continue
      if (s.fell) fell++
      else {
        const bin = Math.min(BINS - 1, Math.floor((s.positionMm * BINS) / t.desk.lengthMm))
        bins[bin] = (bins[bin] as number) + 1
      }
    }
    const b = bestStop(t.desk)
    return { best: { elapsedMs: b.elapsedMs, positionMm: b.positionMm, fell: b.fell, distanceMm: b.distanceMm }, crowd: { bins, fell } }
  },
  logEntry: (_t, s) => ({ elapsedMs: s.elapsedMs, positionMm: s.positionMm, fell: s.fell, distanceMm: s.distanceMm }),
})
