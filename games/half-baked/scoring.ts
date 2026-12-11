/**
 * Half Baked scoring: the one place where a cut is judged.
 *
 * Everything the player sees about a cut comes from `judgeCut(left, right)`, which takes the two
 * pixel counts and returns the percentages, the headline, which side is heavier, the tilt step of
 * the scale and the reaction band. The numbers, the scale and the reaction line can therefore
 * never disagree (docs/graphic-profile.md, section 1).
 *
 * Rules:
 * - "Perfect 50/50" and a level scale only for exactly equal pixel counts.
 * - Unequal halves that round to 50/50 show "Almost 50/50", name the heavier side and tip the
 *   scale by the smallest step towards it.
 * - Percentages are whole numbers that always sum to 100 (round half to even on the left share,
 *   which is symmetric: swapping the halves swaps the numbers).
 */

export type Band = 'great' | 'average' | 'terrible'
export type Side = 'left' | 'right'

export interface CutResult {
  left: number
  right: number
  total: number
  /** Whole percentages that sum to 100. */
  leftPct: number
  rightPct: number
  /** Exactly the same number of pixels on both sides. */
  exact: boolean
  /** Unequal, but the percentages round to 50/50. */
  almost: boolean
  /** The heavier side; null only when exact. */
  heavier: Side | null
  /** Scale tilt in steps: 0 level, negative = left side down, positive = right side down. */
  tilt: number
  band: Band
  /** "Perfect 50/50", "Almost 50/50" or "47/53". */
  headline: string
  /** "Both halves are exactly equal." / "The left half is heavier." */
  verdict: string
}

/** Largest tilt step. Matches the scale sprites (MAX_TILT_STEP in sprites/art/scale.ts). */
export const MAX_TILT = 3

/**
 * Tilt and band from the difference in displayed percentage points (always even).
 * Exact: 0 steps. Almost 50/50 (difference 0, unequal): 1 step.
 */
export const TILT_THRESHOLDS = [
  { maxDiff: 4, step: 1 }, // up to 48/52
  { maxDiff: 20, step: 2 }, // up to 40/60
] as const
export const GREAT_MAX_DIFF = 2 // 49/51, Almost 50/50 or Perfect 50/50
export const AVERAGE_MAX_DIFF = 20 // up to 40/60

/** Left share in whole percent, rounding half to even. Exact integer arithmetic. */
export function leftPercent(left: number, total: number): number {
  if (total <= 0) throw new RangeError('A cut needs a cake with at least one pixel')
  const scaled = left * 100
  const q = Math.floor(scaled / total)
  const twiceRem = 2 * (scaled - q * total)
  if (twiceRem > total) return q + 1
  if (twiceRem < total) return q
  return q % 2 === 0 ? q : q + 1
}

export function tiltStep(diff: number, exact: boolean): number {
  if (exact) return 0
  for (const t of TILT_THRESHOLDS) if (diff <= t.maxDiff) return t.step
  return MAX_TILT
}

export function judgeCut(left: number, right: number): CutResult {
  if (!(Number.isInteger(left) && Number.isInteger(right) && left >= 0 && right >= 0)) {
    throw new RangeError(`Pixel counts must be whole numbers >= 0, got ${left} and ${right}`)
  }
  const total = left + right
  const leftPct = leftPercent(left, total)
  const rightPct = 100 - leftPct
  const exact = left === right
  const heavier: Side | null = exact ? null : left > right ? 'left' : 'right'
  const diff = Math.abs(leftPct - rightPct)
  const almost = !exact && diff === 0
  const magnitude = tiltStep(diff, exact)
  const tilt = heavier === 'left' ? -magnitude : magnitude
  const band: Band = diff <= GREAT_MAX_DIFF ? 'great' : diff <= AVERAGE_MAX_DIFF ? 'average' : 'terrible'
  const headline = exact ? 'Perfect 50/50' : almost ? 'Almost 50/50' : `${leftPct}/${rightPct}`
  const verdict = exact ? 'Both halves are exactly equal.' : `The ${heavier} half is heavier.`
  return { left, right, total, leftPct, rightPct, exact, almost, heavier, tilt, band, headline, verdict }
}

/**
 * What is shown large next to the scale: "33 / 67", "Almost 50/50 · right heavier" or
 * "Perfect 50/50". An unequal split that rounds to 50/50 always names its heavier side here.
 */
export function splitLabel(result: CutResult): string {
  const { main, side } = splitParts(result)
  return side ? `${main} · ${side}` : main
}

/** The split label in its two parts, so a narrow layout can put the heavier side on its own line. */
export function splitParts(result: CutResult): { main: string; side: string | null } {
  if (result.exact) return { main: 'Perfect 50/50', side: null }
  if (result.almost) return { main: 'Almost 50/50', side: `${result.heavier} heavier` }
  return { main: `${result.leftPct} / ${result.rightPct}`, side: null }
}

/**
 * The text behind "How it's scored": the raw pixel counts, and the heavier side when the split
 * label does not already name it.
 */
export function scoringDetail(result: CutResult): string {
  if (result.exact) return `Both halves: ${result.left} pixels.`
  const counts = `Left half: ${result.left} pixels. Right half: ${result.right} pixels.`
  return result.almost ? counts : `${result.verdict} ${counts}`
}

/**
 * The whole result as one sentence, for screen readers, e.g. "You cut 33/67, the right half is
 * heavier: 3176 pixels against 1487."
 */
export function resultSentence(result: CutResult, who = 'You'): string {
  if (result.exact) return `${who} cut a perfect 50/50: both halves have ${result.left} pixels.`
  const heavy = Math.max(result.left, result.right)
  const light = Math.min(result.left, result.right)
  const split = result.almost ? 'almost 50/50' : `${result.leftPct}/${result.rightPct}`
  return `${who} cut ${split}, the ${result.heavier} half is heavier: ${heavy} pixels against ${light}.`
}

/** The sentence a player reads about their own cut, e.g. "You cut 47/53. The right half is heavier." */
export function describeCut(result: CutResult, who = 'You'): string {
  if (result.exact) return `${who} cut a perfect 50/50. Both halves are exactly equal.`
  if (result.almost) return `${who} cut almost 50/50. ${result.verdict}`
  return `${who} cut ${result.leftPct}/${result.rightPct}. ${result.verdict}`
}
