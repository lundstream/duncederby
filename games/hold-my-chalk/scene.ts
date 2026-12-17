/**
 * The desk in virtual pixels, for every pixel canvas of the game: the phone while the chalk rolls, the
 * organizer's pad, the phone's picture after the release and the pixel stage. Palette roles only, whole
 * pixels, no antialiasing.
 *
 * A teacher's desk seen slightly from above: a wide top, a thin front edge, a drawer and two legs, the books
 * standing on the top along its front. The chalk is a short stick lying across the top, so it rolls along the
 * desk; a stripe on it shows how far it has turned. Its position is the middle of the stick. Right of the edge
 * lies the floor, where a chalk that fell lies broken in two, as far out as it went over (as far as the area
 * allows).
 *
 * The desk fills a fixed share of the area whatever its length in mm, so every desk is drawn the same size;
 * a millimetre is (desk pixels / desk length) of a pixel.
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
  /** The top's back and front edges: the chalk rolls between them. */
  back: number
  front: number
  /** The floor, and its right end. */
  floor: number
  right: number
  /** Half the stick's width: the stick is 2r + 1 pixels wide. */
  r: number
  /** The stick's length on screen, across the top. */
  len: number
}

/** A layout for `area`: the desk takes the left three quarters, the floor runs on to the right. */
export function deskLayout(area: Rect, o: { deskShare?: number } = {}): DeskLayout {
  const r = 1
  const floor = area.y + area.h - 3
  const depth = Math.max(8, Math.min(18, Math.round(area.h * 0.16)))
  const legs = Math.max(12, Math.min(40, Math.round(area.h * 0.32)))
  const front = floor - legs - 2
  const left = area.x + 6 + r
  const edge = area.x + Math.round(area.w * (o.deskShare ?? 0.72))
  return { left, edge, back: front - depth, front, floor, right: area.x + area.w - 2, r, len: depth - 4 }
}

/** The pixel column of a position in mm on the desk (past the edge: on the same scale, kept inside the area). */
export function xOf(l: DeskLayout, d: Pick<Desk, 'lengthMm'>, mm: number): number {
  const x = l.left + Math.floor(((l.edge - l.left) * mm) / d.lengthMm)
  return Math.min(x, l.right - 6)
}

/** The row in the middle of the top, where the chalk lies. */
export const laneOf = (l: DeskLayout): number => Math.round((l.back + l.front) / 2)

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

/** The desk seen slightly from above: the top, its thin front edge, a drawer, the legs, the floor and the seam. */
export function drawDesk(pen: Pen, l: DeskLayout, d: Desk): void {
  const x0 = l.left - l.r - 5
  const w = l.edge - x0 + 1
  // The floor across the whole area, the desk standing on it.
  fill(pen, x0 - 1, l.floor, l.right - x0 + 1, 2, 'outline')
  // The top: wood, a little lighter at the back where the window's light falls.
  fill(pen, x0, l.back - 1, w, l.front - l.back + 1, 'outline')
  fill(pen, x0 + 1, l.back, w - 2, l.front - l.back, 'cake')
  fill(pen, x0 + 1, l.back, w - 2, 1, 'paper-shade')
  for (let y = l.back + 3; y < l.front - 1; y += 4) fill(pen, x0 + 3, y, w - 6, 1, 'cake-shade')
  // The thin front edge.
  fill(pen, x0, l.front, w, 2, 'cake-shade')
  fill(pen, x0, l.front + 2, w, 1, 'outline')
  // A drawer under the left part, legs at both ends.
  const bodyH = Math.max(5, Math.round((l.floor - l.front) * 0.3))
  const drawerW = Math.round(w * 0.4)
  fill(pen, x0 + 3, l.front + 3, drawerW, bodyH, 'outline')
  fill(pen, x0 + 4, l.front + 3, drawerW - 2, bodyH - 1, 'cake-shade')
  fill(pen, x0 + 3 + Math.round(drawerW / 2) - 2, l.front + 3 + Math.round(bodyH / 2), 4, 1, 'paper-shade')
  for (const lx of [x0 + 2, x0 + w - 5]) {
    fill(pen, lx, l.front + 3, 3, l.floor - l.front - 3, 'outline')
    fill(pen, lx + 1, l.front + 3, 1, l.floor - l.front - 3, 'cake-shade')
  }
  if (d.change) {
    // A seam across the top where the pace changes: a dark groove the chalk crosses.
    const sx = xOf(l, d, d.change.atMm)
    fill(pen, sx, l.back, 1, l.front - l.back, 'outline')
  }
}

/** The books standing on the top along its front, from where they begin to the edge: tall enough to hide the chalk. */
export function drawBooks(pen: Pen, l: DeskLayout, d: Desk): void {
  const from = xOf(l, d, d.booksMm) - 1
  const to = l.edge + 2
  const tallest = l.front - l.back + 10
  for (const s of bookSpines(d, from, to, tallest)) {
    const top = l.front + 1 - s.h
    fill(pen, s.x, top, s.w, s.h, 'outline')
    fill(pen, s.x + 1, top + 1, Math.max(1, s.w - 2), s.h - 1, s.color)
    if (s.w >= 4) fill(pen, s.x + 1, top + 3, s.w - 2, 1, 'paper')
  }
}

/** A quarter turn of the stripe per this many mm rolled (a chalk about 10 mm across turns once in about 31 mm). */
const MM_PER_STEP = 8

/**
 * A stick of chalk lying across the top, its middle at column `cx`, centred on row `cy`: white, shaded on the
 * side away from the light, its near end paler, and a stripe that moves across it as it turns.
 */
export function drawChalk(pen: Pen, cx: number, cy: number, l: Pick<DeskLayout, 'r' | 'len'>, mm: number, color: ColorName = 'ink'): void {
  const w = l.r * 2 + 1
  const left = cx - l.r
  const top = cy - Math.floor(l.len / 2)
  fill(pen, left - 1, top - 1, w + 2, l.len + 2, 'outline')
  fill(pen, left, top, w, l.len, color)
  fill(pen, left + w - 1, top, 1, l.len, 'muted')
  // The near end, facing down the desk, is the pale cut end.
  fill(pen, left, top + l.len - 1, w, 1, 'paper')
  // The stripe: across the visible half of the turn, then round the back.
  const step = ((Math.floor(mm / MM_PER_STEP) % 4) + 4) % 4
  if (step < w) fill(pen, left + step, top, 1, l.len - 1, 'paper-shade')
}

/** A chalk that fell, lying broken in two on the floor around column `cx`. */
export function drawBroken(pen: Pen, cx: number, floor: number, l: Pick<DeskLayout, 'len'>, color: ColorName = 'ink'): void {
  const half = Math.max(2, Math.floor(l.len / 2) - 1)
  // Two pieces lying along the floor, one a pixel higher, a crumb beside them.
  fill(pen, cx - half - 2, floor - 3, half + 1, 3, 'outline')
  fill(pen, cx - half - 1, floor - 2, half - 1, 1, color)
  fill(pen, cx + 1, floor - 4, half + 1, 3, 'outline')
  fill(pen, cx + 2, floor - 3, half - 1, 1, color)
  fill(pen, cx + half + 3, floor - 1, 1, 1, color)
}

/** A chalk at a stop: on the top at its position, or broken on the floor at its overshoot. Returns its column. */
export function drawStop(pen: Pen, l: DeskLayout, d: Desk, positionMm: number, fell: boolean, color: ColorName = 'ink'): number {
  const x = xOf(l, d, positionMm)
  if (fell) {
    const fx = Math.max(l.edge + l.len, x)
    drawBroken(pen, fx, l.floor, l, color)
    return fx
  }
  drawChalk(pen, x, laneOf(l), l, positionMm, color)
  return x
}

/** The row an arrow over a stop points down to. */
export function stopTop(l: DeskLayout, fell: boolean): number {
  return fell ? l.floor - 6 : laneOf(l) - Math.floor(l.len / 2) - 2
}
