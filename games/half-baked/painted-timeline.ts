/**
 * The painted reveal as a function of time. Pure: the released round gives a fixed list of beats,
 * and the age of the reveal (the server's `revealAgeMs` plus the time since) says which have passed.
 * There are no timers to cancel: a repeated snapshot, a reconnect or a tab that comes back reads the
 * same beats at its own age, and the next round simply is not a reveal.
 *
 * A race is a round with at least two valid entries in at least two places. Only a race has
 * suspense: the cuts unnamed, then the best boundary, then the names from the back, the two best
 * places together, and the verdict. Any other round shows its result at once.
 */
import type { StudioReveal } from '../../client/src/kit/contract.ts'
import { hashSeed } from '@duncederby/shared/profile/rng.ts'
import { placesOf, railRows } from './painted-reveal.ts'
import type { CutView } from './view.ts'

/** Milliseconds from the release, or between two beats. */
export const BEATS = {
  /** The best boundary appears. */
  best: 800,
  /** The first names. */
  names: 1600,
  /** Between two batches of names. */
  batch: 500,
  /** From the final comparison to the verdict. */
  verdict: 600,
  /** The verdict stands this long before the standings. */
  hold: 1500,
  /** A round without a race shows its result this long before the standings. */
  plain: 3000,
  /** The gavel's one movement, out and back. */
  gavel: 420,
} as const

/** At most this many batches of names before the final comparison. */
export const MAX_BATCHES = 3

export interface Timeline {
  race: boolean
  /** Places named together before the final comparison, the lowest-ranked first. */
  batches: Array<{ at: number; places: number[] }>
  /** The two best places are named together. */
  finalAt: number
  finalists: number[]
  verdictAt: number
  standingsAt: number
}

export function timelineOf(r: Pick<StudioReveal, 'rows' | 'counted'>): Timeline {
  const places = placesOf(r.rows)
  if (places.length < 2 || !r.counted) return { race: false, batches: [], finalAt: 0, finalists: places, verdictAt: 0, standingsAt: BEATS.plain }
  // Only places that have a row in the rail get a beat (a large room's rail is shortened).
  const listed = new Set(railRows(r.rows, '').map((row) => row.place))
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
  return { race: true, batches, finalAt, finalists: places.slice(0, 2), verdictAt, standingsAt: verdictAt + BEATS.hold }
}

/** What stands on the board at one moment. */
export interface Moment {
  /** The best boundary is shown. */
  best: boolean
  /** How far into its short gold emphasis it is (0 to 1), or null outside it. */
  glow: number | null
  /** Places whose names are shown. */
  named: ReadonlySet<number>
  /** Those without an entry are listed. */
  missing: boolean
  /** The final comparison is on: the two best places stand out. */
  comparing: boolean
  /** The verdict and the official points are shown. */
  verdict: boolean
  standings: boolean
  /** The unnamed pause of a race. */
  suspense: boolean
  /** The gavel's turn, in radians. */
  gavel: number
}

/** The gavel's furthest turn: small, and towards the block. */
const GAVEL_TURN = -0.2

export function momentAt(t: Timeline, ageMs: number, reduced: boolean): Moment {
  const named = new Set<number>()
  for (const b of t.batches) if (ageMs >= b.at) for (const p of b.places) named.add(p)
  if (ageMs >= t.finalAt) for (const p of t.finalists) named.add(p)
  const sinceBest = ageMs - BEATS.best
  const sinceVerdict = ageMs - t.verdictAt
  const swing = t.race && !reduced && sinceVerdict >= 0 && sinceVerdict < BEATS.gavel ? Math.sin((sinceVerdict / BEATS.gavel) * Math.PI) : 0
  return {
    best: !t.race || ageMs >= BEATS.best,
    glow: t.race && !reduced && sinceBest >= 0 && sinceBest < 700 ? sinceBest / 700 : null,
    named,
    missing: !t.race || ageMs >= BEATS.names,
    comparing: ageMs >= t.finalAt,
    verdict: ageMs >= t.verdictAt,
    standings: ageMs >= t.standingsAt,
    suspense: t.race && ageMs < BEATS.names,
    gavel: swing === 0 ? 0 : swing * GAVEL_TURN,
  }
}

/** Strictly worse than 80/20, from the exact counts: 10 |left - right| > 6 (left + right). */
export function worseThan80(c: Pick<CutView, 'left' | 'right'>): boolean {
  return 10 * Math.abs(c.left - c.right) > 6 * (c.left + c.right)
}

/** The Judge may raise an eyebrow: the comparison of a race is on the board and one of its cuts is worse than 80/20. */
export function judgeRaises(r: Pick<StudioReveal, 'rows'>, t: Timeline, ageMs: number): boolean {
  return t.race && ageMs >= t.finalAt && r.rows.some((x) => x.place !== null && worseThan80(x.entry as CutView))
}

/**
 * Short lines; null is silence. The Presenter speaks in the unnamed pause and never hints at a
 * result he cannot know; the Judge speaks over the standings, when there is time to read him.
 */
export const LINES = {
  presenter: ['Deep breaths, everyone.', 'Hold your forks.', 'Nobody breathe on it.', 'This is the part I like.', null, null],
  judge: ['Half means half.', 'The cake has been through enough.', 'I have seen worse. Once.', 'Crumbs do not lie.', null, null],
} as const satisfies Record<string, readonly (string | null)[]>

export function lineFor(by: keyof typeof LINES, seed: number): string | null {
  const pool = LINES[by]
  return pool[hashSeed(`line|${by}|${seed}`) % pool.length] as string | null
}
