/**
 * The rhythm of a painted Party reveal, shared by every game that opts into the studio, so that the
 * show feels like one show: after the game's own opening, the names from the worst place upwards in at
 * most three batches, the two best places together, the verdict, and the Judge's one gavel strike.
 *
 * Pure: the released rows give a fixed list of beats, and the reveal's age says which have passed. A
 * game decides when its names begin (`namesAt`, milliseconds from the release) and what its own opening
 * shows; everything after that is the same for every game.
 *
 * A race is a counted round with valid entries in at least two places. Only a race has names, batches
 * and a gavel; any other round shows its verdict at once.
 */
import type { StudioReveal } from './contract.ts'

type Rows = StudioReveal['rows']

/** Milliseconds between two beats of the names, and after the verdict. */
export const RHYTHM = {
  /** Between two batches of names. */
  batch: 500,
  /** From the final comparison to the verdict. */
  verdict: 600,
  /** The gavel's one movement, out and back. Nothing moves once it is over. */
  gavel: 420,
} as const

/** The rhythm's three intervals: between batches, from the two best to the verdict, the gavel's movement. */
export type Pace = { readonly batch: number; readonly verdict: number; readonly gavel: number }

/** At most this many batches of names before the final comparison. */
export const MAX_BATCHES = 3

/** The gavel's furthest turn: small, and towards the block. */
const GAVEL_TURN = -0.2

/** The rows with a valid entry. A missing entry has no place and is never treated as an entry. */
const valid = (rows: Rows): Rows => rows.filter((r) => r.place !== null && r.entry !== null)

/** The distinct places with a valid entry, best first. */
export function placesOf(rows: Rows): number[] {
  return [...new Set(valid(rows).map((r) => r.place as number))].sort((a, b) => a - b)
}

/**
 * The places that can have a beat of their own before the final comparison. The round's list is counted in
 * lines: the entries, then a heading and the missing entries. With more than nine lines only the places in
 * the first eight get a beat, so a large room's reveal is no longer than a small one's.
 */
export function placesWithBeat(rows: Rows, lines = 9): Set<number> {
  const entries = valid(rows)
  const missing = rows.length - entries.length
  const all = entries.length + (missing ? missing + 1 : 0) <= lines
  return new Set((all ? entries : entries.slice(0, lines - 1)).map((r) => r.place as number))
}

/** Every `at` is in milliseconds from the release. */
export interface Rhythm {
  race: boolean
  /** Places named together before the final comparison, the lowest-ranked first. */
  batches: Array<{ at: number; places: number[] }>
  /** The two best places are named together. */
  finalAt: number
  finalists: number[]
  verdictAt: number
  /** From here on the picture stands still. */
  settledAt: number
  /** How long the gavel moves, from `verdictAt`. */
  gavelMs: number
}

/**
 * The beats of the names and the verdict when the names begin `namesAt` ms after the release. Without a
 * race every beat is at 0, or at `quietAt` when the game's opening still plays (a roll to watch). `pace` is the
 * studio's own unless a game needs a quicker one (a reveal that must fit a time); the order of the beats is the same.
 */
export function rhythmOf(r: Pick<StudioReveal, 'rows' | 'counted'>, namesAt: number, quietAt = 0, pace: Pace = RHYTHM): Rhythm {
  const places = placesOf(r.rows)
  if (places.length < 2 || !r.counted)
    return { race: false, batches: [], finalAt: quietAt, finalists: places, verdictAt: quietAt, settledAt: quietAt, gavelMs: pace.gavel }
  const listed = placesWithBeat(r.rows)
  const lower = places
    .slice(2)
    .filter((p) => listed.has(p))
    .reverse()
  const count = Math.min(MAX_BATCHES, lower.length)
  const batches: Rhythm['batches'] = []
  for (let i = 0, from = 0; i < count; i++) {
    // As even as possible, the larger batches first (they are the lowest-ranked).
    const size = Math.ceil((lower.length - from) / (count - i))
    batches.push({ at: namesAt + i * pace.batch, places: lower.slice(from, from + size) })
    from += size
  }
  const finalAt = namesAt + count * pace.batch
  const verdictAt = finalAt + pace.verdict
  return { race: true, batches, finalAt, finalists: places.slice(0, 2), verdictAt, settledAt: verdictAt + pace.gavel, gavelMs: pace.gavel }
}

/** What the rhythm puts on the board at one moment. */
export interface Beat {
  /** The places whose names are called out now: one batch, or the two best; empty otherwise. */
  calling: ReadonlySet<number>
  /** The verdict is shown. */
  verdict: boolean
  /** The gavel's turn, in radians (0 at rest). */
  gavel: number
}

export function beatAt(t: Rhythm, ageMs: number, reduced: boolean): Beat {
  const verdict = ageMs >= t.verdictAt
  const batch = t.batches.filter((b) => ageMs >= b.at).at(-1)
  const calling = verdict ? [] : ageMs >= t.finalAt ? t.finalists : (batch?.places ?? [])
  const sinceVerdict = ageMs - t.verdictAt
  const swing = t.race && !reduced && sinceVerdict >= 0 && sinceVerdict < t.gavelMs ? Math.sin((sinceVerdict / t.gavelMs) * Math.PI) : 0
  return { calling: new Set(calling), verdict, gavel: swing === 0 ? 0 : swing * GAVEL_TURN }
}
