/**
 * The desk in virtual pixels, for every pixel canvas of the game: the phone while the chalk rolls, the
 * organizer's pad, the phone's picture after the release and the pixel stage. Palette roles only, whole
 * pixels, no antialiasing.
 *
 * The desk fills a fixed share of the area whatever its length in mm, so every desk is drawn the same
 * size; a millimetre is (desk pixels / desk length) of a pixel. The books stand in front of the chalk's
 * path from where they begin to the edge. Right of the edge lies the floor, where fallen chalks land at
 * their overshoot on the same scale (as far as the area allows).
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { createRng, hashSeed } from '@duncederby/shared/profile/rng.ts'
import { fill, type Pen } from '../../client/src/common/stage-draw.ts'
import type { Rect } from '../../client/src/kit/contract.ts'
import type { Desk } from './desk.ts'

export interface DeskLayout {
  /** The chalk's start (its middle at 0 mm) and the edge, in virtual pixels. */
  left: number
  edge: number
  /** The desk's top surface (the row the chalk rests on) and the floor. */
  top: number
  floor: number
  /** The right end of the floor. */
  right: number
  /** The chalk's radius in pixels. */
  r: number
}

/** A layout for `area`: the desk takes the left three quarters, the floor runs on to the right. */
export function deskLayout(area: Rect, o: { r?: number; deskShare?: number } = {}): DeskLayout {
  // A wide picture (the phone, the Party stage) has room for a larger chalk.
  const r = o.r ?? (area.w >= 170 ? 3 : 2)
  const floor = area.y + area.h - 3
  const height = Math.max(20, Math.min(56, Math.round(area.h * 0.5)))
  const left = area.x + 5 + r
  const edge = area.x + Math.round(area.w * (o.deskShare ?? 0.72))
  return { left, edge, top: floor - height, floor, right: area.x + area.w - 2, r }
}

/** The pixel column of a position in mm on the desk (past the edge: on the same scale, kept inside the area). */
export function xOf(l: DeskLayout, d: Pick<Desk, 'lengthMm'>, mm: number): number {
  const x = l.left + Math.floor(((l.edge - l.left) * mm) / d.lengthMm)
  return Math.min(x, l.right - l.r - 1)
}

/** The books' spines: widths, heights and colors from the desk's seed (the same on every screen). */
export function bookSpines(d: Pick<Desk, 'seed'>, from: number, to: number, tallest: number): Array<{ x: number; w: number; h: number; color: ColorName }> {
  const rng = createRng(hashSeed(`books|${d.seed}`))
  const colors: ColorName[] = ['danger', 'secondary', 'success', 'accent', 'primary', 'paper-shade']
  const out: Array<{ x: number; w: number; h: number; color: ColorName }> = []
  let x = from
  let last: ColorName | null = null
  while (x < to) {
    const w = Math.min(to - x, rng.int(3, 6))
    let color = rng.pick(colors)
    if (color === last) color = colors[(colors.indexOf(color) + 1) % colors.length] as ColorName
    last = color
    out.push({ x, w, h: tallest - rng.int(0, 4), color })
    x += w
  }
  return out
}

/** The desk: top board, a drawer, legs, the floor, and the seam where the pace changes. */
export function drawDesk(pen: Pen, l: DeskLayout, d: Desk): void {
  // The floor across the whole area, the desk standing on it.
  fill(pen, l.left - l.r - 4, l.floor, l.right - (l.left - l.r - 4), 2, 'outline')
  const x0 = l.left - l.r - 3
  const w = l.edge - x0 + 1
  // The top board: a light edge over the wood.
  fill(pen, x0, l.top, w, 4, 'outline')
  fill(pen, x0 + 1, l.top + 1, w - 2, 2, 'cake')
  fill(pen, x0 + 1, l.top + 1, w - 2, 1, 'paper-shade')
  // A drawer under the left half, legs at both ends.
  const legW = 3
  const bodyH = Math.max(6, Math.round((l.floor - l.top) * 0.36))
  const drawerW = Math.round(w * 0.42)
  fill(pen, x0 + 2, l.top + 4, drawerW, bodyH, 'outline')
  fill(pen, x0 + 3, l.top + 4, drawerW - 2, bodyH - 1, 'cake-shade')
  fill(pen, x0 + Math.round(drawerW / 2) - 2, l.top + 4 + Math.round(bodyH / 2), 4, 1, 'paper-shade')
  for (const lx of [x0 + 2, x0 + w - 2 - legW]) {
    fill(pen, lx, l.top + 4, legW, l.floor - l.top - 4, 'outline')
    fill(pen, lx + 1, l.top + 4, legW - 2, l.floor - l.top - 4, 'cake-shade')
  }
  if (d.change) {
    // A seam in the top board where the pace changes: a dark notch the chalk crosses.
    const sx = xOf(l, d, d.change.atMm)
    fill(pen, sx, l.top, 1, 4, 'outline')
    fill(pen, sx - 1, l.top, 3, 1, 'outline')
  }
}

/** The books in front of the chalk's path, from where they begin to the edge. */
export function drawBooks(pen: Pen, l: DeskLayout, d: Desk): void {
  const from = xOf(l, d, d.booksMm) - 1
  const to = l.edge + 1
  // Taller than the chalk, so it is hidden entirely behind them.
  const tallest = Math.max(l.r * 2 + 8, Math.min(22, Math.round((l.floor - l.top) * 0.6)))
  for (const s of bookSpines(d, from, to, tallest)) {
    const top = l.top - s.h
    fill(pen, s.x, top, s.w, s.h, 'outline')
    fill(pen, s.x + 1, top + 1, Math.max(1, s.w - 2), s.h - 1, s.color)
    if (s.w >= 4) fill(pen, s.x + 1, top + 3, s.w - 2, 1, 'paper')
  }
}

/** A stick of chalk seen from its end: a white disc on the desk or the floor, a dot showing how far it turned. */
export function drawChalk(pen: Pen, cx: number, bottom: number, r: number, turn: number, color: ColorName = 'ink'): void {
  const d = r * 2 + 1
  const top = bottom - d
  const left = cx - r
  for (let y = 0; y < d; y++) {
    for (let x = 0; x < d; x++) {
      const dx = x - r
      const dy = y - r
      const dist = dx * dx + dy * dy
      if (dist > r * r + r) continue
      const rim = dist > (r - 1) * (r - 1) + (r - 1)
      fill(pen, left + x, top + y, 1, 1, rim ? 'outline' : color)
    }
  }
  // The turn: one dot on the rim, at one of eight places.
  const k = ((Math.floor(turn) % 8) + 8) % 8
  const ring = [
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
  ][k] as [number, number]
  if (r >= 2) fill(pen, cx + ring[0] * (r - 1), top + r + ring[1] * (r - 1), 1, 1, 'muted')
}

/** Eighths of a turn after rolling `mm` (a chalk about 10 mm across). */
export const turnOf = (mm: number): number => Math.floor(mm / 4)

/** A chalk at a stop: on the desk at its position, or on the floor at its overshoot. */
export function drawStop(pen: Pen, l: DeskLayout, d: Desk, positionMm: number, fell: boolean, color: ColorName = 'ink'): number {
  const x = xOf(l, d, positionMm)
  if (fell) {
    const fx = Math.max(l.edge + l.r + 2, x)
    drawChalk(pen, fx, l.floor, l.r, turnOf(positionMm), color)
    return fx
  }
  drawChalk(pen, x, l.top, l.r, turnOf(positionMm), color)
  return x
}
