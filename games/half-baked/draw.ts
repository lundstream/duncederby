/**
 * Half Baked's pictures for the foundation's screens: the cake while a round is played and at the
 * reveal, on the phone and on the stage. Cut lines mark column boundaries, which have no width in
 * virtual pixels, so they are drawn at device resolution (the overlays), like the knife's line.
 *
 * Two named cuts (the Host and the Challenger, the Host and the last viewer in) closer than four
 * stage pixels to each other are still told apart: they are drawn side by side in their own colors
 * with a one-pixel gap, and each is labelled at an opposite end (one above the cake, one below).
 */
import type { Palette } from '@duncederby/shared/profile/palettes.ts'
import { resolveColor } from '@duncederby/shared/profile/palettes.ts'
import { type Pen, arrow, boundaryMark, label, text } from '../../client/src/common/stage-draw.ts'
import type { Mark, Rect, RoundPicture } from '../../client/src/kit/contract.ts'
import type { ScaleChoice } from '../../client/src/profile/pixel-stage.ts'
import { drawGrid } from '../../client/src/profile/sprites/bank.ts'
import { preparedCake } from './cakes.ts'
import { type PreparedCake, type StageLayout, drawCutLine, drawKnife, drawPlate, knifeRestY } from './scene.ts'
import type { CutView, HalfBakedShow, HalfBakedTask } from './view.ts'

/** Closer than this many stage pixels, two named cuts are drawn side by side. */
export const CLOSE_PX = 4

const seedOf = (pic: RoundPicture): number => (pic.task as HalfBakedTask).cakeSeed
const pos = (entry: unknown): number | null => (entry as CutView | null)?.position ?? null

/** A layout that centres the cake in `area` (the plate, while playing, sits around it). */
export function layoutIn(area: Rect): StageLayout {
  const cx = area.x + Math.floor(area.w / 2)
  const cy = area.y + Math.floor(area.h / 2)
  return { width: area.x + area.w, height: area.y + area.h, cakeCenter: { x: cx, y: cy }, pivot: { x: cx, y: cy + 200 } }
}

function cakeIn(pic: RoundPicture, area: Rect): PreparedCake {
  return preparedCake(seedOf(pic), layoutIn(area))
}

/** Named marks that are closer than CLOSE_PX to the next one, as pairs (left, right). */
export function closePairs(marks: readonly Mark[]): Array<[Mark, Mark]> {
  const placed = marks.filter((m) => pos(m.entry) !== null).sort((a, b) => (pos(a.entry) as number) - (pos(b.entry) as number))
  const pairs: Array<[Mark, Mark]> = []
  for (let i = 0; i + 1 < placed.length; i++) {
    const a = placed[i] as Mark
    const b = placed[i + 1] as Mark
    if ((pos(b.entry) as number) - (pos(a.entry) as number) < CLOSE_PX) {
      pairs.push([a, b])
      i++
    }
  }
  return pairs
}

/** The columns (virtual pixels) of a close pair drawn side by side: left bar, one-pixel gap, right bar. */
export function sideBySide(a: Mark, b: Mark): { left: number; gap: number; right: number } {
  const mid = Math.round(((pos(a.entry) as number) + (pos(b.entry) as number)) / 2)
  return { left: mid - 1, gap: mid, right: mid + 1 }
}

/* ---------- The phone ---------- */

export function phonePicture(pen: Pen, area: Rect, pic: RoundPicture): number {
  const p = cakeIn(pic, area)
  if (pic.show === null) {
    // Watching (or locked in): the cake on its plate, the knife where the participant cut.
    drawPlate(pen.ctx, p, pen.palette, true)
    drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
    const mine = pos(pic.locked)
    if (mine !== null) drawKnife(pen.ctx, p.origin.x + mine, knifeRestY(p), pen.palette)
    return p.plateAt.y + p.plate.height + 4
  }
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  for (const l of pic.others ?? []) {
    const x = pos(l.entry)
    if (x !== null) arrow(pen, p.origin.x + x, p.origin.y - 4, l.advanced ? 'success' : 'secondary')
  }
  for (const m of withFeedback(pic)) {
    const x = pos(m.entry)
    if (x !== null) arrow(pen, p.origin.x + x, p.origin.y - 4 - (m.raise ?? 0), m.color)
  }
  return p.origin.y + p.cake.height + 8
}

/** The picture's marks, plus the best possible cut when the game's feedback is asked for (solo). */
function withFeedback(pic: RoundPicture): Mark[] {
  const best = pic.feedback ? (pic.show as HalfBakedShow | null)?.optimum : null
  return best ? [{ entry: best, color: 'success', label: 'Best', raise: 6 }, ...pic.marks] : pic.marks
}

export function phoneOverlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, area: Rect, pic: RoundPicture, palette: Palette): void {
  const k = choice.deviceScale
  const p = cakeIn(pic, area)
  if (pic.show === null) {
    const mine = pos(pic.locked)
    if (mine !== null) drawCutLine(ctx, p, mine, k, palette)
    return
  }
  const top = p.origin.y - 3
  const bottom = p.origin.y + p.cake.height + 3
  for (const l of pic.others ?? []) {
    const x = pos(l.entry)
    if (x !== null) boundaryMark(ctx, palette, p.origin.x + x, top, bottom, k, l.advanced ? 'success' : 'secondary')
  }
  for (const m of withFeedback(pic)) {
    const x = pos(m.entry)
    if (x !== null) boundaryMark(ctx, palette, p.origin.x + x, top - (m.raise ?? 0), bottom, k, m.color, 2)
  }
}

/* ---------- The stage ---------- */

export function stagePicture(pen: Pen, area: Rect, pic: RoundPicture): number {
  const p = cakeIn(pic, area)
  if (pic.show === null) {
    // While the round is played: the cake on its plate. No knife and no line: where the Host aims is never on stream.
    drawPlate(pen.ctx, p, pen.palette, true)
    drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
    return p.plateAt.y + p.plate.height + 2
  }
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  const pairs = closePairs(pic.marks)
  const paired = new Set(pairs.flat())
  for (const l of pic.others ?? []) {
    const x = pos(l.entry)
    if (x !== null) arrow(pen, p.origin.x + x, p.origin.y - 4, l.advanced ? 'success' : 'secondary')
  }
  for (const m of pic.marks) {
    const x = pos(m.entry)
    if (x !== null && !paired.has(m)) arrow(pen, p.origin.x + x, p.origin.y - 4 - (m.raise ?? 0), m.color)
  }
  const below = p.origin.y + p.cake.height + 6
  // A close pair: each mark labelled at an opposite end, the left one above the cake, the right one below.
  for (const [a, b] of pairs) {
    const cols = sideBySide(a, b)
    text(pen, a.label ?? '', p.origin.x + cols.left - 2, p.origin.y - 16, { align: 'right', color: a.color })
    text(pen, b.label ?? '', p.origin.x + cols.right + 3, p.origin.y + p.cake.height + 1, { align: 'left', color: b.color })
  }
  if (pic.winnerLabel) {
    const w = (pic.others ?? []).find((l) => l.advanced)
    const x = pos(w?.entry ?? null)
    if (x !== null) label(pen, pic.winnerLabel, p.origin.x + x, below, { fill: 'success', ink: 'on-success' })
  }
  return below
}

export function stageOverlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, area: Rect, pic: RoundPicture, palette: Palette): void {
  if (pic.show === null) return
  const k = choice.deviceScale
  const p = cakeIn(pic, area)
  const top = p.origin.y - 3
  const bottom = Math.min(p.origin.y + p.cake.height + 3, pic.stopAt ?? Number.POSITIVE_INFINITY)
  if (pic.others) {
    for (const l of pic.others) {
      const x = pos(l.entry)
      if (x !== null && !l.advanced) boundaryMark(ctx, palette, p.origin.x + x, top, bottom, k, 'secondary')
    }
    for (const l of pic.others) {
      const x = pos(l.entry)
      if (x !== null && l.advanced) boundaryMark(ctx, palette, p.origin.x + x, top, bottom, k, 'success', 2)
    }
  } else if (pic.crowd) {
    spreadBars(ctx, palette, p, (pic.show as HalfBakedShow).spread, k)
  }
  const pairs = closePairs(pic.marks)
  const paired = new Set(pairs.flat())
  for (const m of pic.marks) {
    const x = pos(m.entry)
    if (x !== null && !paired.has(m)) boundaryMark(ctx, palette, p.origin.x + x, top - (m.raise ?? 0), bottom, k, m.color, 2)
  }
  for (const [a, b] of pairs) {
    const cols = sideBySide(a, b)
    const y0 = (top - 2) * k
    const h = (bottom - top + 2) * k
    ctx.fillStyle = resolveColor(palette, a.color)
    ctx.fillRect((p.origin.x + cols.left) * k, y0, k, h)
    ctx.fillStyle = resolveColor(palette, 'outline')
    ctx.fillRect((p.origin.x + cols.gap) * k, y0, k, h)
    ctx.fillStyle = resolveColor(palette, b.color)
    ctx.fillRect((p.origin.x + cols.right) * k, y0, k, h)
  }
}

/** How the room's cuts are spread: one bar per column boundary above the cake, centered on it. */
function spreadBars(ctx: CanvasRenderingContext2D, palette: Palette, p: PreparedCake, spread: readonly number[], k: number): void {
  const max = Math.max(1, ...spread)
  const baseY = p.origin.y - 6
  // As tall as 22 px, but never into the headline (2x text, 36 px).
  const tallest = Math.max(6, Math.min(22, baseY - 38))
  ctx.fillStyle = resolveColor(palette, 'secondary')
  spread.forEach((count, position) => {
    if (!count) return
    const h = Math.max(1, Math.round((count / max) * tallest))
    const x = Math.round((p.origin.x + position - 0.5) * k)
    ctx.fillRect(x, (baseY - h) * k, k, h * k)
  })
  ctx.fillStyle = resolveColor(palette, 'outline')
  ctx.fillRect((p.origin.x - 1) * k, baseY * k, (p.cake.width + 2) * k, k)
}
