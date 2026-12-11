/**
 * The cake renderer. Pure functions from a cake to pixel grids, so they work in the browser, at
 * build time and in tests.
 *
 * One look for every cake (docs/graphic-profile.md, "Drawing the cake"):
 * - Before the cut the cake is seen straight from above, top surface only. Every cake pixel is
 *   drawn and no other pixel is: the edge is crust (`cake-shade`, at least 3:1 against the plate),
 *   the top is icing, a stretch of piped blobs follows the outline just inside it, and one berry
 *   cluster sits inside that stretch, away from the edge. Most of the top stays clear.
 * - After the cut each piece is a copy of its part of the whole cake, so the decorations stay where
 *   they were, with its cut face drawn inside its own pixels: crust, sponge, jam, sponge, a cap of
 *   icing and the line where the face meets the top. A piece's silhouette is its scored set.
 * - The shadow lies on the plate, offset down and right, as a checkerboard of `outline`. It never
 *   comes closer than one pixel to the cake, so it cannot be read as cake.
 * Every placement uses integer arithmetic and the seeded RNG: the same seed gives the same cake.
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { createRng } from '@duncederby/shared/profile/rng.ts'
import { colorIndex, emptyGrid, gridFromRows, TRANSPARENT, type PixelGrid } from '@duncederby/shared/profile/sprites/grid.ts'
import type { Cake } from './cake.ts'

export interface Mask {
  width: number
  height: number
  data: Uint8Array
  /** Column of this mask's left edge inside the whole cake (0 for the whole cake). */
  offsetX: number
}

/** Every color a cake pixel can have. The plate and the shadow use none of them. */
export const CAKE_COLORS: readonly ColorName[] = ['cake-shade', 'icing', 'piping', 'cake', 'danger', 'success']

export function wholeMask(cake: Cake): Mask {
  return { width: cake.width, height: cake.height, data: cake.mask, offsetX: 0 }
}

/** The two pieces of a cut at column boundary `cut`. Either may be empty (width 0). */
export function pieceMasks(cake: Cake, cut: number): { left: Mask; right: Mask } {
  const c = Math.max(0, Math.min(cake.width, cut))
  const slice = (x0: number, x1: number): Mask => {
    const w = x1 - x0
    const data = new Uint8Array(w * cake.height)
    for (let y = 0; y < cake.height; y++) for (let x = 0; x < w; x++) data[y * w + x] = cake.mask[y * cake.width + x0 + x] as number
    return { width: w, height: cake.height, data, offsetX: x0 }
  }
  return { left: slice(0, c), right: slice(c, cake.width) }
}

const at = (m: Mask, x: number, y: number): boolean => x >= 0 && y >= 0 && x < m.width && y < m.height && m.data[y * m.width + x] === 1

/** A pixel of the mask with a 4-neighbor outside it: the crust. */
const isEdge = (m: Mask, x: number, y: number): boolean => !at(m, x - 1, y) || !at(m, x + 1, y) || !at(m, x, y - 1) || !at(m, x, y + 1)

/**
 * Chebyshev distance from every mask pixel to the nearest pixel outside it: 1 for a pixel that
 * touches the outside (also diagonally), 2 for the next ring inwards, and so on. 0 outside.
 */
export function insetDistance(m: Mask): Uint8Array {
  const { width: w, height: h } = m
  const d = new Uint8Array(w * h)
  let frontier: number[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!at(m, x, y)) continue
      let touches = false
      for (let dy = -1; dy <= 1 && !touches; dy++) for (let dx = -1; dx <= 1 && !touches; dx++) if (!at(m, x + dx, y + dy)) touches = true
      if (touches) {
        d[y * w + x] = 1
        frontier.push(y * w + x)
      }
    }
  }
  for (let level = 2; frontier.length; level++) {
    const next: number[] = []
    for (const i of frontier) {
      const x = i % w
      const y = (i - x) / w
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (!at(m, xx, yy) || d[yy * w + xx]) continue
          d[yy * w + xx] = Math.min(255, level)
          next.push(yy * w + xx)
        }
      }
    }
    frontier = next
  }
  return d
}

/* ---------- Decorations ---------- */

const DECOR_LEGEND = { q: 'piping', w: 'icing' } as const

/** A piped blob of icing, lit from the top left; `c` is its shaded side. */
export const PIPED_BLOB = gridFromRows(['.qqqq.', 'qwwqqq', 'qwqqqc', 'qqqqqc', 'qqqqcc', '.cccc.'], DECOR_LEGEND, 'piped-blob')
/** Three berries and their leaves, as a few deliberate pixels; `C` is each berry's shaded side. */
export const BERRIES = gridFromRows(
  ['...gg.....', '..gg.rr...', '.rr.rrrr..', 'rrrrrrrCg.', 'rrrC.CC.g.', '.CCrr.....', '..rrrr....', '..rrrC....', '...CC.....'],
  DECOR_LEGEND,
  'berries',
)

/** Rules that place the decorations (in virtual pixels). */
export const DECOR = {
  /** Icing pixels between the crust and a piped blob. */
  blobGap: 1,
  /** Distance between the centers of neighboring blobs along the stretch. */
  blobSpacing: 6,
  /** Share of the outline the stretch of blobs follows. */
  stretch: 0.32,
  /** The berry cluster keeps at least this much icing to the crust and to every blob. */
  berryClearance: 4,
} as const

interface Placement {
  x: number
  y: number
}

export interface Decorations {
  /** Top-left corners of the piped blobs, in cake pixels. */
  blobs: Placement[]
  /** Top-left corner of the berry cluster, or null if it did not fit. */
  berries: Placement | null
}

/** Where the blobs and the berries go on a cake. Deterministic for the cake's seed. */
export function placeDecorations(cake: Cake, dist: Uint8Array = insetDistance(wholeMask(cake))): Decorations {
  const w = cake.width
  const h = cake.height
  const rng = createRng((cake.seed ^ 0x5eed_ca4e) >>> 0)
  const r = Math.floor(PIPED_BLOB.width / 2)
  // Blob centers lie on the ring where the whole blob keeps `blobGap` icing to the crust.
  const ring = 1 + DECOR.blobGap + r + 1
  let sx = 0
  let sy = 0
  let n = 0
  const ringPixels: Placement[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = dist[y * w + x] as number
      if (!v) continue
      sx += x
      sy += y
      n++
      if (v === ring) ringPixels.push({ x, y })
    }
  }
  const cx = Math.floor(sx / n)
  const cy = Math.floor(sy / n)
  // Order the ring by angle around the cake's center, with exact integer comparisons.
  const half = (p: Placement): number => (p.y - cy < 0 || (p.y === cy && p.x - cx < 0) ? 1 : 0)
  ringPixels.sort((a, b) => {
    const ha = half(a)
    const hb = half(b)
    if (ha !== hb) return ha - hb
    const cross = (a.x - cx) * (b.y - cy) - (a.y - cy) * (b.x - cx)
    if (cross !== 0) return cross > 0 ? -1 : 1
    return a.y - b.y || a.x - b.x
  })
  const blobs: Placement[] = []
  if (ringPixels.length) {
    const start = rng.int(0, ringPixels.length - 1)
    const length = Math.floor(ringPixels.length * DECOR.stretch)
    const spacing2 = DECOR.blobSpacing * DECOR.blobSpacing
    let last: Placement | null = null
    for (let i = 0; i < length; i++) {
      const p = ringPixels[(start + i) % ringPixels.length] as Placement
      if (last && (p.x - last.x) ** 2 + (p.y - last.y) ** 2 < spacing2) continue
      blobs.push({ x: p.x - r, y: p.y - r })
      last = p
    }
  }

  // The berries sit inside the stretch: from its middle blob towards the cake's center.
  const fits = (bx: number, by: number): boolean => {
    for (let y = 0; y < BERRIES.height; y++) {
      for (let x = 0; x < BERRIES.width; x++) {
        if (BERRIES.data[y * BERRIES.width + x] === TRANSPARENT) continue
        const px = bx + x
        const py = by + y
        if (px < 0 || py < 0 || px >= w || py >= h) return false
        if ((dist[py * w + px] as number) <= 1 + DECOR.berryClearance) return false
      }
    }
    const gap = DECOR.berryClearance
    for (const b of blobs) {
      const apart =
        bx + BERRIES.width + gap <= b.x || b.x + PIPED_BLOB.width + gap <= bx || by + BERRIES.height + gap <= b.y || b.y + PIPED_BLOB.height + gap <= by
      if (!apart) return false
    }
    return true
  }
  const mid = blobs[Math.floor(blobs.length / 2)]
  const from = mid ? { x: mid.x + r, y: mid.y + r } : { x: cx, y: cy }
  let berries: Placement | null = null
  for (let k = 1; k <= 16 && !berries; k++) {
    const px = from.x + Math.round(((cx - from.x) * k) / 16) - Math.floor(BERRIES.width / 2)
    const py = from.y + Math.round(((cy - from.y) * k) / 16) - Math.floor(BERRIES.height / 2)
    if (fits(px, py)) berries = { x: px, y: py }
  }
  return { blobs, berries }
}

function stamp(g: PixelGrid, art: PixelGrid, x0: number, y0: number, offsetX: number): void {
  for (let y = 0; y < art.height; y++) {
    for (let x = 0; x < art.width; x++) {
      const v = art.data[y * art.width + x] as number
      const gx = x0 + x - offsetX
      const gy = y0 + y
      if (v === TRANSPARENT || gx < 0 || gy < 0 || gx >= g.width || gy >= g.height) continue
      if (g.data[gy * g.width + gx] === TRANSPARENT) continue
      g.data[gy * g.width + gx] = v
    }
  }
}

/** The whole cake, straight from above: crust, icing, the piped stretch and the berries. */
export function cakeGrid(cake: Cake): PixelGrid {
  const m = wholeMask(cake)
  const g = emptyGrid(m.width, m.height)
  const icing = colorIndex('icing')
  const crust = colorIndex('cake-shade')
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      if (at(m, x, y)) g.data[y * m.width + x] = isEdge(m, x, y) ? crust : icing
    }
  }
  const decor = placeDecorations(cake)
  for (const b of decor.blobs) stamp(g, PIPED_BLOB, b.x, b.y, 0)
  if (decor.berries) stamp(g, BERRIES, decor.berries.x, decor.berries.y, 0)
  return g
}

/* ---------- Pieces and cut faces ---------- */

/**
 * The cut face, from the cut inwards: crust, sponge, jam, sponge, a cap of icing, and the line
 * where the face meets the top. Drawn inside the piece, so its silhouette does not change.
 */
export const CUT_FACE: readonly ColorName[] = ['cake-shade', 'cake', 'cake', 'danger', 'cake', 'cake', 'icing', 'cake-shade']

/** One piece of a cut cake, ready to draw. */
export interface Piece {
  /** The piece's pixels, trimmed to the rows it covers, so its lowest row rests on a pan. */
  grid: PixelGrid
  /** Top-left of the grid relative to the whole cake's top-left. */
  dx: number
  dy: number
}

/** Both pieces of a cut at column boundary `cut`; null for a side the cut leaves empty. */
export function cutPieces(cake: Cake, cut: number, whole: PixelGrid = cakeGrid(cake)): { left: Piece | null; right: Piece | null } {
  const { left, right } = pieceMasks(cake, cut)
  return { left: piece(cake, whole, left, 'left'), right: piece(cake, whole, right, 'right') }
}

function piece(cake: Cake, whole: PixelGrid, m: Mask, side: 'left' | 'right'): Piece | null {
  if (m.width === 0) return null
  const g = emptyGrid(m.width, m.height)
  const crust = colorIndex('cake-shade')
  let top = m.height
  let bottom = -1
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      if (!at(m, x, y)) continue
      top = Math.min(top, y)
      bottom = y
      // The piece keeps the whole cake's pixels; its own outline (now including the cut) is crust.
      g.data[y * m.width + x] = isEdge(m, x, y) ? crust : (whole.data[y * cake.width + m.offsetX + x] as number)
    }
  }
  if (bottom < 0) return null
  // The face: rows where the cut separated pixels on both sides.
  const cutX = side === 'left' ? m.width - 1 : 0
  const step = side === 'left' ? -1 : 1
  const wholeCut = side === 'left' ? m.offsetX + m.width : m.offsetX
  const face = CUT_FACE.map((c) => colorIndex(c))
  for (let y = 0; y < m.height; y++) {
    const severed = wholeCut > 0 && wholeCut < cake.width && cake.mask[y * cake.width + wholeCut - 1] === 1 && cake.mask[y * cake.width + wholeCut] === 1
    if (!severed) continue
    for (let k = 1; k < face.length; k++) {
      const x = cutX + step * k
      if (!at(m, x, y) || isEdge(m, x, y)) continue
      g.data[y * m.width + x] = face[k] as number
    }
  }
  const grid = emptyGrid(m.width, bottom - top + 1)
  grid.data.set(g.data.subarray(top * m.width, (bottom + 1) * m.width))
  return { grid, dx: m.offsetX, dy: top }
}

/* ---------- Plate and shadow ---------- */

/** The oval plate under a cake: rim in `outline`, `plate` fill, an inner ring in `muted`. */
export function plateGrid(cake: Cake): { grid: PixelGrid; offsetX: number; offsetY: number } {
  // Smallest oval with the cake's aspect ratio that contains every cake pixel, plus a margin.
  const a0 = cake.width / 2
  const b0 = cake.height / 2
  let s = 0
  for (let y = 0; y < cake.height; y++) {
    for (let x = 0; x < cake.width; x++) {
      if (!cake.mask[y * cake.width + x]) continue
      for (const [px, py] of [
        [x, y],
        [x + 1, y],
        [x, y + 1],
        [x + 1, y + 1],
      ] as const) {
        const v = ((px - a0) / a0) ** 2 + ((py - b0) / b0) ** 2
        if (v > s) s = v
      }
    }
  }
  const scale = Math.sqrt(s)
  const a = Math.ceil(a0 * scale) + 6
  const b = Math.ceil(b0 * scale) + 6
  const w = a * 2
  const h = b * 2
  const g = emptyGrid(w, h)
  const rim = colorIndex('outline')
  const fill = colorIndex('plate')
  const ring = colorIndex('muted')
  const inOval = (x: number, y: number, shrink: number): boolean => {
    const dx = (x + 0.5 - a) / (a - shrink)
    const dy = (y + 0.5 - b) / (b - shrink)
    return dx * dx + dy * dy <= 1
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inOval(x, y, 0)) continue
      if (!inOval(x, y, 1)) g.data[y * w + x] = rim
      else if (inOval(x, y, 4) && !inOval(x, y, 5)) g.data[y * w + x] = ring
      else g.data[y * w + x] = fill
    }
  }
  // Plate offset relative to the cake's top-left corner.
  return { grid: g, offsetX: Math.round(a0 - a), offsetY: Math.round(b0 - b) }
}

/** How far the shadow is cast (down and right), and the plate it keeps clear around the cake. */
export const SHADOW = { dx: 4, dy: 4, clearance: 1 } as const

/**
 * The cake's shadow on the plate: plate pixels the cake would cover if moved by (dx, dy), at least
 * `clearance` + 1 pixels from every cake pixel, in a checkerboard of `outline`. Returned as a grid
 * the size of the plate.
 */
export function shadowGrid(cake: Cake, plate: { grid: PixelGrid; offsetX: number; offsetY: number }): PixelGrid {
  const p = plate.grid
  const g = emptyGrid(p.width, p.height)
  const dark = colorIndex('outline')
  const plateFill = colorIndex('plate')
  const ring = colorIndex('muted')
  const isCake = (xx: number, yy: number): boolean => xx >= 0 && yy >= 0 && xx < cake.width && yy < cake.height && cake.mask[yy * cake.width + xx] === 1
  const c = SHADOW.clearance
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const v = p.data[y * p.width + x]
      if (v !== plateFill && v !== ring) continue
      if ((x + y) % 2 !== 0) continue
      const cx = x + plate.offsetX
      const cy = y + plate.offsetY
      if (!isCake(cx - SHADOW.dx, cy - SHADOW.dy)) continue
      let near = false
      for (let dy = -c; dy <= c && !near; dy++) for (let dx = -c; dx <= c && !near; dx++) if (isCake(cx + dx, cy + dy)) near = true
      if (!near) g.data[y * p.width + x] = dark
    }
  }
  return g
}

/** Number of pixels drawn in a cake color in a grid (used to prove silhouette = scored area). */
export function cakeColoredPixels(g: PixelGrid): number {
  const cake = new Set(CAKE_COLORS.map(colorIndex))
  let n = 0
  for (const v of g.data) if (v !== TRANSPARENT && cake.has(v)) n++
  return n
}
