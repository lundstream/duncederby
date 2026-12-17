/**
 * Hold My Chalk's desk: a teacher's desk seen from the side, a stick of chalk that rolls from the left
 * end towards the edge on the right, speeding up, and a stack of books that hides the last stretch.
 *
 * The same seed gives the same desk on the server and on every phone, and the same elapsed time gives
 * the same position everywhere: the generator uses the integer-only seeded RNG and exactly rounded
 * arithmetic, and a position is whole millimetres computed from whole numbers alone (no square roots,
 * no trigonometry, nothing an engine may round its own way).
 *
 * The motion, in whole numbers: a starting speed in mm/s and an acceleration in mm/s², and on some
 * desks one change of pace before the books (a new speed and a new acceleration from a given
 * millisecond). In units of 1/2,000,000 mm the distance after t ms is 2000·v·t + a·t², which is a
 * whole number; the position is that divided by 2,000,000, rounded down.
 *
 * The position is the middle of the chalk. On the desk while it is at most the desk's length; past the
 * edge (it falls) from one millimetre more. The motion goes on past the edge, so a late press is
 * over the edge by as much as the chalk would have gone on.
 */
import { createRng, hashSeed } from '@duncederby/shared/profile/rng.ts'

/** Units per millimetre in the exact sums. */
const UNIT = 2_000_000

export const LIMITS = {
  minLength: 900,
  maxLength: 1600,
  /** The books hide between a quarter and a third of the way. */
  minHiddenPermille: 250,
  maxHiddenPermille: 333,
  /** The roll from the start to the edge, in ms. */
  minRollMs: 4000,
  maxRollMs: 8000,
} as const

/** The longest elapsed time a press may have (ms): no clock of this game runs longer. */
export const MAX_PRESS_MS = 60_000

export interface PaceChange {
  /** From this many ms after the start the chalk has a new pace. */
  atMs: number
  /** Where the chalk is then (mm): the seam in the desk the change happens at. */
  atMm: number
  /** The new speed (mm/s) and acceleration (mm/s²). */
  speed: number
  accel: number
}

export interface Desk {
  seed: number
  /** The desk's length from the chalk's start to the edge, in mm. */
  lengthMm: number
  /** Where the books begin (mm from the start); they hide the chalk from here to the edge. */
  booksMm: number
  /** The starting speed (mm/s) and acceleration (mm/s²). */
  speed: number
  accel: number
  /** One visible change of pace before the books, or null. */
  change: PaceChange | null
  /** The first whole millisecond at which the chalk's middle reaches the books. */
  booksMs: number
  /** The first whole millisecond at which the chalk is past the edge (it falls). */
  edgeMs: number
}

/** The exact distance after `t` ms of one stretch of motion, in units. */
const stretch = (speed: number, accel: number, t: number): number => 2000 * speed * t + accel * t * t

function units(d: Pick<Desk, 'speed' | 'accel' | 'change'>, t: number): number {
  const c = d.change
  if (!c || t <= c.atMs) return stretch(d.speed, d.accel, t)
  return stretch(d.speed, d.accel, c.atMs) + stretch(c.speed, c.accel, t - c.atMs)
}

/** Whole millimetres from whole units, rounded down; exact for every number this game makes. */
const wholeMm = (n: number): number => (n - (n % UNIT)) / UNIT

/** Where the chalk's middle is `t` whole milliseconds after the start, in whole mm from the left end. */
export function positionAt(d: Pick<Desk, 'speed' | 'accel' | 'change'>, t: number): number {
  if (!Number.isInteger(t) || t < 0) throw new RangeError('positionAt needs a whole number of ms from 0')
  return wholeMm(units(d, t))
}

/** The first whole millisecond (up to `limit`) at which the chalk is at least `mm` from the start, or null. */
export function firstMsAt(d: Pick<Desk, 'speed' | 'accel' | 'change'>, mm: number, limit = MAX_PRESS_MS): number | null {
  if (positionAt(d, limit) < mm) return null
  let lo = 0
  let hi = limit
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (positionAt(d, mid) >= mm) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** On the desk, or past its edge (fallen). */
export interface Stop {
  positionMm: number
  /** The chalk's middle is past the edge. */
  fell: boolean
  /** On the desk: mm from the edge (0 on the very edge). Past it: mm over the edge. */
  distanceMm: number
}

export function stopAt(d: Desk, elapsedMs: number): Stop {
  const positionMm = positionAt(d, elapsedMs)
  const fell = positionMm > d.lengthMm
  return { positionMm, fell, distanceMm: fell ? positionMm - d.lengthMm : d.lengthMm - positionMm }
}

/** The best stop on this desk: the last whole millisecond before the chalk falls. */
export function bestStop(d: Desk): Stop & { elapsedMs: number } {
  const elapsedMs = d.edgeMs - 1
  return { elapsedMs, ...stopAt(d, elapsedMs) }
}

/** The chalk's speed at `t` ms, in mm/s (for drawing the roll; never for scoring). */
export function speedAt(d: Pick<Desk, 'speed' | 'accel' | 'change'>, t: number): number {
  const c = d.change
  if (!c || t <= c.atMs) return d.speed + (d.accel * t) / 1000
  return c.speed + (c.accel * (t - c.atMs)) / 1000
}

const MAX_ATTEMPTS = 64

/** One draw of a desk; null when the draw misses a limit (the next draw from the same stream follows). */
function attempt(seed: number, rng: ReturnType<typeof createRng>): Desk | null {
  const lengthMm = rng.int(LIMITS.minLength, LIMITS.maxLength)
  const hiddenMm = Math.round((lengthMm * rng.int(LIMITS.minHiddenPermille, LIMITS.maxHiddenPermille)) / 1000)
  // A quarter to a third of the way, exactly.
  if (4 * hiddenMm < lengthMm || 3 * hiddenMm > lengthMm) return null
  const booksMm = lengthMm - hiddenMm
  const target = rng.int(4300, 7700)
  const withChange = rng.next() < 0.5
  let speed: number
  let accel: number
  let change: PaceChange | null = null
  if (!withChange) {
    // The end speed is 1.8 to 3.6 times the starting speed.
    const r = 1.8 + rng.next() * 1.8
    const v0 = (2 * lengthMm * 1000) / (target * (1 + r))
    speed = Math.round(v0)
    accel = Math.round(((r - 1) * v0 * 1000) / target)
  } else {
    // The seam: 30% to 55% of the visible way, reached after 35% to 55% of the roll.
    const p1 = booksMm * (0.3 + rng.next() * 0.25)
    const t1 = Math.round(target * (0.35 + rng.next() * 0.2))
    const r1 = 1.2 + rng.next() * 0.8
    const v0 = (2 * p1 * 1000) / (t1 * (1 + r1))
    speed = Math.round(v0)
    accel = Math.round(((r1 - 1) * v0 * 1000) / t1)
    // Slower (it crosses the seam and loses speed) or faster (it drops onto a smoother board).
    const k = rng.next() < 0.5 ? 0.5 + rng.next() * 0.25 : 1.3 + rng.next() * 0.3
    const atMm = positionAt({ speed, accel, change: null }, t1)
    const v1 = (speed + (accel * t1) / 1000) * k
    const rest = (target - t1) / 1000
    const a2 = (2 * (lengthMm - atMm - v1 * rest)) / (rest * rest)
    change = { atMs: t1, atMm, speed: Math.round(v1), accel: Math.round(a2) }
    if (change.accel < 8 || 4 * atMm < booksMm || 5 * atMm > 3 * booksMm) return null
  }
  if (speed < 10 || accel < 1 || (change && change.speed < 10)) return null
  const motion = { speed, accel, change }
  const edgeMs = firstMsAt(motion, lengthMm + 1, LIMITS.maxRollMs + 1)
  const booksMs = firstMsAt(motion, booksMm, LIMITS.maxRollMs + 1)
  if (edgeMs === null || booksMs === null || edgeMs < LIMITS.minRollMs || edgeMs > LIMITS.maxRollMs) return null
  // The new pace is seen for at least 900 ms before the books.
  if (change && booksMs - change.atMs < 900) return null
  return { seed, lengthMm, booksMm, speed, accel, change, booksMs, edgeMs }
}

/** The desk of a seed. Draws that miss a limit are drawn again from the same stream, so every seed has one. */
export function generateDesk(seed: number): Desk {
  const rng = createRng(hashSeed(`desk|${seed >>> 0}`))
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const d = attempt(seed, rng)
    if (d) return d
  }
  // Never reached in practice (desk.test.ts covers thousands of seeds); a plain desk keeps every seed playable.
  return plainDesk(seed)
}

/** A plain desk inside every limit, for a seed whose draws all missed. */
export function plainDesk(seed: number): Desk {
  const motion = { speed: 110, accel: 30, change: null }
  return { seed, lengthMm: 1200, booksMm: 870, ...motion, booksMs: firstMsAt(motion, 870) ?? 0, edgeMs: firstMsAt(motion, 1201) ?? 0 }
}
