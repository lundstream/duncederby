/**
 * A confirmed cut as the server scored it: the number of cake pixels on each side of the cut.
 *
 * Deviation is |left - right| in pixels, from the actual pixel counts, never from rounded
 * percentages. Within a round every player has the same cake, so pixel deviations compare
 * directly. Across rounds (cakes differ in size) the share |left - right| / (left + right) is used,
 * compared exactly with integer arithmetic.
 */
export interface ScoredCut {
  readonly left: number
  readonly right: number
}

export function deviation(cut: ScoredCut): number {
  return Math.abs(cut.left - cut.right)
}

/** Negative if a is the better (smaller) deviation, positive if b is, 0 if equal. */
export function compareCuts(a: ScoredCut, b: ScoredCut): number {
  return deviation(a) - deviation(b)
}

/**
 * Compares two players' earlier rounds for a tie at the cut line: fewer missed rounds first, then
 * the lower average deviation share over the rounds they cut. Exact (BigInt), so two histories
 * that are mathematically equal always tie and go to the draw.
 */
export function compareHistory(a: readonly (ScoredCut | null)[], b: readonly (ScoredCut | null)[]): number {
  const missA = a.filter((c) => c === null).length
  const missB = b.filter((c) => c === null).length
  if (missA !== missB) return missA - missB
  const sa = shareSum(a)
  const sb = shareSum(b)
  if (sa.count === 0 || sb.count === 0) return sa.count === sb.count ? 0 : sa.count === 0 ? 1 : -1
  // avgA = numA / (denA * countA); compare by cross-multiplying.
  const lhs = sa.num * sb.den * BigInt(sb.count)
  const rhs = sb.num * sa.den * BigInt(sa.count)
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0
}

/** Sum of |l - r| / (l + r) over the cut rounds, as an exact fraction num / den. */
function shareSum(history: readonly (ScoredCut | null)[]): { num: bigint; den: bigint; count: number } {
  let num = 0n
  let den = 1n
  let count = 0
  for (const c of history) {
    if (!c) continue
    const total = BigInt(c.left + c.right)
    if (total === 0n) continue
    num = num * total + BigInt(deviation(c)) * den
    den *= total
    count++
  }
  return { num, den, count }
}

/** True for whole, non-negative pixel counts. */
export function isScoredCut(value: unknown): value is ScoredCut {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return Number.isInteger(v.left) && Number.isInteger(v.right) && (v.left as number) >= 0 && (v.right as number) >= 0
}
