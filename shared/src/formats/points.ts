/**
 * The Points format (the Party preset). Pure: no network, no timers.
 *
 * - The roster is fixed when the playlist starts; every round is one playlist entry, and every
 *   round has equal weight.
 * - A round gives rank points from N - 1 down to 0 for a roster of N: the best valid entry N - 1,
 *   the next N - 2, and so on. Tied places share the average of the points they cover. "No entry"
 *   gives 0 and ranks below every valid entry.
 * - A round with fewer valid entries than its game needs gives no points to anyone; the playlist
 *   moves on (never replayed).
 * - At the end the winner is announced first; a shared first place means joint winners. Then the
 *   cap goes to a clear last place. If last place is tied, it is "Shared last place" and nobody is
 *   drawn at random. If every player has the same total, nobody wears the cap.
 *
 * Points are kept in halves where needed (an average of whole numbers over a tie), exactly: every
 * total is a whole number of half points, stored doubled.
 */
import type { Entry } from '../game/contract.ts'

export interface RoundPoints {
  /** Whether the round counted (enough valid entries). */
  counted: boolean
  /** Valid entries in the round. */
  entries: number
  /** Points per participant, doubled (so a shared half point is a whole number). */
  doubled: Record<string, number>
  /** 1-based place per participant with a valid entry (ties share the place); null for "No entry". */
  place: Record<string, number | null>
}

/** Rank points for one round. `outcomes` holds every roster member; null is "No entry". */
export function roundPoints(roster: readonly string[], outcomes: ReadonlyMap<string, Entry | null>, minEntries: number): RoundPoints {
  const n = roster.length
  const valid = roster.filter((id) => outcomes.get(id) != null).sort((a, b) => (outcomes.get(a) as Entry).rank - (outcomes.get(b) as Entry).rank)
  const doubled: Record<string, number> = {}
  const place: Record<string, number | null> = {}
  for (const id of roster) {
    doubled[id] = 0
    place[id] = null
  }
  // Places are given even when the round does not count, so the reveal can show the order.
  let k = 0
  while (k < valid.length) {
    const rank = (outcomes.get(valid[k] as string) as Entry).rank
    let end = k
    while (end + 1 < valid.length && (outcomes.get(valid[end + 1] as string) as Entry).rank === rank) end++
    // Positions k..end share the points of those positions: (N - 1 - k) down to (N - 1 - end).
    const group = end - k + 1
    let sum = 0
    for (let p = k; p <= end; p++) sum += n - 1 - p
    for (let p = k; p <= end; p++) {
      const id = valid[p] as string
      place[id] = k + 1
      doubled[id] = (sum * 2) / group
    }
    k = end + 1
  }
  const counted = valid.length >= minEntries
  if (!counted) for (const id of roster) doubled[id] = 0
  return { counted, entries: valid.length, doubled, place }
}

/** Points as shown: "4", "4.5". */
export function pointsText(doubled: number): string {
  return doubled % 2 === 0 ? String(doubled / 2) : `${Math.floor(doubled / 2)}.5`
}

export interface Standing {
  id: string
  /** Total points, doubled. */
  doubled: number
  /** 1-based place by total (ties share the place). */
  place: number
}

/** Totals in order, best first (ties share a place, then by roster order). */
export function standings(roster: readonly string[], totals: Readonly<Record<string, number>>): Standing[] {
  const order = roster.map((id, i) => ({ id, i, doubled: totals[id] ?? 0 })).sort((a, b) => b.doubled - a.doubled || a.i - b.i)
  const out: Standing[] = []
  order.forEach((x, i) => {
    const prev = out[i - 1]
    out.push({ id: x.id, doubled: x.doubled, place: prev && prev.doubled === x.doubled ? prev.place : i + 1 })
  })
  return out
}

export interface PartyEnd {
  /** The winner, or joint winners for a shared first place. */
  winners: string[]
  /** Who wears the cap: a clear last place only. */
  capOn: string | null
  /** Last place is shared by two or more (and not everyone): nobody is drawn. */
  sharedLast: boolean
  /** Every player has the same total: nobody wears the cap. */
  allEqual: boolean
}

export function partyEnd(roster: readonly string[], totals: Readonly<Record<string, number>>): PartyEnd {
  const s = standings(roster, totals)
  if (s.length === 0) return { winners: [], capOn: null, sharedLast: false, allEqual: true }
  const top = (s[0] as Standing).doubled
  const bottom = (s[s.length - 1] as Standing).doubled
  const winners = s.filter((x) => x.doubled === top).map((x) => x.id)
  if (top === bottom) return { winners, capOn: null, sharedLast: false, allEqual: true }
  const last = s.filter((x) => x.doubled === bottom).map((x) => x.id)
  return { winners, capOn: last.length === 1 ? (last[0] as string) : null, sharedLast: last.length > 1, allEqual: false }
}
