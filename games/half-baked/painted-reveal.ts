/**
 * A released Points round as the painted reveal shows it. Pure: from the public rows, the released
 * standings and the game's `show` to lines on the cake, the table and the words. Nothing here scores,
 * ranks or breaks a tie: places, points, totals and their order are the server's, and cuts are told
 * apart by their column boundary.
 *
 * The table, the callout list, the round-in-words lines, the places and the label placement are the
 * studio's, shared by every game (client/src/kit/painted-verdict.ts and painted-rhythm.ts); they are
 * exported from here too, as before.
 */
import type { StudioReveal } from '../../client/src/kit/contract.ts'
import { placesOf } from '../../client/src/kit/painted-rhythm.ts'
import { calloutNames, listNames, type SummaryLine } from '../../client/src/kit/painted-verdict.ts'
import type { Moment, Timeline } from './painted-timeline.ts'
import { digitsFor, offBy, referenceLine, splitLine } from './party-split.ts'
import type { CutView, HalfBakedShow } from './view.ts'

export { placesOf, placesWithBeat } from '../../client/src/kit/painted-rhythm.ts'
export {
  calloutNames,
  MAX_ROWS,
  outcomeWords,
  type SummaryLine,
  spreadLabels,
  type Table,
  type TableRow,
  tableOf,
} from '../../client/src/kit/painted-verdict.ts'

type Row = StudioReveal['rows'][number]
type Released = Pick<StudioReveal, 'rows' | 'show' | 'counted' | 'entries' | 'minEntries'>

export const showOf = (r: Pick<StudioReveal, 'show'>): HalfBakedShow => r.show as HalfBakedShow

const cutOf = (r: Row): CutView => r.entry as CutView

/** The rows with a valid cut. A missing entry has no place and is never treated as a cut. */
const valid = (rows: StudioReveal['rows']): Row[] => rows.filter((r) => r.place !== null && r.entry !== null)

/** One line on the cake: everyone who cut at the same column boundary. */
export interface CutGroup {
  position: number
  left: number
  right: number
  place: number
  names: string[]
}

/** The rows with a valid cut, as lines from left to right. */
export function cutGroups(rows: StudioReveal['rows']): CutGroup[] {
  const at = new Map<number, CutGroup>()
  for (const r of valid(rows)) {
    const c = cutOf(r)
    const g = at.get(c.position)
    if (g) g.names.push(r.label)
    else at.set(c.position, { position: c.position, left: c.left, right: c.right, place: r.place as number, names: [r.label] })
  }
  return [...at.values()].sort((a, b) => a.position - b.position)
}

/* ---------- The names, one batch at a time ---------- */

/** The lines named at this moment, from left to right: the order on the cake, never the order of the result. */
export function calledOut(groups: readonly CutGroup[], m: Pick<Moment, 'calling'>): CutGroup[] {
  return groups.filter((g) => m.calling.has(g.place))
}

/* ---------- The round in words ---------- */

export interface Summary {
  lines: SummaryLine[]
  /** The best boundary's own label. */
  reference: string
  /** The places whose lines stand out on the cake; furthest only when the round has one. */
  closest: number | null
  furthest: number | null
}

/** The outcome of the round from the server's places: who was closest, who was furthest, who made no cut. */
export function summaryOf(r: Released, noEntry: string): Summary {
  const cuts = valid(r.rows)
  const places = placesOf(r.rows)
  const best = showOf(r).optimum
  const at = (place: number | undefined): Row[] => cuts.filter((x) => x.place === place)
  const first = at(places[0])
  const last = at(places.at(-1))
  const race = r.counted && places.length > 1
  // The splits that are written out are told from every other cut of the round, and from the best possible one.
  const written = [best, ...(first.length === 1 ? first.map(cutOf) : []), ...(race && last.length === 1 ? last.map(cutOf) : [])]
  const round = [best, ...cuts.map(cutOf)]
  const digits = digitsFor(written, round)
  const who = (x: Row): string => `${x.label} ${splitLine(cutOf(x), cuts.map(cutOf), digits)}`

  const lines: SummaryLine[] = []
  if (cuts.length === 0) lines.push({ kind: 'plain', text: 'No cuts this round' })
  else if (!r.counted) {
    lines.push({ kind: 'plain', text: `${r.entries} ${r.entries === 1 ? 'entry' : 'entries'} · no points` })
    lines.push({ kind: 'plain', text: `The round needs ${r.minEntries}.` })
  } else if (cuts.length === 1) lines.push({ kind: 'closest', text: `Only cut · ${who(cuts[0] as Row)}` })
  else if (!race) lines.push({ kind: 'closest', text: 'All cuts tied' })
  else {
    lines.push({ kind: 'closest', text: first.length === 1 ? `Closest this round · ${who(first[0] as Row)}` : `Joint closest · ${first.length} players` })
    lines.push({ kind: 'furthest', text: last.length === 1 ? `Furthest · ${who(last[0] as Row)}` : `Joint furthest · ${last.length} players` })
  }
  const missing = r.rows.filter((x) => x.place === null)
  if (missing.length && cuts.length)
    lines.push({ kind: 'missing', text: `${noEntry} · ${missing.length > 3 ? `${missing.length} players` : listNames(missing.map((x) => x.label))}` })
  return {
    lines,
    reference: referenceLine(best, digits),
    closest: r.counted ? (places[0] ?? null) : null,
    furthest: race ? (places.at(-1) ?? null) : null,
  }
}

/**
 * What a screen reader hears at a beat before the verdict: only what that beat puts on the board, in
 * the order of the cuts on the cake. No place, no score and no winner.
 */
export function saidAt(r: Pick<StudioReveal, 'rows' | 'entries'>, t: Timeline, m: Moment): string {
  const { names, more } = calloutNames(calledOut(cutGroups(r.rows), m))
  if (names.length) {
    const all = listNames([...names.map((n) => n.name), ...(more ? [`${more} more`] : [])])
    return m.calling.has(t.finalists[0] as number) ? `the final comparison, ${all}.` : `the cuts of ${all}.`
  }
  return m.best ? 'the best cut is on the cake.' : `${r.entries} cuts on the cake.`
}

/** Strictly worse than 80/20, from the exact counts: 10 |left - right| > 6 (left + right). */
export function worseThan80(c: Pick<CutView, 'left' | 'right'>): boolean {
  return 10 * offBy(c) > 6 * (c.left + c.right)
}
