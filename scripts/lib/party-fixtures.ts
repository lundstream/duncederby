/**
 * Synthetic released rounds for the painted Party TV: rare shapes of a Half Baked round that a live
 * room reaches only by luck. Nothing here is written down as a result: the cuts are counted by the
 * game, and places, points, totals and labels come from the same shared rules the server uses.
 * These are fixtures, never socket runs, and every picture made from them is called one.
 */
import { bestCut, type Cake, generateCake, splitAt } from '../../games/half-baked/cake.ts'
import { pointsText, roundPoints, standings } from '../../shared/src/formats/points.ts'
import { labelFor } from '../../shared/src/names.ts'
import type { StageSnapshot } from '../../shared/src/protocol.ts'

/** What the stage page hands the painted studio (PartyView), without the game's browser part and the age, which the page adds. */
export interface ReleasedView {
  snap: StageSnapshot
  titles: string[]
  timeLeft: number
  lockedCount: number
  viewersJoined: number
  botsJoined: number
  joinAddress: string
}

export interface Fixture {
  id: string
  /** What is rare about it. */
  what: string
  view: ReleasedView
  best: number
  /** The cuts as boundaries, per player; null for none. */
  cuts: Array<number | null>
}

interface Setup {
  id: string
  what: string
  seed: number
  names?: string[]
  /** Boundaries as offsets from the best one; null for no entry. */
  offsets: Array<number | null>
  /** Points before this round, doubled (so 3 is one and a half); zeros when left out. */
  before?: number[]
  round?: [number, number]
  /** Changes the released lists, for data the server never sends. */
  spoil?(view: ReleasedView): void
}

/** Eight synthetic names; the sixth one repeats the fourth. */
export const NAMES = ['Bartholomew', 'Wilhelmina', 'Maximiliano', 'Anastasia', 'Christopher', 'Anastasia', 'Gwendolyn', 'Fitzgerald']

const dev = (cake: Cake, p: number): number => {
  const s = splitAt(cake, p)
  return Math.abs(s.left - s.right)
}

/** The first cake, from a fixed start, with what `find` looks for. */
function search<T>(from: number, find: (cake: Cake, best: number) => T | null): { seed: number; found: T } {
  for (let seed = from; seed < from + 20_000; seed++) {
    const cake = generateCake(seed)
    const found = find(cake, bestCut(cake).cut)
    if (found !== null) return { seed, found }
  }
  throw new Error('no such cake')
}

/** Two boundaries on opposite sides of the best one with exactly the same deviation, `least` to `most` columns away from it. */
const mirrored = (from: number, least: number, most: number) =>
  search(from, (cake, best) => {
    for (let a = least; a <= most; a++) for (let b = least; b <= most; b++) if (dev(cake, best - a) === dev(cake, best + b)) return [-a, b] as const
    return null
  })

/** Two boundaries on opposite sides whose deviations differ but print the same at one decimal. */
const lookalike = (from: number) =>
  search(from, (cake, best) => {
    const shown = (p: number): number => Math.round((Math.abs(splitAt(cake, p).left - splitAt(cake, p).right) / cake.area) * 500)
    for (let a = best - 2; a > best - 12; a--)
      for (let b = best + 2; b < best + 12; b++)
        if (shown(a) === shown(b) && dev(cake, a) !== dev(cake, b))
          return (dev(cake, a) < dev(cake, b) ? [a, b] : [b, a]).map((p) => p - best) as [number, number]
    return null
  })

function build(s: Setup): Fixture {
  const cake = generateCake(s.seed)
  const best = bestCut(cake).cut
  const labels: string[] = []
  for (const n of (s.names ?? NAMES).slice(0, s.offsets.length)) labels.push(labelFor(n, labels))
  const ids = labels.map((_, i) => `p${i}`)
  const cuts = s.offsets.map((o) => (o === null ? null : Math.max(0, Math.min(cake.width, best + o))))
  const outcomes = new Map(ids.map((id, i) => [id, cuts[i] == null ? null : { rank: dev(cake, cuts[i] as number), measure: { num: 0, den: 1 } }]))
  const r = roundPoints(ids, outcomes, 1)
  const totals = Object.fromEntries(ids.map((id, i) => [id, (s.before?.[i] ?? 0) + (r.doubled[id] ?? 0)]))
  const label = (id: string): string => labels[ids.indexOf(id)] as string
  const entry = (p: number) => ({ position: p, ...splitAt(cake, p) })
  const rows = ids
    .map((id, i) => ({ id, i, place: r.place[id] ?? null }))
    .sort((a, b) => (a.place ?? Number.POSITIVE_INFINITY) - (b.place ?? Number.POSITIVE_INFINITY) || a.i - b.i)
    .map(({ id, i, place }) => ({ label: label(id), entry: cuts[i] == null ? null : entry(cuts[i] as number), place, points: pointsText(r.doubled[id] ?? 0) }))
  const spread = new Array<number>(cake.width + 1).fill(0)
  for (const c of cuts) if (c !== null) spread[c] = (spread[c] as number) + 1
  const [number, rounds] = s.round ?? [2, 3]
  const snap = {
    room: 'BCDF',
    mode: 'rehearsal',
    preset: 'party',
    format: 'points',
    playlist: Array<string>(rounds).fill('half-baked'),
    names: labels,
    phase: 'revealed',
    viewersJoined: labels.length,
    botsJoined: 0,
    lateViewers: 0,
    next: 'half-baked',
    game: {
      id: 'fixture',
      n: labels.length,
      round: { played: number - 1, number, game: 'half-baked', open: false, task: { cakeSeed: s.seed }, playerCount: labels.length, lockedCount: r.entries },
      points: {
        rounds,
        reveal: {
          number,
          game: 'half-baked',
          seed: s.seed,
          task: { cakeSeed: s.seed },
          show: { optimum: entry(best), spread },
          counted: r.counted,
          entries: r.entries,
          minEntries: 1,
          rows,
          last: number === rounds,
        },
        standings: standings(ids, totals).map((x) => ({ label: label(x.id), total: pointsText(x.doubled), place: x.place })),
        end: null,
      },
      revealAgeMs: 0,
    },
  }
  const view = {
    snap: snap as unknown as StageSnapshot,
    titles: ['Half Baked'],
    timeLeft: 0,
    lockedCount: r.entries,
    viewersJoined: labels.length,
    botsJoined: 0,
    joinAddress: 'play.example.com/BCDF',
  }
  s.spoil?.(view)
  return { id: s.id, what: s.what, view, best, cuts }
}

const SEED = 2846959161

export function partyFixtures(): Fixture[] {
  const bestTie = mirrored(1, 2, 8)
  const worstTie = mirrored(5000, 14, 24)
  const same = lookalike(9000)
  const even = search(20_000, (cake, best) => (dev(cake, best) === 0 ? 0 : null))
  const crowd = Array.from({ length: 12 }, (_, i) => `Player ${String.fromCharCode(65 + i)}`)
  return [
    {
      id: 'eight',
      what: 'eight distinct places; the round winner is not the overall leader',
      seed: SEED,
      offsets: [2, 3, -4, 6, -9, 13, -16, -20],
      before: [4, 28, 22, 18, 9, 12, 2, 0],
    },
    {
      id: 'eight-wide-names',
      what: 'eight names of twelve characters',
      seed: SEED,
      names: ['Maximilianus', 'Wilhelminaaa', 'Bartholomeww', 'Abcdefghijkl', 'Mmmmmmmmmmmm', 'Christophers', 'Gwendolynnnn', 'Gwendolynnnn'],
      offsets: [2, 3, -4, 6, -9, 13, -16, -20],
      before: [4, 28, 22, 18, 9, 12, 2, 0],
    },
    {
      id: 'literal-suffixes',
      what: 'numbered duplicates and typed numbers',
      seed: SEED,
      names: ['Anna', 'Anna', 'Anna (2)', 'Anna (3)', 'Anastasia', 'Anastasia'],
      offsets: [2, 5, -4, 9, -12, 20],
      before: [1, 2, 3, 4, 5, 6],
    },
    { id: 'twelve', what: 'more than eight rows', seed: SEED, names: crowd, offsets: [1, 2, 3, -4, 5, -6, 8, -9, 11, -13, 18, 24] },
    {
      id: 'tied-best-same-cut',
      what: 'two players on one boundary share the best place; half points',
      seed: SEED,
      offsets: [2, 2, -4, -4, -4, 9, 13, -20],
      before: [1, 0, 3, 8, 2, 0, 9, 4],
    },
    {
      id: 'tied-best-opposite',
      what: 'the best place is shared on opposite sides',
      seed: bestTie.seed,
      offsets: [bestTie.found[0], bestTie.found[1], 12, -15, 20, -24],
    },
    {
      id: 'tied-worst-opposite',
      what: 'the last place is shared on opposite sides',
      seed: worstTie.seed,
      offsets: [1, -2, 4, -6, worstTie.found[0], worstTie.found[1]],
    },
    { id: 'winner-on-best', what: 'the winner cut on the best boundary, with two more players', seed: SEED, offsets: [0, 0, 0, -4, 6, -9, 13, -20] },
    { id: 'same-rounded', what: 'two ranks whose splits print the same at one decimal', seed: same.seed, names: ['Anna', 'Bo'], offsets: same.found },
    { id: 'perfect', what: 'an exact half', seed: even.seed, offsets: [0, 3, -5] },
    { id: 'crowded', what: 'eight cuts on neighbouring columns', seed: SEED, offsets: [1, 2, 3, 4, -1, -2, -3, -4] },
    { id: 'edges', what: 'cuts at both ends of the cake', seed: SEED, offsets: [3, -200, 200, -30] },
    { id: 'two-players', what: 'the smallest race', seed: SEED, names: ['Anna', 'Bo'], offsets: [3, -8] },
    { id: 'one-missing', what: 'one player without a cut', seed: SEED, offsets: [2, 3, -4, 6, -9, 13, -16, null], before: [4, 28, 22, 18, 9, 12, 2, 0] },
    { id: 'all-tied', what: 'every valid cut tied, one missing', seed: SEED, offsets: [3, 3, 3, null] },
    { id: 'one-valid', what: 'exactly one valid cut', seed: SEED, offsets: [3, null, null, null] },
    { id: 'none-valid', what: 'nobody cut', seed: SEED, offsets: [null, null, null, null], before: [4, 2, 6, 1] },
    {
      id: 'last-round',
      what: 'the last round before the final scores',
      seed: SEED,
      offsets: [2, 3, -4, 6, -9, 13, -16, -20],
      before: [4, 28, 22, 18, 9, 12, 2, 0],
      round: [3, 3],
    },
    {
      id: 'ambiguous-labels',
      what: 'two released rows with one label (the server never sends this)',
      seed: SEED,
      offsets: [2, 3, -4, 6, -9, 13, -16, -20],
      before: [4, 28, 22, 18, 9, 12, 2, 0],
      spoil(v: ReleasedView) {
        const pv = v.snap.game?.points
        for (const list of [pv?.reveal?.rows ?? [], pv?.standings ?? []]) for (const x of list) if (x.label === 'Wilhelmina') x.label = 'Bartholomew'
      },
    },
  ].map((s) => build(s as Setup))
}
