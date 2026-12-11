/**
 * Half Baked cake generator.
 *
 * A cake is a set of virtual pixels seen from the top, with even thickness, so area is weight.
 * The same seed always gives the same cake on every device: the generator uses only integer
 * arithmetic (a fixed cosine table, integer polygon tests) and the integer-only seeded RNG.
 *
 * Every accepted cake is:
 * - one 4-connected blob without holes,
 * - clearly irregular: its mirror image overlaps it by at most MAX_MIRROR_OVERLAP, and cutting
 *   through the middle of its bounding box is visibly wrong,
 * - cuttable well: at least one column boundary gives a cut in the "great" band.
 * Seeds whose first attempt fails are re-rolled deterministically from the same RNG stream.
 */
import { createRng, hashSeed, type Rng } from '@duncederby/shared/profile/rng.ts'
import { judgeCut } from './scoring.ts'

export interface Cake {
  seed: number
  /** Size of the tight bounding box. */
  width: number
  height: number
  /** 1 for a cake pixel, row by row, inside the bounding box. */
  mask: Uint8Array
  /** Number of cake pixels. */
  area: number
  /** Cake pixels per column. */
  columns: Int32Array
  /** prefix[c] = cake pixels left of boundary c (c = 0..width). */
  prefix: Int32Array
}

/** Limits that keep the cake comfortable on the 180 x 320 phone stage. */
export const CAKE_LIMITS = {
  maxWidth: 112,
  maxHeight: 88,
  minWidth: 72,
  minArea: 2800,
  maxArea: 6800,
} as const

/** Largest share of the cake that may coincide with its own mirror image. */
export const MAX_MIRROR_OVERLAP = 0.9
/** Cutting through the middle of the bounding box must be at least this many points off. */
export const MIN_NAIVE_CUT_ERROR = 4

const MAX_ATTEMPTS = 64
const N = 32 // polygon vertices
const ONE = 1024 // fixed-point one
const SUB = 16 // sub-pixel units per pixel for the polygon test

// cos(k * 11.25 deg) * 1024, k = 0..8, as literal integers so every engine agrees.
const QUARTER = [1024, 1004, 946, 851, 724, 569, 392, 200, 0]
const COS: number[] = []
for (let k = 0; k < N; k++) {
  const q = k % 16
  const v = q <= 8 ? (QUARTER[q] as number) : -(QUARTER[16 - q] as number)
  COS.push(k < 16 ? v : -(COS[k - 16] as number))
}
const cos = (k: number): number => COS[((k % N) + N) % N] as number
const sin = (k: number): number => cos(k - 8)

interface Shape {
  rx: number
  ry: number
  harmonics: Array<{ order: number; amp: number; phase: number }>
}

function randomShape(rng: Rng): Shape {
  return {
    rx: rng.int(44, 52),
    ry: rng.int(31, 38),
    harmonics: [
      { order: 1, amp: rng.int(90, 190), phase: rng.int(0, N - 1) },
      { order: 2, amp: rng.int(20, 120), phase: rng.int(0, N - 1) },
      { order: 3, amp: rng.int(50, 150), phase: rng.int(0, N - 1) },
      { order: 4, amp: rng.int(0, 70), phase: rng.int(0, N - 1) },
      { order: 5, amp: rng.int(0, 50), phase: rng.int(0, N - 1) },
    ],
  }
}

/** Polygon vertices in 1/SUB pixel units, centered on (0, 0). Integer only. */
function polygon(shape: Shape): Array<[number, number]> {
  const pts: Array<[number, number]> = []
  for (let k = 0; k < N; k++) {
    let m = ONE
    for (const h of shape.harmonics) m += Math.trunc((h.amp * cos(h.order * k + h.phase)) / ONE)
    if (m < 400) m = 400
    const x = Math.trunc((shape.rx * SUB * m * cos(k)) / (ONE * ONE))
    const y = Math.trunc((shape.ry * SUB * m * sin(k)) / (ONE * ONE))
    pts.push([x, y])
  }
  return pts
}

/** Even-odd test of a point against a polygon, exact in integers. */
function inside(px: number, py: number, pts: Array<[number, number]>): boolean {
  let hit = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i] as [number, number]
    const [xj, yj] = pts[j] as [number, number]
    if (yi > py !== yj > py) {
      // px < xi + (xj - xi) * (py - yi) / (yj - yi), without division.
      const dy = yj - yi
      const lhs = (px - xi) * dy
      const rhs = (xj - xi) * (py - yi)
      if (dy > 0 ? lhs < rhs : lhs > rhs) hit = !hit
    }
  }
  return hit
}

/** Rasterizes the polygon (pixel centers) into a grid big enough for any shape. */
function rasterize(pts: Array<[number, number]>): { w: number; h: number; mask: Uint8Array } {
  const half = 100
  const w = half * 2
  const h = half * 2
  const mask = new Uint8Array(w * h)
  // Only pixels inside the polygon's bounding box can be inside it.
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of pts) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  const x0 = Math.max(0, Math.floor(minX / SUB) + half - 1)
  const x1 = Math.min(w - 1, Math.ceil(maxX / SUB) + half + 1)
  const y0 = Math.max(0, Math.floor(minY / SUB) + half - 1)
  const y1 = Math.min(h - 1, Math.ceil(maxY / SUB) + half + 1)
  for (let y = y0; y <= y1; y++) {
    const py = (y - half) * SUB + SUB / 2
    for (let x = x0; x <= x1; x++) {
      const px = (x - half) * SUB + SUB / 2
      if (inside(px, py, pts)) mask[y * w + x] = 1
    }
  }
  return { w, h, mask }
}

/** Keeps the largest 4-connected component. */
export function largestComponent(mask: Uint8Array, w: number, h: number): Uint8Array {
  const label = new Int32Array(w * h).fill(-1)
  let best = -1
  let bestSize = 0
  let next = 0
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || label[start] !== -1) continue
    let size = 0
    stack.push(start)
    label[start] = next
    const visit = (n: number): void => {
      if (mask[n] && label[n] === -1) {
        label[n] = next
        stack.push(n)
      }
    }
    while (stack.length) {
      const i = stack.pop() as number
      size++
      const x = i % w
      if (x > 0) visit(i - 1)
      if (x < w - 1) visit(i + 1)
      if (i >= w) visit(i - w)
      if (i < w * (h - 1)) visit(i + w)
    }
    if (size > bestSize) {
      bestSize = size
      best = next
    }
    next++
  }
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) if (label[i] === best) out[i] = 1
  return out
}

/** Fills every hole: empty pixels not 4-connected to the border become cake. */
export function fillHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(w * h)
  const stack: number[] = []
  const seed = (i: number): void => {
    if (!mask[i] && !outside[i]) {
      outside[i] = 1
      stack.push(i)
    }
  }
  for (let x = 0; x < w; x++) {
    seed(x)
    seed((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    seed(y * w)
    seed(y * w + w - 1)
  }
  while (stack.length) {
    const i = stack.pop() as number
    const x = i % w
    const y = (i - x) / w
    if (x > 0) seed(i - 1)
    if (x < w - 1) seed(i + 1)
    if (y > 0) seed(i - w)
    if (y < h - 1) seed(i + w)
  }
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = outside[i] ? 0 : 1
  return out
}

/** Crops a mask to its bounding box and computes the column sums. */
export function cakeFromMask(seed: number, mask: Uint8Array, w: number, h: number): Cake {
  let minX = w
  let minY = h
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) throw new Error('Empty cake')
  const width = maxX - minX + 1
  const height = maxY - minY + 1
  const out = new Uint8Array(width * height)
  const columns = new Int32Array(width)
  let area = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[(y + minY) * w + x + minX]) {
        out[y * width + x] = 1
        columns[x] = (columns[x] as number) + 1
        area++
      }
    }
  }
  const prefix = new Int32Array(width + 1)
  for (let x = 0; x < width; x++) prefix[x + 1] = (prefix[x] as number) + (columns[x] as number)
  return { seed, width, height, mask: out, area, columns, prefix }
}

/** Share of cake pixels that coincide with the cake's mirror image about its bounding box center. */
export function mirrorOverlap(cake: Cake): number {
  let same = 0
  for (let y = 0; y < cake.height; y++) {
    for (let x = 0; x < cake.width; x++) {
      if (cake.mask[y * cake.width + x] && cake.mask[y * cake.width + (cake.width - 1 - x)]) same++
    }
  }
  return same / cake.area
}

/** Pixels left and right of a cut at column boundary `cut` (0 = left edge, width = right edge). */
export function splitAt(cake: Cake, cut: number): { left: number; right: number } {
  const c = Math.max(0, Math.min(cake.width, Math.round(cut)))
  const left = cake.prefix[c] as number
  return { left, right: cake.area - left }
}

/** The boundary nearest to an even split, and whether any boundary gives a great cut. */
export function bestCut(cake: Cake): { cut: number; great: boolean } {
  let best = 0
  let bestDiff = Number.POSITIVE_INFINITY
  for (let c = 0; c <= cake.width; c++) {
    const { left, right } = splitAt(cake, c)
    const diff = Math.abs(left - right)
    if (diff < bestDiff) {
      bestDiff = diff
      best = c
    }
  }
  const { left, right } = splitAt(cake, best)
  return { cut: best, great: judgeCut(left, right).band === 'great' }
}

/** Why a candidate cake was rejected, or null if it is acceptable. */
export function rejectReason(cake: Cake): string | null {
  if (cake.width > CAKE_LIMITS.maxWidth || cake.height > CAKE_LIMITS.maxHeight) return 'too big'
  if (cake.width < CAKE_LIMITS.minWidth) return 'too narrow'
  if (cake.area < CAKE_LIMITS.minArea || cake.area > CAKE_LIMITS.maxArea) return 'area out of range'
  if (mirrorOverlap(cake) > MAX_MIRROR_OVERLAP) return 'too symmetric'
  const naive = splitAt(cake, Math.floor(cake.width / 2))
  const naiveResult = judgeCut(naive.left, naive.right)
  if (Math.abs(naiveResult.leftPct - naiveResult.rightPct) < MIN_NAIVE_CUT_ERROR) return 'middle of the box is too close to even'
  if (!bestCut(cake).great) return 'no great cut exists'
  return null
}

/** Counts of rejected candidates by reason, for tuning (not part of the game state). */
export const generatorStats: { rejected: Record<string, number> } = { rejected: {} }

/** The cake for a seed. Same seed, same cake, everywhere. */
export function generateCake(seedInput: number | string): Cake {
  const seed = hashSeed(seedInput)
  const rng = createRng(seed)
  let last: Cake | null = null
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const r = rasterize(polygon(randomShape(rng)))
    const cleaned = fillHoles(largestComponent(r.mask, r.w, r.h), r.w, r.h)
    const cake = cakeFromMask(seed, cleaned, r.w, r.h)
    last = cake
    const reason = rejectReason(cake)
    if (reason === null) return cake
    generatorStats.rejected[reason] = (generatorStats.rejected[reason] ?? 0) + 1
  }
  // Practically unreachable (tests run thousands of seeds); never hand out a cake that breaks the rules.
  throw new Error(`No acceptable cake for seed ${seed} after ${MAX_ATTEMPTS} attempts (last: ${last ? rejectReason(last) : 'none'})`)
}
