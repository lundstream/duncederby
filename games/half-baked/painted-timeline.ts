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
 * Two clocks, never mixed: an `at` is always milliseconds from the release; what happens after the
 * verdict is a duration (AFTER_VERDICT) counted from `verdictAt`.
 */
import type { StudioReveal } from '../../client/src/kit/contract.ts'
import { hashSeed } from '@duncederby/shared/profile/rng.ts'
import { placesOf, placesWithBeat, worseThan80 } from './painted-reveal.ts'
import type { CutView } from './view.ts'

/** Milliseconds from the release, or between two beats before the verdict. */
export const BEATS = {
  /** The best boundary appears. */
  best: 800,
  /** The first names. */
  names: 1600,
  /** Between two batches of names. */
  batch: 500,
  /** From the final comparison to the verdict. */
  verdict: 600,
} as const

/** Milliseconds after the verdict. */
export const AFTER_VERDICT = {
  /** The gavel's one movement, out and back. Nothing moves once it is over. */
  gavel: 420,
} as const

/** At most this many batches of names before the final comparison. */
export const MAX_BATCHES = 3

/** Every `at` is in milliseconds from the release. */
export interface Timeline {
  race: boolean
  /** Places named together before the final comparison, the lowest-ranked first. */
  batches: Array<{ at: number; places: number[] }>
  /** The two best places are named together. */
  finalAt: number
  finalists: number[]
  verdictAt: number
  /** From here on the picture stands still. */
  settledAt: number
}

export function timelineOf(r: Pick<StudioReveal, 'rows' | 'counted'>): Timeline {
  const places = placesOf(r.rows)
  if (places.length < 2 || !r.counted) return { race: false, batches: [], finalAt: 0, finalists: places, verdictAt: 0, settledAt: 0 }
  const listed = placesWithBeat(r.rows)
  const lower = places
    .slice(2)
    .filter((p) => listed.has(p))
    .reverse()
  const count = Math.min(MAX_BATCHES, lower.length)
  const batches: Timeline['batches'] = []
  for (let i = 0, from = 0; i < count; i++) {
    // As even as possible, the larger batches first (they are the lowest-ranked).
    const size = Math.ceil((lower.length - from) / (count - i))
    batches.push({ at: BEATS.names + i * BEATS.batch, places: lower.slice(from, from + size) })
    from += size
  }
  const finalAt = BEATS.names + count * BEATS.batch
  const verdictAt = finalAt + BEATS.verdict
  return { race: true, batches, finalAt, finalists: places.slice(0, 2), verdictAt, settledAt: verdictAt + AFTER_VERDICT.gavel }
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

/** The gavel's furthest turn: small, and towards the block. */
const GAVEL_TURN = -0.2

export function momentAt(t: Timeline, ageMs: number, reduced: boolean): Moment {
  const verdict = ageMs >= t.verdictAt
  const batch = t.batches.filter((b) => ageMs >= b.at).at(-1)
  const calling = verdict ? [] : ageMs >= t.finalAt ? t.finalists : (batch?.places ?? [])
  const sinceBest = ageMs - BEATS.best
  const sinceVerdict = ageMs - t.verdictAt
  const swing = t.race && !reduced && sinceVerdict >= 0 && sinceVerdict < AFTER_VERDICT.gavel ? Math.sin((sinceVerdict / AFTER_VERDICT.gavel) * Math.PI) : 0
  return {
    best: !t.race || ageMs >= BEATS.best,
    glow: t.race && !reduced && sinceBest >= 0 && sinceBest < 700 ? sinceBest / 700 : null,
    calling: new Set(calling),
    verdict,
    suspense: t.race && ageMs < BEATS.names,
    gavel: swing === 0 ? 0 : swing * GAVEL_TURN,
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
