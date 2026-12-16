/**
 * A released Points round as the painted reveal shows it. Pure: from the public rows and the game's
 * `show` to groups of cuts, the rail and the words. Nothing here scores, ranks or breaks a tie:
 * places and points are the server's, cuts are told apart by their column boundary, and a close
 * result is explained with the exact pixel counts, never with rounded percentages.
 */
import type { StudioReveal } from '../../client/src/kit/contract.ts'
import type { Moment, Timeline } from './painted-timeline.ts'
import type { CutView, HalfBakedShow } from './view.ts'

/** One line on the cake: everyone who cut at the same column boundary. */
export interface CutGroup {
  position: number
  left: number
  right: number
  place: number
  /** What ties the line to its names in the rail: the place, with a letter when the place has several lines ("2a", "2b"). */
  key: string
  names: string[]
}

/** The rows with a valid cut, as lines from left to right. */
export function cutGroups(rows: StudioReveal['rows']): CutGroup[] {
  const at = new Map<number, CutGroup>()
  for (const r of rows) {
    const c = r.entry as CutView | null
    if (!c || r.place === null) continue
    const g = at.get(c.position)
    if (g) g.names.push(r.label)
    else at.set(c.position, { position: c.position, left: c.left, right: c.right, place: r.place, key: String(r.place), names: [r.label] })
  }
  const groups = [...at.values()].sort((a, b) => a.position - b.position)
  for (const place of new Set(groups.map((g) => g.place))) {
    const same = groups.filter((g) => g.place === place)
    if (same.length > 1) same.forEach((g, i) => (g.key = `${place}${String.fromCharCode(97 + i)}`))
  }
  return groups
}

/** The distinct places with a valid cut, best first. */
export function placesOf(rows: StudioReveal['rows']): number[] {
  return [...new Set(rows.flatMap((r) => (r.place === null ? [] : [r.place])))].sort((a, b) => a - b)
}

/** |left - right| in cake pixels: the figure the server ranks by. */
export const offBy = (c: Pick<CutView, 'left' | 'right'>): number => Math.abs(c.left - c.right)

/**
 * The best boundary's label. "Exact half" only when the pixel counts are equal; otherwise as many
 * decimals as it takes to show that they are not.
 */
export function bestLabel(best: Pick<CutView, 'left' | 'right'>): string {
  if (best.left === best.right) return 'Exact half 50 / 50'
  const total = best.left + best.right
  for (let digits = 0; ; digits++) {
    const l = ((best.left / total) * 100).toFixed(digits)
    const r = ((best.right / total) * 100).toFixed(digits)
    if (l !== r || digits > 6) return `Best cut ${l} / ${r}`
  }
}

export interface RailRow {
  kind: 'cut' | 'heading' | 'missing' | 'more'
  key: string | null
  text: string
  points: string | null
  place: number | null
}

/** The rail: rows by the server's place, then those without a cut under their own heading. At most `max` lines. */
export function railRows(rows: StudioReveal['rows'], noEntry: string, max = 9): RailRow[] {
  const keys = new Map<number, string>()
  for (const g of cutGroups(rows)) keys.set(g.position, g.key)
  const out: RailRow[] = []
  for (const r of rows) {
    if (r.place === null) continue
    out.push({ kind: 'cut', key: keys.get((r.entry as CutView).position) ?? null, text: r.label, points: `+${r.points}`, place: r.place })
  }
  const missing = rows.filter((r) => r.place === null)
  if (missing.length) {
    out.push({ kind: 'heading', key: null, text: noEntry, points: null, place: null })
    for (const r of missing) out.push({ kind: 'missing', key: null, text: r.label, points: `+${r.points}`, place: null })
  }
  if (out.length <= max) return out
  const shown = out.slice(0, max - 1)
  while (shown.at(-1)?.kind === 'heading') shown.pop()
  const people = rows.length - shown.filter((r) => r.kind !== 'heading').length
  return [...shown, { kind: 'more', key: null, text: `+${people} more`, points: null, place: null }]
}

const list = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** The verdict in one line, and the exact figures that explain it in another. */
export function verdictWords(r: Pick<StudioReveal, 'rows' | 'counted' | 'entries' | 'minEntries'>): { verdict: string; why: string } {
  const places = placesOf(r.rows)
  if (places.length === 0 || !r.counted) {
    // Today's words for a round without enough entries.
    return { verdict: `${r.entries} ${r.entries === 1 ? 'entry' : 'entries'} · no points`, why: `The round needs ${r.minEntries}.` }
  }
  const at = (place: number) => r.rows.filter((x) => x.place === place)
  const first = at(places[0] as number)
  const off = (rows: ReturnType<typeof at>): string => {
    const d = offBy(rows[0]?.entry as CutView)
    return d === 0 ? 'Perfect cut' : `Off by ${d} px`
  }
  if (r.entries === 1) return { verdict: `One cut: ${first[0]?.label ?? ''}`, why: off(first) }
  if (places.length === 1) return { verdict: `All ${r.entries} cuts tied`, why: off(first) }
  const next = off(at(places[1] as number))
  return {
    verdict: first.length > 3 ? `${first.length} tied for closest` : `Closest: ${list(first.map((x) => x.label))}`,
    why: `${off(first)} · next best ${next.charAt(0).toLowerCase()}${next.slice(1)}`,
  }
}

/**
 * What a screen reader hears at a beat before the verdict: only what that beat puts on the board.
 * The names come with their beat, the result never before it.
 */
export function saidAt(r: Pick<StudioReveal, 'rows' | 'entries'>, t: Timeline, m: Moment): string {
  const at = (place: number): string =>
    `${place}. ${r.rows
      .filter((x) => x.place === place)
      .map((x) => x.label)
      .join(', ')}`
  if (m.comparing) return `the final comparison. ${t.finalists.map(at).join('; ')}.`
  const batch = t.batches.filter((b) => b.places.every((p) => m.named.has(p))).at(-1)
  if (batch) return `${batch.places.map(at).join('; ')}.`
  return m.best ? 'the best cut is on the cake.' : `${r.entries} cuts on the cake.`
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

export const showOf = (r: Pick<StudioReveal, 'show'>): HalfBakedShow => r.show as HalfBakedShow
