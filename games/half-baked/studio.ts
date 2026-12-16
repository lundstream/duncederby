/**
 * Half Baked in the painted Party studio (the optional `studio` hook): the painted cake while a
 * round is played, and the released round: every cut on the cake, the best boundary, and the names
 * with the server's places and points in a keyed rail beside it.
 *
 * The cake keeps one place on the board from the opening of a round to the end of its reveal, so a
 * mark is always where the player saw that part of the cake. Everything comes from public data: the
 * task while the round is played, the released rows and the game's `show` afterwards.
 */
import type { StudioBoard, StudioCues, StudioHook, StudioReveal } from '../../client/src/kit/contract.ts'
import { chalk, chalkWidth, chip, fitLabel, fitSize, STUDIO_INK } from '../../client/src/kit/painted.ts'
import { type Cake, generateCake } from './cake.ts'
import { drawPaintedCake } from './painted-cake.ts'
import { boundaryX, type CakeTransform, cakeTransform } from './painted-geometry.ts'
import { bestLabel, type CutGroup, cutGroups, railRows, showOf, spreadLabels, verdictWords } from './painted-reveal.ts'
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

/**
 * The players' cuts: thin cream dashes with a dark edge, exactly on their column boundaries. A cut
 * on the best boundary is drawn thin, so the gold shows on both sides of it.
 */
function drawCutLines(ctx: Ctx, t: CakeTransform, cake: Cake, groups: readonly CutGroup[], best: number | null, unit: number): void {
  const top = Math.round(t.oy - 14 * unit)
  const h = Math.round(cake.height * t.cell + 28 * unit)
  const on = Math.round(17 * unit)
  const off = Math.round(8 * unit)
  groups.forEach((g, i) => {
    // Thinner when the neighbour is one column away, so adjacent cuts stay two lines.
    const near = Math.min(g.position - (groups[i - 1]?.position ?? -9), (groups[i + 1]?.position ?? 999) - g.position)
    const thin = near <= 1 || g.position === best
    const half = Math.max(1, Math.round(t.cell / (thin ? 6 : 3)))
    const edge = g.position === best ? Math.max(1, Math.round(t.cell / 6)) : Math.max(1, Math.floor(t.cell / 2) - Math.round(t.cell / 6))
    const x = boundaryX(t, g.position)
    for (let y = 0; y < h; y += on + off) {
      const len = Math.min(on, h - y)
      ctx.fillStyle = CASING
      ctx.fillRect(x - half - edge, top + y - edge, (half + edge) * 2, len + edge * 2)
      ctx.fillStyle = STUDIO_INK.chalk
      ctx.fillRect(x - half, top + y, half * 2, len)
    }
  })
}

/** The best boundary: a solid gold line (wider when a player cut there too) with a diamond at its foot and its label under the cake. */
function drawBest(ctx: Ctx, t: CakeTransform, cake: Cake, board: StudioBoard, r: StudioReveal, groups: readonly CutGroup[]): void {
  const u = board.unit
  const best = showOf(r).optimum
  const x = boundaryX(t, best.position)
  const top = Math.round(t.oy - 14 * u)
  const bottom = Math.round(t.oy + cake.height * t.cell + 14 * u)
  const half = groups.some((g) => g.position === best.position) ? t.cell : Math.max(2, Math.round(t.cell * 0.55))
  const edge = Math.max(1, Math.round(1.5 * u))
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
  ctx.lineWidth = 3 * u
  ctx.strokeStyle = STUDIO_INK.outline
  ctx.stroke()
  const text = bestLabel(best)
  const size = 46 * u
  const w = chalkWidth(ctx, text, size) + 24 * u
  const cx = Math.max(board.x + w / 2 + 8 * u, Math.min(board.aside.x - w / 2, x))
  chip(ctx, text, cx, bottom + d * 1.6 + 25 * u, size, { color: STUDIO_INK.gold })
}

/** Each line's key above the cake, joined to its line by a short leader; the lines stay where they are. */
function drawKeys(ctx: Ctx, t: CakeTransform, board: StudioBoard, groups: readonly CutGroup[]): void {
  const u = board.unit
  const size = 42 * u
  const label = (g: CutGroup): string => (g.names.length > 1 ? `${g.key} ×${g.names.length}` : g.key)
  const widths = groups.map((g) => chalkWidth(ctx, label(g), size) + 18 * u)
  const centres = spreadLabels(
    groups.map((g) => boundaryX(t, g.position)),
    widths,
    5 * u,
    board.x + 8 * u,
    board.aside.x - 4 * u,
  )
  const top = t.oy - 14 * u
  const y = top - 36 * u
  for (const [color, width] of [
    [STUDIO_INK.outline, 7 * u],
    [STUDIO_INK.chalk, 3 * u],
  ] as const) {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    groups.forEach((g, i) => {
      ctx.moveTo(centres[i] as number, y + 14 * u)
      ctx.lineTo(boundaryX(t, g.position), top + 1)
    })
    ctx.stroke()
  }
  groups.forEach((g, i) => chip(ctx, label(g), centres[i] as number, y, size, { padX: 9 * u, color: g.place === 1 ? STUDIO_INK.success : STUDIO_INK.chalk }))
}

/** The rail: key, name and the official points of everyone in the round. */
function drawRail(ctx: Ctx, board: StudioBoard, r: StudioReveal): void {
  const u = board.unit
  const { x, y, w, h } = board.aside
  const rows = railRows(r.rows, words.none)
  const step = Math.min(h / Math.max(8, rows.length), 62 * u)
  const size = Math.min(step * 1.08, 62 * u)
  rows.forEach((row, i) => {
    const cy = y + step * (i + 0.5)
    const color = row.kind === 'cut' ? (row.place === 1 ? STUDIO_INK.success : STUDIO_INK.chalk) : STUDIO_INK.chalkMuted
    if (row.kind === 'heading' || row.kind === 'more') {
      chalk(ctx, row.text, x, cy, size * 0.86, { baseline: 'middle', color })
      return
    }
    const points = row.points ?? ''
    const pw = points ? chalk(ctx, points, x + w, cy, size, { baseline: 'middle', align: 'right', color }) : 0
    const keyW = 52 * u
    if (row.key) chip(ctx, row.key, x + keyW / 2 - 4 * u, cy, size * 0.8, { padX: 8 * u, color })
    const room = w - keyW - pw - 22 * u
    const s = fitSize(ctx, row.text, size, room, size * 0.82)
    chalk(ctx, fitLabel(ctx, row.text, s, room), x + keyW + 6 * u, cy, s, { baseline: 'middle', color })
  })
}

/** The verdict and the exact figures behind it, on the stage floor. */
function drawVerdict(ctx: Ctx, board: StudioBoard, r: StudioReveal): void {
  const u = board.unit
  const c = board.caption
  const { verdict, why } = verdictWords(r)
  const cx = c.x + c.w / 2
  chalk(ctx, verdict, cx, c.y, fitSize(ctx, verdict, 78 * u, c.w, 44 * u), { align: 'center' })
  chalk(ctx, why, cx, c.y + 74 * u, fitSize(ctx, why, 52 * u, c.w, 34 * u), { align: 'center', color: STUDIO_INK.chalkMuted })
}

/** When the round's result gives way to the standings. */
const STANDINGS_AT_MS = 7000

const hook: StudioHook = {
  play(ctx, board, task) {
    const cake = cakeOf(task)
    drawPaintedCake(ctx, cake, cakeOn(board, cake))
  },
  reveal(ctx, board, r, ageMs): StudioCues {
    const cues: StudioCues = { presenter: 'smug', judge: 'unimpressed', gavel: 0, indicator: null, standingsAtMs: STANDINGS_AT_MS, line: null, said: null }
    if (ageMs >= STANDINGS_AT_MS) return cues
    const cake = cakeOf(r.task)
    const t = cakeOn(board, cake)
    drawPaintedCake(ctx, cake, t)
    const groups = cutGroups(r.rows)
    if (groups.length) {
      drawBest(ctx, t, cake, board, r, groups)
      drawCutLines(ctx, t, cake, groups, showOf(r).optimum.position, board.unit)
      drawKeys(ctx, t, board, groups)
    }
    drawRail(ctx, board, r)
    drawVerdict(ctx, board, r)
    return cues
  },
}

export default hook
