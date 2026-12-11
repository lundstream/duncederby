/**
 * Ranking the viewers who confirmed a cut in a qualifying round, and choosing who advances.
 *
 * Only confirmed cuts can advance, so a contender always has a cut. Smallest deviation first. A tie
 * that straddles the cut line (equal deviations on both sides of the last place) is resolved by the
 * lower average deviation in earlier rounds (compareHistory), and if still tied by an open random
 * draw with the server's seeded generator. Ties that do not straddle the line change nothing: the
 * whole group advances or the whole group is out.
 */
import type { Rng } from '../profile/rng.ts'
import { compareHistory, deviation, type ScoredCut } from './cut.ts'

export interface Contender {
  id: string
  cut: ScoredCut
  /** The player's cuts in earlier rounds of this game, oldest first; null for a missed round. */
  history: readonly (ScoredCut | null)[]
}

export interface DrawRecord {
  /** Players in the draw, sorted by id (the order the shuffle starts from). */
  candidates: string[]
  /** How many of them advance. */
  spots: number
  /** Who won, in draw order. */
  winners: string[]
}

export interface TieInfo {
  /** Players with the deviation at the cut line. */
  tied: string[]
  /** Places left for them. */
  spots: number
  /** How the tie was broken. */
  resolvedBy: 'earlier-rounds' | 'random-draw'
  /** Present when a draw was needed (possibly after earlier rounds split part of the group). */
  draw: DrawRecord | null
}

export interface Ranking {
  /** Every contender, best first, after tie-breaks at the line. */
  order: string[]
  advancing: string[]
  eliminated: string[]
  tie: TieInfo | null
}

/** Deterministic Fisher-Yates shuffle with the given generator. */
export function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i)
    const t = out[i] as T
    out[i] = out[j] as T
    out[j] = t
  }
  return out
}

const byId = (a: Contender, b: Contender): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function rankRound(contenders: readonly Contender[], places: number, rng: Rng): Ranking {
  if (!Number.isInteger(places) || places < 0) throw new RangeError(`places must be a whole number >= 0, got ${places}`)
  const sorted = [...contenders].sort((a, b) => deviation(a.cut) - deviation(b.cut) || compareHistory(a.history, b.history) || byId(a, b))
  const ids = (list: readonly Contender[]): string[] => list.map((c) => c.id)

  if (sorted.length <= places) return { order: ids(sorted), advancing: ids(sorted), eliminated: [], tie: null }
  if (places === 0) return { order: ids(sorted), advancing: [], eliminated: ids(sorted), tie: null }

  const lineDev = deviation((sorted[places - 1] as Contender).cut)
  const nextDev = deviation((sorted[places] as Contender).cut)
  if (lineDev !== nextDev) {
    return { order: ids(sorted), advancing: ids(sorted.slice(0, places)), eliminated: ids(sorted.slice(places)), tie: null }
  }

  // A tie straddles the line.
  const before = sorted.filter((c) => deviation(c.cut) < lineDev)
  const group = sorted.filter((c) => deviation(c.cut) === lineDev)
  const after = sorted.filter((c) => deviation(c.cut) > lineDev)
  const spots = places - before.length
  // `group` is already ordered by earlier rounds, then id.
  const edge = group[spots - 1] as Contender
  const beyond = group[spots] as Contender
  let groupOrder: Contender[]
  let draw: DrawRecord | null = null
  if (compareHistory(edge.history, beyond.history) !== 0) {
    groupOrder = group
  } else {
    const key = edge.history
    const better = group.filter((c) => compareHistory(c.history, key) < 0)
    const level = group.filter((c) => compareHistory(c.history, key) === 0).sort(byId)
    const worse = group.filter((c) => compareHistory(c.history, key) > 0)
    const drawSpots = spots - better.length
    const drawn = shuffled(level, rng)
    const winners = drawn.slice(0, drawSpots)
    const losers = drawn.slice(drawSpots).sort(byId)
    draw = { candidates: ids(level), spots: drawSpots, winners: ids(winners) }
    groupOrder = [...better, ...winners, ...losers, ...worse]
  }
  const order = [...before, ...groupOrder, ...after]
  return {
    order: ids(order),
    advancing: ids(order.slice(0, places)),
    eliminated: ids(order.slice(places)),
    tie: { tied: ids(group), spots, resolvedBy: draw ? 'random-draw' : 'earlier-rounds', draw },
  }
}
