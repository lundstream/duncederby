/**
 * A released Points round of Hold My Chalk as the painted reveal tells it. Pure: from the public rows,
 * the released standings and the game's `show` to beats, chalk positions at any moment, and words.
 * Nothing here scores, ranks or breaks a tie: places, points, totals and their order are the server's.
 *
 * The beats, from the release (beats.ts):
 * - the books slide away; every chalk stands at the start, unnamed.
 * - from ROLL_AT: the chalks roll together at SPEED times real speed, the same for every desk; each stops
 *   where its player stopped it, and those that went too far roll off the edge and drop to the floor,
 *   breaking in two. The roll lasts as long as the desk's own roll plus the drop, whatever anyone pressed.
 * - a pause of PAUSE_MS, the same in every room, in which the edge close-up comes in.
 * - the names from the worst place upwards, the two best together, the verdict, the gavel: the studio's
 *   shared rhythm (client/src/kit/painted-rhythm.ts) at this game's PACE.
 * - with the verdict the desk makes room for the table in one movement (TRANSITION_MS).
 * A round that is not a race (one entry, all tied, not counted) shows its verdict when the roll ends.
 */
import type { StudioReveal } from '../../client/src/kit/contract.ts'
import { type Beat, beatAt, placesOf, type Rhythm, rhythmOf } from '../../client/src/kit/painted-rhythm.ts'
import { calloutNames, listNames, type SummaryLine } from '../../client/src/kit/painted-verdict.ts'
import { hashSeed } from '@duncederby/shared/profile/rng.ts'
import { BOOKS_MS, CLOSEUP_MS, DROP_MS, PACE, PAUSE_MS, ROLL_AT, rollEndOf, SPEED, TRANSITION_MS } from './beats.ts'
import { type Desk, positionAt } from './desk.ts'
import type { ChalkShow, StopView } from './view.ts'

type Row = StudioReveal['rows'][number]

export { BOOKS_MS, DROP_MS, PAUSE_MS, ROLL_AT, SPEED } from './beats.ts'

export const showOf = (r: Pick<StudioReveal, 'show'>): ChalkShow => r.show as ChalkShow
const stopOf = (r: Row): StopView => r.entry as StopView

/** The rows with a valid stop. A missing entry has no place and is never treated as a stop. */
export const validRows = (rows: StudioReveal['rows']): Row[] => rows.filter((r) => r.place !== null && r.entry !== null)

/** Everyone whose chalk stopped at the same millimetre: one place, one group. */
export interface StopGroup {
  positionMm: number
  fell: boolean
  distanceMm: number
  place: number
  names: string[]
}

/** The rows with a valid stop as groups, from the left end of the desk to the floor. */
export function stopGroups(rows: StudioReveal['rows']): StopGroup[] {
  const at = new Map<number, StopGroup>()
  for (const r of validRows(rows)) {
    const s = stopOf(r)
    const g = at.get(s.positionMm)
    if (g) g.names.push(r.label)
    else at.set(s.positionMm, { positionMm: s.positionMm, fell: s.fell, distanceMm: s.distanceMm, place: r.place as number, names: [r.label] })
  }
  return [...at.values()].sort((a, b) => a.positionMm - b.positionMm)
}

/* ---------- Beats ---------- */

export interface Timeline extends Rhythm {
  /** When the last chalk has come to rest, from the release. */
  rollEnd: number
  /** Any valid stop at all: otherwise there is nothing to roll. */
  rolls: boolean
}

export function timelineOf(r: Pick<StudioReveal, 'rows' | 'counted'>, desk: Pick<Desk, 'edgeMs'>): Timeline {
  const rolls = validRows(r.rows).length > 0
  const rollEnd = rollEndOf(desk.edgeMs, rolls)
  const rhythm = rhythmOf(r, rollEnd + PAUSE_MS, rollEnd, PACE)
  // The picture stands still once the gavel has struck and the desk has made room for the table.
  return { ...rhythm, settledAt: Math.max(rhythm.settledAt, rhythm.verdictAt + TRANSITION_MS), rollEnd, rolls }
}

/** An ease in and out, from 0 to 1. */
const ease = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

export interface Moment extends Beat {
  /** How far the books have slid away (0 standing, 1 gone). */
  books: number
  /** Milliseconds of rolling so far (0 before the roll, the whole roll after it). */
  rolled: number
  /** The unnamed pause of a race, after the roll. */
  suspense: boolean
  /** The edge close-up: 0 not yet, rising to 1 once it is in. */
  closeUp: number
  /** The desk making room for the table: 0 the whole board, 1 its place beside the table. */
  room: number
}

export function momentAt(t: Timeline, desk: Pick<Desk, 'edgeMs'>, ageMs: number, reduced: boolean): Moment {
  const whole = desk.edgeMs + DROP_MS
  // Reduced motion: the same information at the same beats, as still pictures.
  const books = reduced ? (ageMs >= ROLL_AT ? 1 : 0) : Math.max(0, Math.min(1, ageMs / BOOKS_MS))
  const rolled = !t.rolls ? 0 : reduced ? (ageMs >= t.rollEnd ? whole : 0) : Math.max(0, Math.min(whole, (ageMs - ROLL_AT) * SPEED))
  const closeUp = !t.rolls ? 0 : reduced ? (ageMs >= t.rollEnd ? 1 : 0) : Math.max(0, Math.min(1, (ageMs - t.rollEnd) / CLOSEUP_MS))
  const room = reduced ? (ageMs >= t.verdictAt ? 1 : 0) : ease((ageMs - t.verdictAt) / TRANSITION_MS)
  return {
    ...beatAt(t, ageMs, reduced),
    books,
    rolled,
    suspense: t.race && ageMs >= t.rollEnd && ageMs < t.rollEnd + PAUSE_MS,
    closeUp,
    room,
  }
}

/** Where one chalk is after `rolled` ms: on the desk (mm from the start), or dropping to the floor. */
export interface ChalkAt {
  /** mm from the start along the desk; for a fall, the mm on the floor it lands at once it has. */
  mm: number
  /** 0 on the desk, rising to 1 on the floor. */
  drop: number
  /** The chalk has stopped for good. */
  still: boolean
}

export function chalkAt(desk: Desk, s: Pick<StopView, 'elapsedMs' | 'positionMm' | 'fell'>, rolled: number): ChalkAt {
  if (!s.fell) {
    const t = Math.min(rolled, s.elapsedMs)
    return { mm: positionAt(desk, Math.max(0, Math.round(t))), drop: 0, still: rolled >= s.elapsedMs }
  }
  // Over the edge: it rolls to the edge, then drops and lands as far out as it went too far.
  const edgeAt = desk.edgeMs
  if (rolled < edgeAt) return { mm: positionAt(desk, Math.max(0, Math.round(rolled))), drop: 0, still: false }
  const f = Math.min(1, (rolled - edgeAt) / DROP_MS)
  return { mm: desk.lengthMm + (s.positionMm - desk.lengthMm) * f, drop: f, still: f >= 1 }
}

/* ---------- The round in words ---------- */

export interface Summary {
  lines: SummaryLine[]
  /** The places whose chalks stand out: closest (the round's best) and furthest on the desk, when there are such. */
  closest: number | null
  furthest: number | null
  /** Places of the chalks that fell. */
  fell: Set<number>
}

const mm = (s: Pick<StopView, 'distanceMm'>): string => `${s.distanceMm} mm`

/** The outcome of the round from the server's places: closest and furthest on the desk, who fell, who made no stop. */
export function summaryOf(r: Pick<StudioReveal, 'rows' | 'counted' | 'entries' | 'minEntries'>, noEntry: string): Summary {
  const stops = validRows(r.rows)
  const places = placesOf(r.rows)
  const on = stops.filter((x) => !stopOf(x).fell)
  const off = stops.filter((x) => stopOf(x).fell)
  const onPlaces = [...new Set(on.map((x) => x.place as number))].sort((a, b) => a - b)
  const at = (list: Row[], place: number | undefined): Row[] => list.filter((x) => x.place === place)
  const lines: SummaryLine[] = []
  let closest: number | null = null
  let furthest: number | null = null
  if (stops.length === 0) lines.push({ kind: 'plain', text: 'No stops this round' })
  else if (!r.counted) {
    lines.push({ kind: 'plain', text: `${r.entries} ${r.entries === 1 ? 'entry' : 'entries'} · no points` })
    lines.push({ kind: 'plain', text: `The round needs ${r.minEntries}.` })
  } else if (on.length === 0) {
    // Everyone over the edge: the smallest overshoot is the round's best.
    const first = at(off, places[0])
    lines.push({ kind: 'fell', text: 'Everybody fell off.' })
    if (off.length > 1)
      lines.push({
        kind: 'closest',
        text:
          first.length === 1
            ? `Smallest overshoot · ${(first[0] as Row).label} ${mm(stopOf(first[0] as Row))}`
            : `Joint smallest overshoot · ${first.length} players`,
      })
    closest = places[0] ?? null
  } else {
    const first = at(on, onPlaces[0])
    const last = at(on, onPlaces.at(-1))
    closest = onPlaces[0] ?? null
    if (on.length === 1 && off.length === 0) lines.push({ kind: 'closest', text: `Only stop · ${(first[0] as Row).label} ${mm(stopOf(first[0] as Row))}` })
    else if (onPlaces.length === 1 && off.length === 0) lines.push({ kind: 'closest', text: 'All stops tied' })
    else
      lines.push({
        kind: 'closest',
        text:
          first.length === 1 ? `Closest to the edge · ${(first[0] as Row).label} ${mm(stopOf(first[0] as Row))}` : `Joint closest · ${first.length} players`,
      })
    if (onPlaces.length > 1) {
      furthest = onPlaces.at(-1) ?? null
      lines.push({
        kind: 'furthest',
        text:
          last.length === 1 ? `Furthest from the edge · ${(last[0] as Row).label} ${mm(stopOf(last[0] as Row))}` : `Joint furthest · ${last.length} players`,
      })
    }
    // One fall is named; more are counted.
    if (off.length) lines.push({ kind: 'fell', text: `Over the edge · ${off.length === 1 ? (off[0] as Row).label : `${off.length} players`}` })
  }
  const missing = r.rows.filter((x) => x.place === null)
  if (missing.length && stops.length)
    lines.push({ kind: 'missing', text: `${noEntry} · ${missing.length > 3 ? `${missing.length} players` : listNames(missing.map((x) => x.label))}` })
  return { lines, closest, furthest, fell: new Set(off.map((x) => x.place as number)) }
}

/** The groups named at this moment, in their order on the desk, never in the order of the result. */
export function calledOut(groups: readonly StopGroup[], m: Pick<Moment, 'calling'>): StopGroup[] {
  return groups.filter((g) => m.calling.has(g.place))
}

/** What a screen reader hears at a beat before the verdict: only what that beat shows. No place, no score, no winner. */
export function saidAt(r: Pick<StudioReveal, 'rows' | 'entries'>, t: Timeline, m: Moment): string {
  const { names, more } = calloutNames(calledOut(stopGroups(r.rows), m))
  if (names.length) {
    const all = listNames([...names.map((n) => n.name), ...(more ? [`${more} more`] : [])])
    return m.calling.has(t.finalists[0] as number) ? `the final comparison, ${all}.` : `the stops of ${all}.`
  }
  if (m.suspense) return 'every chalk has come to rest.'
  return m.rolled > 0 ? 'the chalks are rolling.' : `${r.entries} ${r.entries === 1 ? 'chalk' : 'chalks'} at the start.`
}

/** The Judge raises an eyebrow with the verdict of a race in which a chalk fell: never before it. */
export function judgeRaises(r: Pick<StudioReveal, 'rows'>, t: Timeline, ageMs: number): boolean {
  return t.race && ageMs >= t.verdictAt && validRows(r.rows).some((x) => stopOf(x).fell)
}

/** The Presenter's short lines for the unnamed pause; null is silence. Never a hint at a result. */
export const LINES = ['Nobody touch the desk.', 'Steady hands, everyone.', 'Mind the edge.', 'I can hardly look.', null, null] as const

/** When everybody fell, on some desks (by seed) the Presenter says this instead. */
export const ALL_FELL_LINE = "That desk wasn't regulation size."

/**
 * The Presenter's line, from the desk's seed alone; when every chalk on the TV has fallen (which it shows by
 * then), every other desk gets the regulation line instead. Never a hint at what is not on the TV yet.
 */
export function lineFor(seed: number, allFell = false): string | null {
  if (allFell && hashSeed(`line|regulation|${seed}`) % 2 === 0) return ALL_FELL_LINE
  return LINES[hashSeed(`line|chalk|${seed}`) % LINES.length] as string | null
}

/** Every valid stop fell (and there was at least one). */
export function everyoneFell(rows: StudioReveal['rows']): boolean {
  const stops = validRows(rows)
  return stops.length > 0 && stops.every((x) => stopOf(x).fell)
}

/* ---------- The edge close-up ---------- */

/** How many millimetres the close-up shows: the smallest of these that holds what it must show. */
export const CLOSE_UP_RANGES = [20, 50, 100, 200, 300] as const

/** One mark in the close-up: every stop at one millimetre, with how many players made it. */
export interface CloseMark {
  /** Millimetres from the edge: on the desk for a stop, past it for a fall. */
  distanceMm: number
  fell: boolean
  count: number
  place: number
  names: string[]
}

/**
 * What the close-up of the last stretch shows, from released rows alone:
 * - 'near': the stops within `rangeMm` of the edge (the two nearest groups always among them), one mark per millimetre.
 * - 'far': nobody stopped within the longest range; the nearest stop's distance is written on the ruler instead.
 * - 'fell': nobody stayed on; the edge with the smallest overshoot marked beyond it (`beyondMm` of air shown).
 * - 'none': no stop at all.
 */
export interface CloseUp {
  kind: 'near' | 'far' | 'fell' | 'none'
  rangeMm: number
  beyondMm: number
  marks: CloseMark[]
  /** 'far': the nearest stop's distance. */
  nearestMm: number | null
}

const rangeFor = (mm: number): number => CLOSE_UP_RANGES.find((r) => r >= Math.ceil(mm * 1.15)) ?? (CLOSE_UP_RANGES.at(-1) as number)

export function closeUpOf(rows: StudioReveal['rows']): CloseUp {
  const groups = stopGroups(rows)
  const mark = (g: StopGroup): CloseMark => ({ distanceMm: g.distanceMm, fell: g.fell, count: g.names.length, place: g.place, names: g.names })
  const on = groups.filter((g) => !g.fell).sort((a, b) => a.distanceMm - b.distanceMm)
  const off = groups.filter((g) => g.fell).sort((a, b) => a.distanceMm - b.distanceMm)
  if (!on.length && !off.length) return { kind: 'none', rangeMm: 0, beyondMm: 0, marks: [], nearestMm: null }
  if (!on.length) {
    const first = off[0] as StopGroup
    const r = rangeFor(Math.max(1, first.distanceMm))
    return { kind: 'fell', rangeMm: r, beyondMm: r, marks: [mark(first)], nearestMm: null }
  }
  const longest = CLOSE_UP_RANGES.at(-1) as number
  const first = on[0] as StopGroup
  if (first.distanceMm > longest) return { kind: 'far', rangeMm: 100, beyondMm: 20, marks: [], nearestMm: first.distanceMm }
  // The two nearest stops on the desk, unless the second is too far to share the ruler with the first.
  const second = on[1]
  const reach = second && second.distanceMm <= longest ? second.distanceMm : first.distanceMm
  const r = rangeFor(Math.max(1, reach))
  return { kind: 'near', rangeMm: r, beyondMm: Math.round(r * 0.2), marks: on.filter((g) => g.distanceMm <= r).map(mark), nearestMm: null }
}

/** A lane across the desk for each player, by label, so the order says nothing about the result. */
export function lanesOf(rows: StudioReveal['rows']): Map<string, number> {
  const labels = validRows(rows)
    .map((r) => r.label)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return new Map(labels.map((l, i) => [l, i]))
}
