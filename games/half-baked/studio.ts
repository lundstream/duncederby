/**
 * Half Baked in the painted Party studio (the optional `studio` hook): the painted cake while a
 * round is played, and the released round told in beats (painted-timeline.ts): every cut on the
 * cake, the best boundary, the names from the back one batch at a time, the two best places together,
 * and the verdict: the closest and the furthest cut marked on the cake, the overall table beside it
 * and the round in words below. That picture stands until the organizer moves on.
 *
 * The cake keeps one place on the board from the opening of a round to the end of its reveal, so a
 * mark is always where the player saw that part of the cake. Everything comes from public data: the
 * task while the round is played, the released rows, the released standings and the game's `show`
 * afterwards. Every frame is drawn from the reveal's age alone, so there is nothing to start,
 * repeat or cancel.
 */
import type { StudioBoard, StudioCues, StudioHook, StudioReveal } from '../../client/src/kit/contract.ts'
import { backing, chalk, chalkWidth, chip, fitLabel, fitSize, ordinal, STUDIO_INK } from '../../client/src/kit/painted.ts'
import { type Cake, generateCake } from './cake.ts'
import { drawPaintedCake } from './painted-cake.ts'
import { boundaryX, type CakeTransform, cakeTransform } from './painted-geometry.ts'
import {
  calledOut,
  calloutNames,
  type CutGroup,
  cutGroups,
  outcomeWords,
  saidAt,
  showOf,
  spreadLabels,
  type Summary,
  summaryOf,
  type Table,
  tableOf,
} from './painted-reveal.ts'
import { judgeRaises, lineFor, type Moment, momentAt, timelineOf } from './painted-timeline.ts'
import type { HalfBakedTask } from './view.ts'
import { words } from './words.ts'

type Ctx = CanvasRenderingContext2D

let last: Cake | null = null
let lastSeed: number | null = null
function cakeOf(task: unknown): Cake {
  const seed = (task as HalfBakedTask).cakeSeed
  if (!last || lastSeed !== seed) {
    last = generateCake(seed)
    lastSeed = seed
  }
  return last
}

/** The cake's place: the middle of the board left of the right column, at the pixel stage's own cell size. */
export function cakeOn(board: StudioBoard, cake: Pick<Cake, 'width' | 'height'>): CakeTransform {
  return cakeTransform(cake, (board.x + board.aside.x) / 2, board.y + board.h / 2, board.cell)
}

/* ---------- Marks: the same shape on the cake, in the table and in the words below ---------- */

type Mark = 'closest' | 'furthest' | 'best' | 'disc' | 'square' | 'cross' | 'ring' | 'frame' | 'bar'

/** Tells the lines of one batch of names apart. None of them is a number or one of the verdict's marks. */
const CALL_MARKS: readonly Mark[] = ['disc', 'square', 'cross', 'ring', 'frame', 'bar']

const INK = { closest: STUDIO_INK.success, furthest: STUDIO_INK.danger, calling: STUDIO_INK.accent } as const

/** One mark, `r` from its middle to its edge, with a dark outline so it reads on the plate and on the board. */
function drawMark(ctx: Ctx, mark: Mark, x: number, y: number, r: number, color: string): void {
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

/* ---------- The lines on the cake ---------- */

/** The lines reach this far over and under the cake (design units). */
const OVERSHOOT = 14

/** Under every player's line: one thin, soft, dark stroke, so cream reads on light frosting and on the plate. */
const UNDER = 'rgba(74,24,38,0.62)'
/** Under the verdict's two marked cuts it is as dark as the gold line's. */
const UNDER_MARKED = 'rgba(30,12,22,0.9)'

type Pattern = 'cut' | 'called' | 'closest' | 'furthest'

/** Dash and gap in design units. The furthest line is dots, the closest one long dashes; ordinary cuts are short dashes. */
const PATTERN: Record<Pattern, { on: number; off: number; color: string }> = {
  cut: { on: 15, off: 11, color: STUDIO_INK.chalk },
  called: { on: 15, off: 11, color: INK.calling },
  closest: { on: 46, off: 9, color: INK.closest },
  furthest: { on: 0, off: 9, color: INK.furthest },
}

interface LineStyle {
  pattern: Pattern
  alpha: number
}

const lineSpan = (t: CakeTransform, cake: Pick<Cake, 'height'>, unit: number): { top: number; h: number } => {
  const top = Math.round(t.oy - OVERSHOOT * unit)
  return { top, h: Math.round(cake.height * t.cell + OVERSHOOT * 2 * unit) }
}

/**
 * Half the gold line's width: the reference is solid and wider than any ordinary cut, a little less so when a
 * cut is on the very next column.
 */
function goldHalf(cell: number, groups: readonly CutGroup[], best: number): number {
  const wide = Math.max(2, Math.round(cell / 2))
  return groups.some((g) => Math.abs(g.position - best) === 1) ? Math.max(2, wide - 1) : wide
}

/**
 * The players' lines, exactly on their column boundaries: the ordinary ones first, then those that stand
 * out, over them. Neighbours share the space between them, so distinct boundaries always stay distinct
 * lines; beside an ordinary cut a line that stands out keeps its width and the ordinary one gives way. Until
 * the verdict a cut on the best boundary is thin dashes on the gold.
 */
function drawCutLines(
  ctx: Ctx,
  t: CakeTransform,
  cake: Cake,
  groups: readonly CutGroup[],
  best: number | null,
  unit: number,
  style: (g: CutGroup) => LineStyle | null,
) {
  const { top, h } = lineSpan(t, cake, unit)
  const gold = best === null ? 0 : goldHalf(t.cell, groups, best)
  const lines = groups.flatMap((g) => {
    const s = style(g)
    return s ? [{ g, s, strong: s.pattern !== 'cut' }] : []
  })
  /** The room on either side of a line before it meets what its nearest neighbours need. */
  const roomOf = (l: (typeof lines)[number], edge: number): number => {
    const rooms = lines
      .filter((o) => o !== l && o.g.position !== best)
      .map((o) => {
        const apart = Math.abs(o.g.position - l.g.position) * t.cell
        if (o.strong === l.strong) return Math.floor(apart / 2) - edge - (l.strong ? 0 : 1)
        return l.strong ? apart - 1 - edge : 1 + Math.max(0, apart - t.cell)
      })
    if (best !== null && l.g.position !== best) rooms.push(Math.abs(best - l.g.position) * t.cell - gold - 1 - edge)
    return Math.min(99, ...rooms)
  }
  for (const l of [...lines].sort((a, b) => Number(a.strong) - Number(b.strong))) {
    const { g, s } = l
    const p = PATTERN[s.pattern]
    const x = boundaryX(t, g.position)
    const onGold = g.position === best
    const marked = s.pattern === 'closest' || s.pattern === 'furthest'
    const thin = Math.max(1, Math.round(t.cell / 6))
    const wanted = Math.round(l.strong ? t.cell / 2.1 : t.cell / 4)
    // The verdict's marked lines have a stronger edge where there is room for it.
    const broad = marked ? Math.max(1, Math.round((t.cell / 6) * 1.6)) : thin
    const edge = roomOf(l, broad) >= wanted ? broad : thin
    const half = Math.max(1, Math.min(wanted, onGold ? gold - 2 : roomOf(l, edge)))
    ctx.globalAlpha = s.alpha
    if (!onGold) {
      ctx.fillStyle = marked ? UNDER_MARKED : UNDER
      ctx.fillRect(x - half - edge, top - edge, (half + edge) * 2, h + edge * 2)
    }
    ctx.fillStyle = p.color
    if (s.pattern === 'furthest') {
      const r = half + edge
      const step = r * 2 + Math.round(p.off * unit)
      for (let y = top + half; y <= top + h; y += step) {
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
      }
    } else {
      const on = Math.round(p.on * unit)
      const off = Math.round(p.off * unit)
      for (let y = 0; y < h; y += on + off) ctx.fillRect(x - half, top + y, half * 2, Math.min(on, h - y))
    }
  }
  ctx.globalAlpha = 1
}

/** How far the diamond at the gold line's foot reaches to either side (design units). */
const DIAMOND = 15

/**
 * The best boundary: a solid gold line with a diamond at its foot and its label under the cake.
 * `glow` is its short emphasis when it appears (0 to 1), or null.
 */
function drawBest(ctx: Ctx, t: CakeTransform, cake: Cake, board: StudioBoard, position: number, half: number, label: string, glow: number | null): void {
  const u = board.unit
  const x = boundaryX(t, position)
  const { top, h } = lineSpan(t, cake, u)
  const bottom = top + h
  const edge = Math.max(1, Math.round(1.5 * u))
  ctx.save()
  if (glow !== null) {
    ctx.shadowColor = STUDIO_INK.gold
    ctx.shadowBlur = (1 - glow) * 46 * u
  }
  ctx.fillStyle = STUDIO_INK.outline
  ctx.fillRect(x - half - edge, top - edge, (half + edge) * 2, bottom - top + edge)
  ctx.fillStyle = STUDIO_INK.gold
  ctx.fillRect(x - half, top, half * 2, bottom - top)
  ctx.restore()
  const d = DIAMOND * u
  drawMark(ctx, 'best', x, bottom + d * 0.6, d, STUDIO_INK.gold)
  const size = 46 * u
  const w = chalkWidth(ctx, label, size) + 24 * u
  const cx = Math.max(board.x + w / 2 + 8 * u, Math.min(board.aside.x - w / 2, x))
  chip(ctx, label, cx, bottom + d * 1.6 + 25 * u, size, { color: STUDIO_INK.gold })
}

/** Where labels around the cake may stand: the board left of the right column, with air on both sides. */
const labelSpan = (board: StudioBoard): { min: number; max: number } => ({ min: board.x + 10 * board.unit, max: board.aside.x - 26 * board.unit })

/** "×2" at the foot of every line that several players share, from the first beat on; beside the diamond once that is shown. */
function drawCounts(
  ctx: Ctx,
  t: CakeTransform,
  cake: Cake,
  board: StudioBoard,
  groups: readonly CutGroup[],
  best: number | null,
  alpha: (g: CutGroup) => number,
): void {
  const u = board.unit
  const size = 38 * u
  const { top, h } = lineSpan(t, cake, u)
  const y = top + h + 14 * u
  const { min, max } = labelSpan(board)
  const shared = groups.filter((g) => g.names.length > 1)
  // The gold diamond keeps its own place: the counts stand beside it.
  const mid = best === null ? null : boundaryX(t, best)
  const keep = (DIAMOND + 7) * u
  const sides =
    mid === null
      ? [{ list: shared, min, max }]
      : [
          { list: shared.filter((g) => g.position < (best as number)), min, max: mid - keep },
          { list: shared.filter((g) => g.position >= (best as number)), min: mid + keep, max },
        ]
  for (const side of sides) {
    const text = side.list.map((g) => `×${g.names.length}`)
    const at = spreadLabels(
      side.list.map((g) => boundaryX(t, g.position)),
      text.map((s) => chalkWidth(ctx, s, size)),
      8 * u,
      side.min,
      side.max,
    )
    side.list.forEach((g, i) => {
      ctx.globalAlpha = alpha(g)
      chalk(ctx, text[i] as string, at[i] as number, y, size, { align: 'center', baseline: 'middle' })
    })
  }
  ctx.globalAlpha = 1
}

/** Something over the cake that belongs to one line: marks, with or without a word. */
interface Tag {
  position: number
  marks: ReadonlyArray<{ mark: Mark; color: string }>
  text: string | null
  color: string
}

/**
 * The tags over the cake, each joined to its line by a short leader. They move apart when their lines are
 * close; the lines never move. A tag with a word has a dark ground; a mark alone stands free. When the
 * words do not fit, the marks stay and the words go.
 */
function drawTags(ctx: Ctx, t: CakeTransform, board: StudioBoard, tags: readonly Tag[]): void {
  if (!tags.length) return
  const u = board.unit
  const size = 44 * u
  const r = (tags.some((g) => g.text) ? 13 : 16) * u
  const { min, max } = labelSpan(board)
  const gap = 9 * u
  const pad = 10 * u
  const marksW = (g: Tag): number => g.marks.length * (r * 2 + 6 * u) - 6 * u
  const full = (g: Tag): number => marksW(g) + (g.text ? chalkWidth(ctx, g.text, size) + 9 * u : 0) + pad * 2
  const worded = tags.some((g) => g.text) && tags.reduce((n, g) => n + full(g) + gap, 0) <= max - min
  const widths = tags.map((g) => (worded ? full(g) : marksW(g) + 4 * u))
  const marks = tags.map((g) => boundaryX(t, g.position))
  const at = spreadLabels(marks, widths, gap, min, max)
  const top = t.oy - OVERSHOOT * u
  const y = top - 38 * u
  const h = 40 * u
  for (const under of [true, false]) {
    tags.forEach((g, i) => {
      ctx.strokeStyle = under ? STUDIO_INK.outline : g.color
      ctx.lineWidth = (under ? 8 : 4) * u
      ctx.beginPath()
      ctx.moveTo(at[i] as number, y + (worded ? h / 2 : 0))
      ctx.lineTo(marks[i] as number, top + 1)
      ctx.stroke()
    })
  }
  tags.forEach((g, i) => {
    const w = widths[i] as number
    let x = (at[i] as number) - w / 2
    if (worded) {
      ctx.save()
      ctx.fillStyle = STUDIO_INK.outline
      ctx.strokeStyle = g.color
      ctx.lineWidth = Math.max(1, 2.5 * u)
      ctx.beginPath()
      ctx.roundRect(x, y - h / 2, w, h, 6 * u)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
    x += (worded ? pad : 2 * u) + r
    for (const m of g.marks) {
      drawMark(ctx, m.mark, x, y, r, m.color)
      x += r * 2 + 6 * u
    }
    if (worded && g.text) chalk(ctx, g.text, x - r + 3 * u, y, size, { baseline: 'middle', color: g.color, outline: 0 })
  })
}

/* ---------- The right column: the names being called out, then the table ---------- */

/** The names of this beat alone, always from the top of the column, in the order of their lines on the cake. */
function drawCallouts(ctx: Ctx, board: StudioBoard, lines: readonly CutGroup[]): void {
  const u = board.unit
  const { x, y, w, h } = board.aside
  const { names, more } = calloutNames(lines)
  const count = names.length + (more ? 1 : 0)
  const step = Math.min(66 * u, h / Math.max(1, count))
  const size = Math.min(64 * u, step)
  const r = 15 * u
  const left = x + r * 2 + 16 * u
  names.forEach((n, i) => {
    const cy = y + 18 * u + step * (i + 0.5)
    drawMark(ctx, CALL_MARKS[n.line % CALL_MARKS.length] as Mark, x + r + 2 * u, cy, r, INK.calling)
    const s = fitSize(ctx, n.name, size, x + w - left, size * 0.7)
    chalk(ctx, fitLabel(ctx, n.name, s, x + w - left), left, cy, s, { baseline: 'middle', color: INK.calling })
  })
  if (more) chalk(ctx, `+${more} more`, left, y + 18 * u + step * (names.length + 0.5), size * 0.8, { baseline: 'middle', color: STUDIO_INK.chalkMuted })
}

/**
 * The overall table after this round, in the server's order: Overall, Player, Round, Total. A winner of the
 * round has the closest cut's mark in the Round column; the overall leader has a filled place.
 * Without a certain join there is no Round column at all.
 */
function drawTable(ctx: Ctx, board: StudioBoard, table: Table): void {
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
      const color = row.round.winner ? INK.closest : row.round.missing ? STUDIO_INK.chalkMuted : STUDIO_INK.chalk
      const w = chalk(ctx, row.round.points, xRound, cy, size, { align: 'right', baseline: 'middle', color })
      if (row.round.winner) drawMark(ctx, 'closest', xRound - w - markW(size) * 0.62, cy, size * 0.24, INK.closest)
    }
    chalk(ctx, row.total, x1, cy, size, { align: 'right', baseline: 'middle' })
  })
  if (table.more)
    chalk(ctx, `+${table.more} more`, xName, y + headH + step * (table.rows.length + 0.5), size * 0.9, { baseline: 'middle', color: STUDIO_INK.chalkMuted })
}

/* ---------- The stage floor: the round in words ---------- */

/**
 * The reserved place for the outcome of the round: who was closest, who was furthest, who made no cut. One
 * quiet dark plate lies under all of it, so the red line reads on the orange floor as well as the green one.
 */
function drawSummary(ctx: Ctx, board: StudioBoard, summary: Summary): void {
  const u = board.unit
  const c = board.caption
  const cx = c.x + c.w / 2
  let y = c.y + 4 * u
  const placed = summary.lines.map((line) => {
    const small = line.kind === 'missing'
    const mark: Mark | null = line.kind === 'closest' || line.kind === 'furthest' ? line.kind : null
    const most = (small ? 42 : summary.lines.length === 1 ? 66 : 56) * u
    const room = c.w - (mark ? 44 * u : 0)
    const size = fitSize(ctx, line.text, most, room, 34 * u)
    const w = chalkWidth(ctx, line.text, size)
    const cy = y + size * 0.5
    const color = mark ? INK[mark] : small ? STUDIO_INK.chalkMuted : STUDIO_INK.chalk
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

/* ---------- One frame ---------- */

/** How far the other cuts step back: while names are called out, and behind the verdict. */
const DIM = { naming: 0.55, verdict: 0.55 } as const

function drawReveal(ctx: Ctx, board: StudioBoard, r: StudioReveal, m: Moment, race: boolean, summary: Summary, table: Table): void {
  const cake = cakeOf(r.task)
  const t = cakeOn(board, cake)
  drawPaintedCake(ctx, cake, t)
  const groups = cutGroups(r.rows)
  const called = calledOut(groups, m)
  const best = showOf(r).optimum.position
  const won = (g: CutGroup): boolean => m.verdict && g.place === summary.closest
  const lost = (g: CutGroup): boolean => m.verdict && g.place === summary.furthest
  const style = (g: CutGroup): LineStyle | null => {
    // With the verdict a cut on the best boundary is that one line, marked; nothing is drawn over the gold.
    if (m.verdict && g.position === best) return null
    if (won(g)) return { pattern: 'closest', alpha: 1 }
    if (lost(g)) return { pattern: 'furthest', alpha: 1 }
    if (called.includes(g)) return { pattern: 'called', alpha: 1 }
    return { pattern: 'cut', alpha: m.verdict ? DIM.verdict : called.length ? DIM.naming : 1 }
  }
  if (m.best && groups.length) drawBest(ctx, t, cake, board, best, goldHalf(t.cell, groups, best), summary.reference, m.glow)
  const plain = (g: CutGroup): boolean => !won(g) && !lost(g) && !called.includes(g)
  drawCutLines(ctx, t, cake, groups, m.best ? best : null, board.unit, style)
  drawCounts(ctx, t, cake, board, groups, m.best ? best : null, (g) => (plain(g) && (m.verdict || called.length) ? 0.6 : 1))
  if (!m.verdict) {
    drawTags(
      ctx,
      t,
      board,
      called.map((g, i) => ({
        position: g.position,
        marks: [{ mark: CALL_MARKS[i % CALL_MARKS.length] as Mark, color: INK.calling }],
        text: null,
        color: INK.calling,
      })),
    )
    drawCallouts(ctx, board, called)
    return
  }
  drawTags(
    ctx,
    t,
    board,
    groups.flatMap((g): Tag[] => {
      if (!won(g) && !lost(g)) return []
      const kind = won(g) ? 'closest' : 'furthest'
      const shared = g.position === best ? [{ mark: 'best' as const, color: STUDIO_INK.gold }] : []
      return [
        { position: g.position, marks: [...shared, { mark: kind, color: INK[kind] }], text: !race ? null : won(g) ? 'Closest' : 'Furthest', color: INK[kind] },
      ]
    }),
  )
  drawTable(ctx, board, table)
  drawSummary(ctx, board, summary)
}

const hook: StudioHook = {
  play(ctx, board, task) {
    const cake = cakeOf(task)
    drawPaintedCake(ctx, cake, cakeOn(board, cake))
  },
  reveal(ctx, board, r, ageMs, reduced): StudioCues {
    const line = timelineOf(r)
    const m = momentAt(line, ageMs, reduced)
    const summary = summaryOf(r, words.none)
    const table = tableOf(r)
    drawReveal(ctx, board, r, m, line.race, summary, table)
    const spoken = m.suspense ? lineFor((r.task as HalfBakedTask).cakeSeed) : null
    return {
      presenter: m.suspense ? 'nervous' : 'smug',
      judge: judgeRaises(r, line, ageMs) ? 'raised' : 'unimpressed',
      gavel: m.gavel,
      indicator: line.race && m.verdict ? 'THE VERDICT' : null,
      // The verdict has the totals in it and stands until the organizer moves on: no second screen.
      standingsAtMs: null,
      settledAtMs: line.settledAt,
      focus: m.suspense,
      line: spoken ? { by: 'presenter', text: spoken } : null,
      said: m.verdict ? outcomeWords(summary, table) : saidAt(r, line, m),
    }
  },
}

export default hook
