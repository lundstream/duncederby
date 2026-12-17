/**
 * The painted reveal as a function of time. Pure: the released round gives a fixed list of beats,
 * and the age of the reveal (the server's `revealAgeMs` plus the time since) says which have passed.
 * There are no timers to cancel: a repeated snapshot, a reconnect or a tab that comes back reads the
 * same beats at its own age, and the next round simply is not a reveal.
 *
 * A race is a round with at least two valid entries in at least two places. Only a race has
 * suspense: the cuts unnamed, then the best boundary, then the names from the back, the two best
 * places together, and the verdict. Any other round shows its result at once. The verdict is the
 * last beat: it stands until the organizer moves on.
 *
 * The names, the batches, the verdict and the gavel follow the studio's shared rhythm
 * (client/src/kit/painted-rhythm.ts); this game's own opening is the unnamed cuts and the best boundary.
 *
 * Two clocks, never mixed: an `at` is always milliseconds from the release; what happens after the
 * verdict is a duration (AFTER_VERDICT) counted from `verdictAt`.
 */
import type { StudioReveal } from '../../client/src/kit/contract.ts'
import { beatAt, MAX_BATCHES as SHARED_MAX_BATCHES, RHYTHM, type Rhythm, rhythmOf } from '../../client/src/kit/painted-rhythm.ts'
import { hashSeed } from '@duncederby/shared/profile/rng.ts'
import { worseThan80 } from './painted-reveal.ts'
import type { CutView } from './view.ts'

/** Milliseconds from the release, or between two beats before the verdict. */
export const BEATS = {
  /** The best boundary appears. */
  best: 800,
  /** The first names. */
  names: 1600,
  /** Between two batches of names. */
  batch: RHYTHM.batch,
  /** From the final comparison to the verdict. */
  verdict: RHYTHM.verdict,
} as const

/** Milliseconds after the verdict. */
export const AFTER_VERDICT = {
  /** The gavel's one movement, out and back. Nothing moves once it is over. */
  gavel: RHYTHM.gavel,
} as const

/** At most this many batches of names before the final comparison. */
export const MAX_BATCHES = SHARED_MAX_BATCHES

/** Every `at` is in milliseconds from the release. */
export type Timeline = Rhythm

export function timelineOf(r: Pick<StudioReveal, 'rows' | 'counted'>): Timeline {
  return rhythmOf(r, BEATS.names)
}

/** What stands on the board at one moment. */
export interface Moment {
  /** The best boundary is shown. */
  best: boolean
  /** How far into its short gold emphasis it is (0 to 1), or null outside it. */
  glow: number | null
  /** The places whose names are called out now: one batch, or the two best; empty otherwise. */
  calling: ReadonlySet<number>
  /** The verdict, the table and the summary are shown. */
  verdict: boolean
  /** The unnamed pause of a race. */
  suspense: boolean
  /** The gavel's turn, in radians. */
  gavel: number
}

export function momentAt(t: Timeline, ageMs: number, reduced: boolean): Moment {
  const beat = beatAt(t, ageMs, reduced)
  const sinceBest = ageMs - BEATS.best
  return {
    best: !t.race || ageMs >= BEATS.best,
    glow: t.race && !reduced && sinceBest >= 0 && sinceBest < 700 ? sinceBest / 700 : null,
    calling: beat.calling,
    verdict: beat.verdict,
    suspense: t.race && ageMs < BEATS.names,
    gavel: beat.gavel,
  }
}

/** The Judge raises an eyebrow with the verdict of a race in which a cut was worse than 80/20: never before it. */
export function judgeRaises(r: Pick<StudioReveal, 'rows'>, t: Timeline, ageMs: number): boolean {
  return t.race && ageMs >= t.verdictAt && r.rows.some((x) => x.place !== null && worseThan80(x.entry as CutView))
}

/**
 * The Presenter's short lines for the unnamed pause; null is silence. He never hints at a result he
 * cannot know. With the verdict the stage floor belongs to the round's summary.
 */
export const LINES = ['Deep breaths, everyone.', 'Hold your forks.', 'Nobody breathe on it.', 'This is the part I like.', null, null] as const

export function lineFor(seed: number): string | null {
  return LINES[hashSeed(`line|presenter|${seed}`) % LINES.length] as string | null
}
