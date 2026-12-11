/**
 * A valid entry as the Elimination format compares it: the game's outcome (see
 * shared/src/game/contract.ts). Within a round every player has the same task, so ranks compare
 * directly: lower is better, equal is a tie. Across rounds (Half Baked's cakes differ in size) the
 * game's `measure` is used, compared exactly with integer arithmetic.
 *
 * Half Baked's entry is rank = |left - right| in pixels and measure = |left - right| / (left + right),
 * which is exactly how the rules compared cuts before games had a contract.
 */
import type { Entry } from '../game/contract.ts'

export type { Entry } from '../game/contract.ts'

export function rankOf(entry: Entry): number {
  return entry.rank
}

/** Negative if a is the better (smaller) rank, positive if b is, 0 if equal. */
export function compareEntries(a: Entry, b: Entry): number {
  return a.rank - b.rank
}

/**
 * Compares two players' earlier rounds for a tie at the cut line: fewer missed rounds first, then
 * the lower average measure over the rounds they entered. Exact (BigInt), so two histories that are
 * mathematically equal always tie and go to the draw.
 */
export function compareHistory(a: readonly (Entry | null)[], b: readonly (Entry | null)[]): number {
  const missA = a.filter((c) => c === null).length
  const missB = b.filter((c) => c === null).length
  if (missA !== missB) return missA - missB
  const sa = measureSum(a)
  const sb = measureSum(b)
  if (sa.count === 0 || sb.count === 0) return sa.count === sb.count ? 0 : sa.count === 0 ? 1 : -1
  // avgA = numA / (denA * countA); compare by cross-multiplying.
  const lhs = sa.num * sb.den * BigInt(sb.count)
  const rhs = sb.num * sa.den * BigInt(sa.count)
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0
}

/** Sum of the measures over the rounds entered, as an exact fraction num / den. */
function measureSum(history: readonly (Entry | null)[]): { num: bigint; den: bigint; count: number } {
  let num = 0n
  let den = 1n
  let count = 0
  for (const c of history) {
    const m = c?.measure
    if (!m || m.den === 0) continue
    const d = BigInt(m.den)
    num = num * d + BigInt(m.num) * den
    den *= d
    count++
  }
  return { num, den, count }
}

/** True for a whole-number rank and, if present, a measure of whole numbers. */
export function isEntry(value: unknown): value is Entry {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  if (typeof v.rank !== 'number' || !Number.isFinite(v.rank)) return false
  if (v.measure === null) return true
  const m = v.measure as Record<string, unknown> | undefined
  return !!m && Number.isInteger(m.num) && Number.isInteger(m.den) && (m.num as number) >= 0 && (m.den as number) >= 0
}
