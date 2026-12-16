/**
 * The painted cake's geometry. Pure, so it is tested without a canvas.
 *
 * There is one transform from the cake's cells to device pixels, `CakeTransform`, and everything
 * uses it: the edible shape, the clipping of the decoration, the players' cuts and the best line.
 * A cell is a whole number of device pixels and the origin is a whole pixel, so a column boundary is
 * always an exact pixel edge: what is seen left of a line is what `splitAt` counts left of it.
 *
 * Decoration is placed from the mask and the cake's seed alone, with its own random sequence. It
 * never reads the best cut, and it never takes a number from the game's generator.
 */
import { createRng, hashSeed } from '@duncederby/shared/profile/rng.ts'
import type { Cake } from './cake.ts'
import { insetDistance, wholeMask } from './render.ts'

export interface CakeTransform {
  /** Device pixel of the bounding box's left and top edge; whole numbers. */
  ox: number
  oy: number
  /** Device pixels per cell; a whole number. */
  cell: number
}

/** The cake centred on a point, snapped to whole device pixels. */
export function cakeTransform(cake: Pick<Cake, 'width' | 'height'>, centerX: number, centerY: number, cell: number): CakeTransform {
  if (!Number.isInteger(cell) || cell < 1) throw new RangeError(`A cell must be a whole number of device pixels, got ${cell}`)
  return { ox: Math.round(centerX - (cake.width * cell) / 2), oy: Math.round(centerY - (cake.height * cell) / 2), cell }
}

/** The device x of a column boundary (0 is the cake's left edge, `width` its right edge). */
export function boundaryX(t: CakeTransform, boundary: number): number {
  return t.ox + boundary * t.cell
}

/** The inverse: the column boundary nearest to a device x, kept on the cake. */
export function boundaryAtX(t: CakeTransform, width: number, x: number): number {
  return Math.max(0, Math.min(width, Math.round((x - t.ox) / t.cell)))
}

export interface PixelRect {
  x: number
  y: number
  w: number
  h: number
}

/** The edible shape as rectangles: one per run of cake cells in a row. */
export function edibleRuns(cake: Pick<Cake, 'width' | 'height' | 'mask'>, t: CakeTransform): PixelRect[] {
  const out: PixelRect[] = []
  for (let y = 0; y < cake.height; y++) {
    let from = -1
    for (let x = 0; x <= cake.width; x++) {
      const on = x < cake.width && cake.mask[y * cake.width + x] === 1
      if (on && from < 0) from = x
      else if (!on && from >= 0) {
        out.push({ x: boundaryX(t, from), y: t.oy + y * t.cell, w: (x - from) * t.cell, h: t.cell })
        from = -1
      }
    }
  }
  return out
}

/** The edible shape's bounding box in device pixels: no plate, no shadow. */
export function edibleBox(cake: Pick<Cake, 'width' | 'height'>, t: CakeTransform): PixelRect {
  return { x: t.ox, y: t.oy, w: cake.width * t.cell, h: cake.height * t.cell }
}

/** The plate never reaches further than this from its centre (cells), so it stays on the board and clear of the names. */
export const PLATE_MAX: { a: number; b: number } = { a: 62, b: 56 }

/**
 * The plate's half axes in cells: of the ovals that hold every cell with a rim around them and fit
 * on the board, the smallest one.
 */
export function plateRadii(cake: Pick<Cake, 'width' | 'height' | 'mask'>, rim = 3.5): { a: number; b: number } {
  const a0 = cake.width / 2
  const b0 = cake.height / 2
  // The farthest corner of each row's cells from the centre: the only points that can touch the oval.
  const corners: Array<[number, number]> = []
  for (let y = 0; y < cake.height; y++) {
    let far = 0
    for (let x = 0; x < cake.width; x++) if (cake.mask[y * cake.width + x] === 1) far = Math.max(far, Math.abs(x - a0), Math.abs(x + 1 - a0))
    if (far) corners.push([far, Math.max(Math.abs(y - b0), Math.abs(y + 1 - b0))])
  }
  let best = { a: PLATE_MAX.a, b: PLATE_MAX.b, area: Number.POSITIVE_INFINITY }
  for (let a = a0 + 0.5; a <= PLATE_MAX.a - rim; a += 0.5) {
    let b = b0
    for (const [dx, dy] of corners) b = Math.max(b, dy / Math.sqrt(Math.max(1e-6, 1 - (dx / a) ** 2)))
    if (b + rim <= PLATE_MAX.b && a * b < best.area) best = { a: a + rim, b: b + rim, area: a * b }
  }
  return { a: best.a, b: best.b }
}

/** A round ornament, in cells: its centre, its radius and how it is turned. */
export interface Ornament {
  x: number
  y: number
  r: number
  turn: number
}

/** Whether a disc (in cells) lies entirely on cake cells. */
export function discOnCake(cake: Pick<Cake, 'width' | 'height' | 'mask'>, x: number, y: number, r: number): boolean {
  for (let cy = Math.floor(y - r); cy <= Math.floor(y + r); cy++) {
    for (let cx = Math.floor(x - r); cx <= Math.floor(x + r); cx++) {
      const nx = Math.max(cx, Math.min(x, cx + 1))
      const ny = Math.max(cy, Math.min(y, cy + 1))
      if ((nx - x) ** 2 + (ny - y) ** 2 >= r * r) continue
      if (cx < 0 || cy < 0 || cx >= cake.width || cy >= cake.height || cake.mask[cy * cake.width + cx] !== 1) return false
    }
  }
  return true
}

export const DECORATION = {
  /** Rosettes: radius, the ring they sit on (cells in from the edge) and the space between centres. */
  rosetteR: 2.3,
  rosetteRing: 5,
  rosetteGap: 5.6,
  /** Strawberries: radius, how many at most, the free icing around each and to the edge. */
  berryR: 4.8,
  berries: 4,
  berryGap: 11,
  berryInset: 13,
} as const

/** Where the rosettes and the strawberries go. Ornaments that do not fit are left out. */
export function placeOrnaments(cake: Cake): { rosettes: Ornament[]; berries: Ornament[] } {
  const rng = createRng(hashSeed(`painted|${cake.seed}`))
  const dist = insetDistance(wholeMask(cake))
  const ring: Array<{ x: number; y: number }> = []
  const inner: Array<{ x: number; y: number }> = []
  let sx = 0
  let sy = 0
  let n = 0
  for (let y = 0; y < cake.height; y++) {
    for (let x = 0; x < cake.width; x++) {
      const d = dist[y * cake.width + x] as number
      if (!d) continue
      sx += x + 0.5
      sy += y + 0.5
      n++
      if (d === DECORATION.rosetteRing) ring.push({ x: x + 0.5, y: y + 0.5 })
      if (d >= DECORATION.berryInset) inner.push({ x: x + 0.5, y: y + 0.5 })
    }
  }
  const mid = { x: sx / n, y: sy / n }
  const apart = (list: readonly Ornament[], p: { x: number; y: number }, gap: number): boolean =>
    list.every((o) => (o.x - p.x) ** 2 + (o.y - p.y) ** 2 >= gap * gap)

  const rosettes: Ornament[] = []
  ring.sort((p, q) => Math.atan2(p.y - mid.y, p.x - mid.x) - Math.atan2(q.y - mid.y, q.x - mid.x))
  const start = ring.length ? rng.int(0, ring.length - 1) : 0
  for (let i = 0; i < ring.length; i++) {
    const p = ring[(start + i) % ring.length] as { x: number; y: number }
    if (apart(rosettes, p, DECORATION.rosetteGap) && discOnCake(cake, p.x, p.y, DECORATION.rosetteR + 1))
      rosettes.push({ ...p, r: DECORATION.rosetteR, turn: rng.next() * Math.PI * 2 })
  }

  const berries: Ornament[] = []
  for (let tries = 0; tries < 60 && berries.length < DECORATION.berries && inner.length; tries++) {
    const p = inner[rng.int(0, inner.length - 1)] as { x: number; y: number }
    const turn = (rng.next() - 0.5) * 1.6
    if (apart(berries, p, DECORATION.berryGap) && discOnCake(cake, p.x, p.y, DECORATION.berryR + 1)) berries.push({ ...p, r: DECORATION.berryR, turn })
  }
  return { rosettes, berries }
}
