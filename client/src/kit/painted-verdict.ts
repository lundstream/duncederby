/**
 * The verdict of a painted Party reveal, shared by every game that opts into the studio: the marks
 * that tell lines apart, the names called out in the board's right column, the overall table
 * (Overall, Player, Round, Total) and the round in words on the stage floor. One look for every game,
 * so the show feels like one show.
 *
 * Pure parts (the table's rows, the callout list, label placement, the words for a screen reader) are
 * unit tested in painted-verdict.test.ts; the drawing parts draw at device resolution inside the
 * board, from released data only. Nothing here scores, ranks or breaks a tie: places, points, totals
 * and their order are the server's.
 */
import type { StudioBoard, StudioReveal } from './contract.ts'
import { backing, chalk, chalkWidth, fitLabel, fitSize, ordinal, STUDIO_INK } from './painted.ts'

type Ctx = CanvasRenderingContext2D

/** The table and the callouts list this many players; the others are counted. */
export const MAX_ROWS = 8

/* ---------- Marks: the same shape on the picture, in the table and in the words below ---------- */

export type Mark = 'closest' | 'furthest' | 'best' | 'fell' | 'disc' | 'square' | 'cross' | 'ring' | 'frame' | 'bar'

/** Tells the lines of one batch of names apart. None of them is a number or one of the verdict's marks. */
export const CALL_MARKS: readonly Mark[] = ['disc', 'square', 'cross', 'ring', 'frame', 'bar']

/** The verdict's colors: closest, furthest, over the limit (a fall), and names being called out. */
export const VERDICT_INK = { closest: STUDIO_INK.success, furthest: STUDIO_INK.danger, fell: STUDIO_INK.warm, calling: STUDIO_INK.accent } as const

/** One mark, `r` from its middle to its edge, with a dark outline so it reads on any ground. */
export function drawMark(ctx: Ctx, mark: Mark, x: number, y: number, r: number, color: string): void {
  const path = (grow: number): void => {
    const s = r + grow
    ctx.beginPath()
    const poly = (points: ReadonlyArray<readonly [number, number]>): void => {
      points.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * s, y + py * s) : ctx.moveTo(x + px * s, y + py * s)))
      ctx.closePath()
    }
    if (mark === 'closest')
      poly([
        [0, -1],
        [1, 0.85],
        [-1, 0.85],
      ])
    else if (mark === 'furthest')
      poly([
        [0, 1],
        [1, -0.85],
        [-1, -0.85],
      ])
    else if (mark === 'best')
      poly([
        [0, -1.1],
        [0.95, 0],
        [0, 1.1],
        [-0.95, 0],
      ])
    else if (mark === 'fell')
      // A tilted square: a chevron pointing down, as something that dropped.
      poly([
        [-1, -0.55],
        [0, 0.45],
        [1, -0.55],
        [1, 0.15],
        [0, 1.1],
        [-1, 0.15],
      ])
    else if (mark === 'cross')
      poly([
        [-0.36, -1],
        [0.36, -1],
        [0.36, -0.36],
        [1, -0.36],
        [1, 0.36],
        [0.36, 0.36],
        [0.36, 1],
        [-0.36, 1],
        [-0.36, 0.36],
        [-1, 0.36],
        [-1, -0.36],
        [-0.36, -0.36],
      ])
    else if (mark === 'bar') ctx.rect(x - s, y - s * 0.42, s * 2, s * 0.84)
    else if (mark === 'square' || mark === 'frame') ctx.rect(x - s * 0.88, y - s * 0.88, s * 1.76, s * 1.76)
    else ctx.arc(x, y, s, 0, Math.PI * 2)
  }
  ctx.save()
  ctx.lineJoin = 'round'
  path(0)
  ctx.lineWidth = Math.max(2, r * 0.5)
  ctx.strokeStyle = STUDIO_INK.outline
  ctx.stroke()
  ctx.fillStyle = color
  ctx.fill()
  if (mark === 'ring' || mark === 'frame') {
    path(-r * 0.5)
    ctx.fillStyle = STUDIO_INK.outline
    ctx.fill()
  }
  ctx.restore()
}

/* ---------- Placing labels ---------- */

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

/** "Sam", "Sam and Lee", "Sam, Lee and Kim". */
export const listNames = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/* ---------- The names being called out ---------- */

/** At most `max` names of the groups (each group is one line, one stop, one place on the picture), and how many are left over. */
export function calloutNames(
  groups: ReadonlyArray<{ names: readonly string[] }>,
  max = MAX_ROWS,
): { names: Array<{ line: number; name: string }>; more: number } {
  const all = groups.flatMap((g, line) => g.names.map((name) => ({ line, name })))
  if (all.length <= max) return { names: all, more: 0 }
  return { names: all.slice(0, max - 1), more: all.length - (max - 1) }
}

/** The names of this beat alone, from the top of the board's right column, each with its group's mark. */
export function drawCallouts(ctx: Ctx, board: StudioBoard, groups: ReadonlyArray<{ names: readonly string[] }>): void {
  const u = board.unit
  const { x, y, w, h } = board.aside
  const { names, more } = calloutNames(groups)
  const count = names.length + (more ? 1 : 0)
  const step = Math.min(66 * u, h / Math.max(1, count))
  const size = Math.min(64 * u, step)
  const r = 15 * u
  const left = x + r * 2 + 16 * u
  names.forEach((n, i) => {
    const cy = y + 18 * u + step * (i + 0.5)
    drawMark(ctx, CALL_MARKS[n.line % CALL_MARKS.length] as Mark, x + r + 2 * u, cy, r, VERDICT_INK.calling)
    const s = fitSize(ctx, n.name, size, x + w - left, size * 0.7)
    chalk(ctx, fitLabel(ctx, n.name, s, x + w - left), left, cy, s, { baseline: 'middle', color: VERDICT_INK.calling })
  })
  if (more) chalk(ctx, `+${more} more`, left, y + 18 * u + step * (names.length + 0.5), size * 0.8, { baseline: 'middle', color: STUDIO_INK.chalkMuted })
}

/* ---------- The table ---------- */

export interface TableRow {
  /** The official place by total after this round. */
  place: number
  label: string
  total: string
  leader: boolean
  /** This round's points and whether the entry won the round; null when the two lists cannot be joined for certain. */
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

/**
 * The overall table after this round, in the server's order: Overall, Player, Round, Total. A winner of the
 * round has the closest mark in the Round column; the overall leader has a filled place.
 * Without a certain join there is no Round column at all.
 */
export function drawTable(ctx: Ctx, board: StudioBoard, table: Table): void {
  const u = board.unit
  const x0 = board.aside.x - 2 * u
  const x1 = board.x + board.w - 9 * u
  const y = board.aside.y
  const headSize = 28 * u
  const headH = 36 * u
  const lines = Math.max(8, table.rows.length + (table.more ? 1 : 0))
  const step = (board.aside.h - headH) / lines
  const gap = 12 * u
  const head = { place: 'Overall', round: 'Round', total: 'Total' }
  const markW = (size: number): number => size * 0.52
  const widest = (texts: readonly string[], size: number): number => Math.max(0, ...texts.map((s) => chalkWidth(ctx, s, size)))
  const columns = (size: number) => {
    const place = Math.max(
      widest([head.place], headSize),
      widest(
        table.rows.map((r) => ordinal(r.place)),
        size * 0.9,
      ) +
        14 * u,
    )
    const total = Math.max(
      widest([head.total], headSize),
      widest(
        table.rows.map((r) => r.total),
        size,
      ),
    )
    const round = table.joined
      ? Math.max(
          widest([head.round], headSize),
          widest(
            table.rows.map((r) => r.round?.points ?? ''),
            size,
          ) + markW(size),
        )
      : 0
    const name = x1 - x0 - place - total - round - gap * (table.joined ? 3 : 2)
    return { place, name, round, total }
  }
  // The largest size at which every ordinary name fits; a single very wide name is fitted on its own.
  let size = Math.min(step * 0.98, 52 * u)
  const wanted = (s: number): number =>
    Math.min(
      5.1 * s,
      widest(
        table.rows.map((r) => r.label),
        s,
      ),
    )
  while (size > 36 * u && wanted(size) > columns(size).name) size -= 1
  const c = columns(size)
  const xName = x0 + c.place + gap
  const xRound = x1 - c.total - gap
  const headY = y + headH * 0.42
  const heading = (text: string, at: number, align: CanvasTextAlign): void => {
    chalk(ctx, text, at, headY, headSize, { align, baseline: 'middle', color: STUDIO_INK.chalkMuted })
  }
  heading(head.place, x0, 'left')
  heading('Player', xName, 'left')
  if (table.joined) heading(head.round, xRound, 'right')
  heading(head.total, x1, 'right')
  table.rows.forEach((row, i) => {
    const cy = y + headH + step * (i + 0.5)
    const place = ordinal(row.place)
    const placeSize = size * 0.9
    const pw = chalkWidth(ctx, place, placeSize)
    if (row.leader) {
      ctx.save()
      ctx.fillStyle = STUDIO_INK.chalk
      ctx.strokeStyle = STUDIO_INK.outline
      ctx.lineWidth = 3 * u
      ctx.beginPath()
      ctx.roundRect(x0, cy - size * 0.43, pw + 14 * u, size * 0.86, 6 * u)
      ctx.stroke()
      ctx.fill()
      ctx.restore()
      chalk(ctx, place, x0 + 7 * u, cy, placeSize, { baseline: 'middle', color: STUDIO_INK.outline, outline: 0 })
    } else chalk(ctx, place, x0 + 7 * u, cy, placeSize, { baseline: 'middle', color: STUDIO_INK.chalkMuted })
    const s = fitSize(ctx, row.label, size, c.name, size * 0.62)
    chalk(ctx, fitLabel(ctx, row.label, s, c.name), xName, cy, s, { baseline: 'middle' })
    if (row.round) {
      const color = row.round.winner ? VERDICT_INK.closest : row.round.missing ? STUDIO_INK.chalkMuted : STUDIO_INK.chalk
      const w = chalk(ctx, row.round.points, xRound, cy, size, { align: 'right', baseline: 'middle', color })
      if (row.round.winner) drawMark(ctx, 'closest', xRound - w - markW(size) * 0.62, cy, size * 0.24, VERDICT_INK.closest)
    }
    chalk(ctx, row.total, x1, cy, size, { align: 'right', baseline: 'middle' })
  })
  if (table.more)
    chalk(ctx, `+${table.more} more`, xName, y + headH + step * (table.rows.length + 0.5), size * 0.9, { baseline: 'middle', color: STUDIO_INK.chalkMuted })
}

/* ---------- The stage floor: the round in words ---------- */

export interface SummaryLine {
  /** Which mark goes with the line: the same one its entry has on the picture. `fell`: over the game's limit. */
  kind: 'closest' | 'furthest' | 'fell' | 'missing' | 'plain'
  text: string
}

/**
 * The reserved place for the outcome of the round, one line per kind of outcome. One quiet dark plate lies
 * under all of it, so a colored line reads on the orange floor as well as the green one.
 */
export function drawSummary(ctx: Ctx, board: StudioBoard, summary: { lines: readonly SummaryLine[] }): void {
  const u = board.unit
  const c = board.caption
  const cx = c.x + c.w / 2
  let y = c.y + 4 * u
  const n = summary.lines.length
  const placed = summary.lines.map((line) => {
    const small = line.kind === 'missing'
    const mark: Mark | null = line.kind === 'closest' || line.kind === 'furthest' || line.kind === 'fell' ? line.kind : null
    // Four lines need smaller letters to stay on the floor.
    const most = (small ? (n > 3 ? 36 : 42) : n === 1 ? 66 : n > 3 ? 48 : 56) * u
    const room = c.w - (mark ? 44 * u : 0)
    const size = fitSize(ctx, line.text, most, room, (n > 3 ? 30 : 34) * u)
    const w = chalkWidth(ctx, line.text, size)
    const cy = y + size * 0.5
    const color = mark ? VERDICT_INK[mark] : small ? STUDIO_INK.chalkMuted : STUDIO_INK.chalk
    y += size * 0.94 + 4 * u
    return { text: line.text, mark, size, w, cy, left: cx - w / 2 + (mark ? 18 * u : 0), color }
  })
  if (placed.length === 0) return
  const plateW = Math.max(...placed.map((p) => p.w + (p.mark ? 44 * u : 0))) + 44 * u
  backing(ctx, cx - plateW / 2, c.y - 8 * u, plateW, y - c.y + 12 * u, 12 * u)
  for (const p of placed) {
    if (p.mark) drawMark(ctx, p.mark, p.left - 26 * u, p.cy, 14 * u, p.color)
    chalk(ctx, p.text, p.left, p.cy, p.size, { baseline: 'middle', color: p.color })
  }
}

/** The settled outcome in one go, for a screen reader: the summary, then the table as it stands on the board. */
export function outcomeWords(summary: { lines: readonly SummaryLine[] }, table: Table): string {
  const row = (t: TableRow): string =>
    t.round
      ? `${ordinal(t.place)} ${t.label} ${t.round.missing ? 'no entry' : t.round.points}, total ${t.total}`
      : `${ordinal(t.place)} ${t.label}, total ${t.total}`
  const standings = table.rows.map(row).join('; ')
  return `${summary.lines.map((l) => l.text.replace(/\.$/, '')).join('. ')}. Overall: ${standings}${table.more ? `; and ${table.more} more` : ''}.`
}
