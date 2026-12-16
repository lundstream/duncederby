/**
 * A released Points round as the painted reveal shows it. Pure: from the public rows, the released
 * standings and the game's `show` to lines on the cake, the table and the words. Nothing here scores,
 * ranks or breaks a tie: places, points, totals and their order are the server's, and cuts are told
 * apart by their column boundary.
 */
import type { StudioReveal } from '../../client/src/kit/contract.ts'
import { ordinal } from '../../client/src/kit/painted.ts'
import type { Moment, Timeline } from './painted-timeline.ts'
import { digitsFor, offBy, referenceLine, splitLine } from './party-split.ts'
import type { CutView, HalfBakedShow } from './view.ts'

type Row = StudioReveal['rows'][number]
type Released = Pick<StudioReveal, 'rows' | 'show' | 'counted' | 'entries' | 'minEntries'>

/** The table and the callouts list this many players; the others are counted. Their cuts stay on the cake. */
export const MAX_ROWS = 8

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

/** The distinct places with a valid cut, best first. */
export function placesOf(rows: StudioReveal['rows']): number[] {
  return [...new Set(valid(rows).map((r) => r.place as number))].sort((a, b) => a - b)
}

/**
 * The places that can have a beat of their own before the final comparison. The round's list is counted in
 * lines: the cuts, then a heading and the missing entries. With more than nine lines only the places in
 * the first eight get a beat, so a large room's reveal is no longer than a small one's.
 */
export function placesWithBeat(rows: StudioReveal['rows'], lines = 9): Set<number> {
  const cuts = valid(rows)
  const missing = rows.length - cuts.length
  const all = cuts.length + (missing ? missing + 1 : 0) <= lines
  return new Set((all ? cuts : cuts.slice(0, lines - 1)).map((r) => r.place as number))
}

/* ---------- The names, one batch at a time ---------- */

/** The lines named at this moment, from left to right: the order on the cake, never the order of the result. */
export function calledOut(groups: readonly CutGroup[], m: Pick<Moment, 'calling'>): CutGroup[] {
  return groups.filter((g) => m.calling.has(g.place))
}

/** At most `max` names of the lines, and how many are left over. */
export function calloutNames(groups: readonly CutGroup[], max = MAX_ROWS): { names: Array<{ line: number; name: string }>; more: number } {
  const all = groups.flatMap((g, line) => g.names.map((name) => ({ line, name })))
  if (all.length <= max) return { names: all, more: 0 }
  return { names: all.slice(0, max - 1), more: all.length - (max - 1) }
}

/* ---------- The table ---------- */

export interface TableRow {
  /** The official place by total after this round. */
  place: number
  label: string
  total: string
  leader: boolean
  /** This round's points and whether the cut won the round; null when the two lists cannot be joined for certain. */
  round: { points: string; winner: boolean; missing: boolean } | null
}

export interface Table {
  /** Every standing has its one row of the round: the Round column can be shown. */
  joined: boolean
  rows: TableRow[]
  /** Players below the last row. */
  more: number
}

/**
 * The released standings in the server's own order, each with its points of this round. The two lists
 * carry no common key but the public label, so they are joined by the exact label, and only when that is
 * one to one. Otherwise nobody is given points that may be somebody else's: the standings stand alone.
 */
export function tableOf(r: Pick<StudioReveal, 'rows' | 'standings' | 'counted'>, max = MAX_ROWS): Table {
  const byLabel = new Map(r.rows.map((x) => [x.label, x]))
  const joined =
    r.rows.length === r.standings.length &&
    byLabel.size === r.rows.length &&
    new Set(r.standings.map((s) => s.label)).size === r.standings.length &&
    r.standings.every((s) => byLabel.has(s.label))
  const shown = r.standings.length > max ? r.standings.slice(0, max - 1) : r.standings
  return {
    joined,
    more: r.standings.length - shown.length,
    rows: shown.map((s) => {
      const x = joined ? byLabel.get(s.label) : undefined
      return {
        place: s.place,
        label: s.label,
        total: s.total,
        leader: s.place === 1,
        round: x ? { points: `+${x.points}`, winner: r.counted && x.place === 1, missing: x.place === null } : null,
      }
    }),
  }
}

/* ---------- The round in words ---------- */

export interface SummaryLine {
  /** Which mark goes with the line: the same one the line on the cake has. */
  kind: 'closest' | 'furthest' | 'missing' | 'plain'
  text: string
}

export interface Summary {
  lines: SummaryLine[]
  /** The best boundary's own label. */
  reference: string
  /** The places whose lines stand out on the cake; furthest only when the round has one. */
  closest: number | null
  furthest: number | null
}

const list = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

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
    lines.push({ kind: 'missing', text: `${noEntry} · ${missing.length > 3 ? `${missing.length} players` : list(missing.map((x) => x.label))}` })
  return {
    lines,
    reference: referenceLine(best, digits),
    closest: r.counted ? (places[0] ?? null) : null,
    furthest: race ? (places.at(-1) ?? null) : null,
  }
}

/** The settled outcome in one go, for a screen reader: the summary, then the table as it stands on the board. */
export function outcomeWords(summary: Summary, table: Table): string {
  const row = (t: TableRow): string =>
    t.round
      ? `${ordinal(t.place)} ${t.label} ${t.round.missing ? 'no entry' : t.round.points}, total ${t.total}`
      : `${ordinal(t.place)} ${t.label}, total ${t.total}`
  const standings = table.rows.map(row).join('; ')
  return `${summary.lines.map((l) => l.text.replace(/\.$/, '')).join('. ')}. Overall: ${standings}${table.more ? `; and ${table.more} more` : ''}.`
}

/**
 * What a screen reader hears at a beat before the verdict: only what that beat puts on the board, in
 * the order of the cuts on the cake. No place, no score and no winner.
 */
export function saidAt(r: Pick<StudioReveal, 'rows' | 'entries'>, t: Timeline, m: Moment): string {
  const { names, more } = calloutNames(calledOut(cutGroups(r.rows), m))
  if (names.length) {
    const all = list([...names.map((n) => n.name), ...(more ? [`${more} more`] : [])])
    return m.calling.has(t.finalists[0] as number) ? `the final comparison, ${all}.` : `the cuts of ${all}.`
  }
  return m.best ? 'the best cut is on the cake.' : `${r.entries} cuts on the cake.`
}

/** Strictly worse than 80/20, from the exact counts: 10 |left - right| > 6 (left + right). */
export function worseThan80(c: Pick<CutView, 'left' | 'right'>): boolean {
  return 10 * offBy(c) > 6 * (c.left + c.right)
}

/**
 * Places labels of the given widths as near as possible to their marks without overlap, in the
 * marks' order and inside [min, max]. The marks themselves never move; only the labels do.
 */
export function spreadLabels(marks: readonly number[], widths: readonly number[], gap: number, min: number, max: number): number[] {
  // With the needed distances taken out, the nearest non-overlapping places are an isotonic regression.
  const offset: number[] = []
  widths.forEach((w, i) => offset.push(i === 0 ? 0 : (offset[i - 1] as number) + (widths[i - 1] as number) / 2 + w / 2 + gap))
  const blocks: Array<{ sum: number; n: number }> = []
  marks.forEach((m, i) => {
    blocks.push({ sum: m - (offset[i] as number), n: 1 })
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1] as { sum: number; n: number }
      const a = blocks[blocks.length - 2] as { sum: number; n: number }
      if (a.sum / a.n <= b.sum / b.n) break
      blocks.splice(-2, 2, { sum: a.sum + b.sum, n: a.n + b.n })
    }
  })
  const out = blocks.flatMap((b) => new Array<number>(b.n).fill(b.sum / b.n)).map((y, i) => y + (offset[i] as number))
  if (!out.length) return out
  // Kept inside the area from both sides, again without overlap.
  for (let i = 0; i < out.length; i++) {
    const lo = i === 0 ? min + (widths[0] as number) / 2 : (out[i - 1] as number) + (widths[i - 1] as number) / 2 + (widths[i] as number) / 2 + gap
    out[i] = Math.max(out[i] as number, lo)
  }
  for (let i = out.length - 1; i >= 0; i--) {
    const hi = i === out.length - 1 ? max - (widths[i] as number) / 2 : (out[i + 1] as number) - (widths[i + 1] as number) / 2 - (widths[i] as number) / 2 - gap
    out[i] = Math.min(out[i] as number, hi)
  }
  return out
}
