/**
 * How many viewers advance from each qualifying round, for N viewers at the start.
 *
 *   N = 1        no qualifying round, straight to the final
 *   N = 2, 3     one round, 1 advances
 *   N = 4 to 7   two rounds: ceil(N / 2) advance, then 1
 *   N >= 8       three rounds: Q1 = ceil(N / 2), then max(2, ceil(sqrt(Q1))), then 1
 *
 * Authoritative examples (tested): 8 gives 4, 2, 1; 50 gives 25, 5, 1; 5000 gives 2500, 50, 1.
 * These are the planned places; a round never has more places than viewers remaining
 * (placesForRound).
 */

/** Smallest k with k * k >= n, in integers (no floating-point square root). */
export function ceilSqrt(n: number): number {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`ceilSqrt needs a whole number >= 0, got ${n}`)
  let k = Math.floor(Math.sqrt(n))
  while (k * k < n) k++
  while (k > 0 && (k - 1) * (k - 1) >= n) k--
  return k
}

/** Planned places per qualifying round, in order. Empty for N = 1. */
export function qualifyingPlaces(n: number): number[] {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`A game needs at least one viewer, got ${n}`)
  if (n === 1) return []
  if (n <= 3) return [1]
  const q1 = Math.ceil(n / 2)
  if (n <= 7) return [q1, 1]
  return [q1, Math.max(2, ceilSqrt(q1)), 1]
}

/** Places in a round: the planned number or the number of viewers remaining, whichever is smaller. */
export function placesForRound(planned: number, remaining: number): number {
  return Math.min(planned, remaining)
}
