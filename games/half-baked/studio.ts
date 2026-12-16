/**
 * Half Baked in the painted Party studio (the optional `studio` hook): the painted cake while a
 * round is played, and the released round told in beats (painted-timeline.ts): every cut on the
 * cake, the best boundary, the names from the back, the two best places together, the verdict with
 * the server's points.
 *
 * The cake keeps one place on the board from the opening of a round to the end of its reveal, so a
 * mark is always where the player saw that part of the cake. Everything comes from public data: the
 * task while the round is played, the released rows and the game's `show` afterwards. Every frame
 * is drawn from the reveal's age alone, so there is nothing to start, repeat or cancel.
 */
import type { StudioBoard, StudioCues, StudioHook, StudioReveal } from '../../client/src/kit/contract.ts'
import { chalk, chalkWidth, chip, fitLabel, fitSize, STUDIO_INK } from '../../client/src/kit/painted.ts'
import { type Cake, generateCake } from './cake.ts'
import { drawPaintedCake } from './painted-cake.ts'
import { boundaryX, type CakeTransform, cakeTransform } from './painted-geometry.ts'
import { bestLabel, type CutGroup, cutGroups, railRows, saidAt, showOf, spreadLabels, verdictWords } from './painted-reveal.ts'
import { judgeRaises, lineFor, type Moment, momentAt, type Timeline, timelineOf } from './painted-timeline.ts'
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

const CASING = 'rgba(40,20,14,0.9)'

/** The lines reach this far over and under the cake (design units). */
const OVERSHOOT = 14

/**
 * The players' cuts: thin cream dashes with a dark edge, exactly on their column boundaries. A cut
 * on the best boundary is drawn thin, so the gold shows on both sides of it. During the final
 * comparison the other cuts step back, but stay.
 */
function drawCutLines(
  ctx: Ctx,
  t: CakeTransform,
  cake: Cake,
  groups: readonly CutGroup[],
  best: number | null,
  unit: number,
  strong: (g: CutGroup) => boolean,
): void {
  const top = Math.round(t.oy - OVERSHOOT * unit)
  const h = Math.round(cake.height * t.cell + OVERSHOOT * 2 * unit)
  const on = Math.round(17 * unit)
  const off = Math.round(8 * unit)
  groups.forEach((g, i) => {
    // Thinner when the neighbour is one column away, so adjacent cuts stay two lines.
    const near = Math.min(g.position - (groups[i - 1]?.position ?? -9), (groups[i + 1]?.position ?? 999) - g.position)
    const thin = near <= 1 || g.position === best
    const half = Math.max(1, Math.round(t.cell / (thin ? 6 : 3)))
    const edge = g.position === best ? Math.max(1, Math.round(t.cell / 6)) : Math.max(1, Math.floor(t.cell / 2) - Math.round(t.cell / 6))
    const x = boundaryX(t, g.position)
    ctx.globalAlpha = strong(g) ? 1 : 0.5
    for (let y = 0; y < h; y += on + off) {
      const len = Math.min(on, h - y)
      ctx.fillStyle = CASING
      ctx.fillRect(x - half - edge, top + y - edge, (half + edge) * 2, len + edge * 2)
      ctx.fillStyle = STUDIO_INK.chalk
      ctx.fillRect(x - half, top + y, half * 2, len)
    }
  })
  ctx.globalAlpha = 1
}

/**
 * The best boundary: a solid gold line (wider when a player cut there too) with a diamond at its
 * foot and its label under the cake. `glow` is its short emphasis when it appears (0 to 1), or null.
 */
function drawBest(ctx: Ctx, t: CakeTransform, cake: Cake, board: StudioBoard, r: StudioReveal, groups: readonly CutGroup[], glow: number | null): void {
  const u = board.unit
  const best = showOf(r).optimum
  const x = boundaryX(t, best.position)
  const top = Math.round(t.oy - OVERSHOOT * u)
  const bottom = Math.round(t.oy + cake.height * t.cell + OVERSHOOT * u)
  const half = groups.some((g) => g.position === best.position) ? t.cell : Math.max(2, Math.round(t.cell * 0.55))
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
  const d = 15 * u
  ctx.beginPath()
  ctx.moveTo(x, bottom - d * 0.4)
  ctx.lineTo(x + d, bottom + d * 0.6)
  ctx.lineTo(x, bottom + d * 1.6)
  ctx.lineTo(x - d, bottom + d * 0.6)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  ctx.lineWidth = 3 * u
  ctx.strokeStyle = STUDIO_INK.outline
  ctx.stroke()
  const text = bestLabel(best)
  const size = 46 * u
  const w = chalkWidth(ctx, text, size) + 24 * u
  const cx = Math.max(board.x + w / 2 + 8 * u, Math.min(board.aside.x - w / 2, x))
  chip(ctx, text, cx, bottom + d * 1.6 + 25 * u, size, { color: STUDIO_INK.gold })
}

/**
 * Up to this many players the lines carry the names themselves, as long as the names fit over the
 * cake at a readable size; otherwise the lines carry keys to the rail.
 */
const CALLOUTS = { players: 4, size: 56, least: 46, pad: 9, gap: 8 } as const

/** Where labels over the cake may stand: the board left of the right column, with air on both sides. */
const labelSpan = (board: StudioBoard): { min: number; max: number } => ({ min: board.x + 10 * board.unit, max: board.aside.x - 26 * board.unit })

const named = (g: CutGroup, text: string): string => (g.names.length > 1 ? `${text} ×${g.names.length}` : text)

/** The size at which the lines can carry the names, or null when they need the rail. */
function calloutSize(ctx: Ctx, board: StudioBoard, groups: readonly CutGroup[], players: number): number | null {
  if (players > CALLOUTS.players || groups.length === 0) return null
  const u = board.unit
  const { min, max } = labelSpan(board)
  for (let size: number = CALLOUTS.size; size >= CALLOUTS.least; size--) {
    const total = groups.reduce((n, g) => n + chalkWidth(ctx, named(g, g.names.join(', ')), size * u) + (CALLOUTS.pad * 2 + CALLOUTS.gap) * u, 0)
    if (total <= max - min) return size * u
  }
  return null
}

/** How the labels over the cake are written: names on the lines, or keys to the rail. */
interface LabelStyle {
  /** The size of the names on the lines, or null: keys. */
  callouts: number | null
  /** Keys that have a row in the rail. */
  keyed: ReadonlySet<string>
  ink: (place: number) => string
}

/**
 * The labels over the cake, each joined to its line by a short leader. A line that several players
 * share shows their number from the start; the names, or the key to them, follow at their beat. The
 * labels' places are worked out once for the full text, so nothing shifts when it appears, and the
 * lines never move at all.
 */
function drawLabels(ctx: Ctx, t: CakeTransform, board: StudioBoard, all: readonly CutGroup[], m: Moment, style: LabelStyle): void {
  const u = board.unit
  const groups = all.filter((g) => style.callouts !== null || style.keyed.has(g.key))
  const full = (g: CutGroup): string => named(g, style.callouts === null ? g.key : g.names.join(', '))
  const { min, max } = labelSpan(board)
  const gap = 5 * u
  const pad = CALLOUTS.pad * u
  let size = style.callouts ?? 42 * u
  const widths = (): number[] => groups.map((g) => chalkWidth(ctx, full(g), size) + pad * 2)
  while (size > 24 * u && widths().reduce((n, w) => n + w + gap, 0) > max - min) size -= u
  const marks = groups.map((g) => boundaryX(t, g.position))
  const centres = spreadLabels(marks, widths(), gap, min, max)
  const top = t.oy - OVERSHOOT * u
  const y = top - (style.callouts === null ? 36 : 44) * u
  const shown = groups.flatMap((g, i) => {
    const text = m.named.has(g.place) ? full(g) : g.names.length > 1 ? `×${g.names.length}` : null
    return text ? [{ g, text, cx: centres[i] as number, x: marks[i] as number }] : []
  })
  for (const [ink, width] of [
    [STUDIO_INK.outline, 7 * u],
    [STUDIO_INK.chalk, 3 * u],
  ] as const) {
    ctx.strokeStyle = ink
    ctx.lineWidth = width
    ctx.beginPath()
    for (const s of shown) {
      ctx.moveTo(s.cx, y + size * 0.36)
      ctx.lineTo(s.x, top + 1)
    }
    ctx.stroke()
  }
  for (const s of shown) chip(ctx, s.text, s.cx, y, size, { padX: pad, color: m.named.has(s.g.place) ? style.ink(s.g.place) : STUDIO_INK.chalk })
}

/** The rail: key, name and the official points of everyone in the round, each row in its place from its own beat on. */
function drawRail(ctx: Ctx, board: StudioBoard, r: StudioReveal, m: Moment, style: LabelStyle): void {
  // With the names on the lines, the rail comes with the verdict.
  if (style.callouts !== null && !m.verdict) return
  const u = board.unit
  const { x, y, w, h } = board.aside
  const rows = railRows(r.rows, words.none)
  const step = Math.min(h / Math.max(8, rows.length), 62 * u)
  const size = Math.min(step * 1.08, 62 * u)
  const keyW = 52 * u
  rows.forEach((row, i) => {
    if (row.place === null ? !m.missing : !m.named.has(row.place)) return
    const cy = y + step * (i + 0.5)
    const color = row.place === null ? STUDIO_INK.chalkMuted : style.ink(row.place)
    if (row.kind === 'heading' || row.kind === 'more') {
      chalk(ctx, row.text, x, cy, size * 0.86, { baseline: 'middle', color })
      return
    }
    const points = row.points ?? ''
    // The name's room is the same before and after the points appear.
    const pw = chalkWidth(ctx, points, size)
    if (m.verdict) chalk(ctx, points, x + w, cy, size, { baseline: 'middle', align: 'right', color })
    const key = style.callouts !== null && row.place !== null ? String(row.place) : row.key
    if (key) chip(ctx, key, x + keyW / 2 - 4 * u, cy, size * 0.8, { padX: 8 * u, color })
    const room = w - keyW - pw - 22 * u
    const s = fitSize(ctx, row.text, size, room, size * 0.82)
    chalk(ctx, fitLabel(ctx, row.text, s, room), x + keyW + 6 * u, cy, s, { baseline: 'middle', color })
  })
}

/** On the stage floor: the exact figures with the final comparison, and the verdict over them when it falls. */
function drawVerdict(ctx: Ctx, board: StudioBoard, r: StudioReveal, m: Moment): void {
  if (!m.comparing) return
  const u = board.unit
  const c = board.caption
  const { verdict, why } = verdictWords(r)
  const cx = c.x + c.w / 2
  if (m.verdict) chalk(ctx, verdict, cx, c.y, fitSize(ctx, verdict, 78 * u, c.w, 44 * u), { align: 'center' })
  chalk(ctx, why, cx, c.y + 74 * u, fitSize(ctx, why, 52 * u, c.w, 34 * u), { align: 'center', color: STUDIO_INK.chalkMuted })
}

function drawReveal(ctx: Ctx, board: StudioBoard, r: StudioReveal, line: Timeline, m: Moment): void {
  const cake = cakeOf(r.task)
  const t = cakeOn(board, cake)
  drawPaintedCake(ctx, cake, t)
  const groups = cutGroups(r.rows)
  const finalist = (place: number): boolean => line.finalists.includes(place)
  // Between the final comparison and the verdict the two best places stand out.
  const back = line.race && m.comparing && !m.verdict
  const style: LabelStyle = {
    callouts: calloutSize(ctx, board, groups, r.rows.length),
    keyed: new Set(railRows(r.rows, words.none).flatMap((row) => (row.key ? [row.key] : []))),
    ink: (place) =>
      m.verdict && r.counted && place === line.finalists[0] ? STUDIO_INK.success : back && !finalist(place) ? STUDIO_INK.chalkMuted : STUDIO_INK.chalk,
  }
  if (groups.length) {
    if (m.best) drawBest(ctx, t, cake, board, r, groups, m.glow)
    drawCutLines(ctx, t, cake, groups, m.best ? showOf(r).optimum.position : null, board.unit, (g) => !back || finalist(g.place))
    drawLabels(ctx, t, board, groups, m, style)
  }
  drawRail(ctx, board, r, m, style)
  drawVerdict(ctx, board, r, m)
}

const hook: StudioHook = {
  play(ctx, board, task) {
    const cake = cakeOf(task)
    drawPaintedCake(ctx, cake, cakeOn(board, cake))
  },
  reveal(ctx, board, r, ageMs, reduced): StudioCues {
    const line = timelineOf(r)
    const m = momentAt(line, ageMs, reduced)
    const seed = (r.task as HalfBakedTask).cakeSeed
    if (!m.standings) drawReveal(ctx, board, r, line, m)
    const spoken = m.standings ? lineFor('judge', seed) : m.suspense ? lineFor('presenter', seed) : null
    return {
      presenter: m.suspense ? 'nervous' : 'smug',
      judge: !m.standings && judgeRaises(r, line, ageMs) ? 'raised' : 'unimpressed',
      gavel: m.gavel,
      indicator: line.race && m.verdict ? 'THE VERDICT' : null,
      standingsAtMs: line.standingsAt,
      focus: m.suspense,
      line: spoken ? { by: m.standings ? 'judge' : 'presenter', text: spoken } : null,
      said: m.verdict ? null : saidAt(r, line, m),
    }
  },
}

export default hook
