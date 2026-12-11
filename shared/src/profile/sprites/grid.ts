/**
 * Pixel grids: the format of every sprite.
 *
 * A grid stores, per pixel, which palette role or alias it is (an index into COLOR_NAMES) or
 * TRANSPARENT. It never stores a hex value, so a sprite recolors with the palette. Grids are
 * authored as rows of characters with a legend (see BASE_LEGEND) and are plain data: they work in
 * the browser, in Node at build time and in tests.
 */
import { hexToRgb } from '../color.ts'
import { ALIASES, ROLES, resolveColor, type ColorName, type Palette } from '../palettes.ts'

export const COLOR_NAMES: readonly ColorName[] = [...ROLES, ...ALIASES]
const COLOR_INDEX = new Map<ColorName, number>(COLOR_NAMES.map((n, i) => [n, i]))
export const TRANSPARENT = 255

export interface PixelGrid {
  readonly width: number
  readonly height: number
  /** COLOR_NAMES index per pixel, row by row; TRANSPARENT for empty pixels. */
  readonly data: Uint8Array
}

/** Character to color. `null` is transparent. */
export type Legend = Readonly<Record<string, ColorName | null>>

/**
 * The shared legend. Sprites may extend or override it. Keep one character per role so that
 * a row of art reads the same in every file.
 */
export const BASE_LEGEND: Legend = {
  '.': null,
  '#': 'outline',
  k: 'bg',
  s: 'surface',
  i: 'ink',
  m: 'muted',
  y: 'primary',
  b: 'secondary',
  a: 'accent',
  g: 'success',
  r: 'danger',
  c: 'cake',
  C: 'cake-shade',
  f: 'frosting',
  l: 'plate',
  p: 'paper',
  P: 'paper-shade',
}

export function colorIndex(name: ColorName): number {
  const i = COLOR_INDEX.get(name)
  if (i === undefined) throw new Error(`Unknown color name ${name}`)
  return i
}

export function colorNameAt(index: number): ColorName | null {
  return index === TRANSPARENT ? null : (COLOR_NAMES[index] ?? null)
}

export function emptyGrid(width: number, height: number): PixelGrid {
  if (!(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0)) {
    throw new RangeError(`Grid size must be positive whole numbers, got ${width}x${height}`)
  }
  return { width, height, data: new Uint8Array(width * height).fill(TRANSPARENT) }
}

/** Parses rows of characters. Every row must have the same length and every character a legend entry. */
export function gridFromRows(rows: readonly string[], legend: Legend = {}, name = 'sprite'): PixelGrid {
  const full: Legend = { ...BASE_LEGEND, ...legend }
  const height = rows.length
  const width = rows[0]?.length ?? 0
  const grid = emptyGrid(width, height)
  rows.forEach((row, y) => {
    if (row.length !== width) throw new Error(`${name}: row ${y} has ${row.length} characters, expected ${width}`)
    for (let x = 0; x < width; x++) {
      const ch = row[x] as string
      if (!(ch in full)) throw new Error(`${name}: unknown character "${ch}" at ${x},${y}`)
      const color = full[ch]
      if (color) grid.data[y * width + x] = colorIndex(color)
    }
  })
  return grid
}

/** Copies the non-transparent pixels of `src` onto `target` at a whole-number position. */
export function blit(target: PixelGrid, src: PixelGrid, x: number, y: number): void {
  for (let sy = 0; sy < src.height; sy++) {
    const ty = y + sy
    if (ty < 0 || ty >= target.height) continue
    for (let sx = 0; sx < src.width; sx++) {
      const tx = x + sx
      if (tx < 0 || tx >= target.width) continue
      const v = src.data[sy * src.width + sx] as number
      if (v !== TRANSPARENT) target.data[ty * target.width + tx] = v
    }
  }
}

/** A copy with some colors swapped (used to give avatar parts different colors). */
export function recolor(grid: PixelGrid, swap: Partial<Record<ColorName, ColorName>>): PixelGrid {
  const table = new Map<number, number>()
  for (const [from, to] of Object.entries(swap)) table.set(colorIndex(from as ColorName), colorIndex(to as ColorName))
  const data = grid.data.map((v) => table.get(v) ?? v)
  return { width: grid.width, height: grid.height, data }
}

/** Mirror image (left-right). Mirroring is allowed; free rotation is not. */
export function flipX(grid: PixelGrid): PixelGrid {
  const out = emptyGrid(grid.width, grid.height)
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) out.data[y * grid.width + x] = grid.data[y * grid.width + (grid.width - 1 - x)] as number
  }
  return out
}

/** Adds a one-pixel outline in `color` around every non-transparent pixel (4-neighborhood, or 8 with diagonals). */
export function outlined(grid: PixelGrid, color: ColorName = 'outline', diagonals = false): PixelGrid {
  const out = emptyGrid(grid.width + 2, grid.height + 2)
  blit(out, grid, 1, 1)
  const ci = colorIndex(color)
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < grid.width && y < grid.height && grid.data[y * grid.width + x] !== TRANSPARENT
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      if (out.data[y * out.width + x] !== TRANSPARENT) continue
      const gx = x - 1
      const gy = y - 1
      let near = solid(gx - 1, gy) || solid(gx + 1, gy) || solid(gx, gy - 1) || solid(gx, gy + 1)
      if (!near && diagonals) near = solid(gx - 1, gy - 1) || solid(gx + 1, gy - 1) || solid(gx - 1, gy + 1) || solid(gx + 1, gy + 1)
      if (near) out.data[y * out.width + x] = ci
    }
  }
  return out
}

/** Whole-number nearest-neighbor upscale. The only kind of scaling the profile allows. */
export function scaled(grid: PixelGrid, factor: number): PixelGrid {
  if (!(Number.isInteger(factor) && factor >= 1)) throw new RangeError(`Scale factor must be a whole number >= 1, got ${factor}`)
  if (factor === 1) return grid
  const out = emptyGrid(grid.width * factor, grid.height * factor)
  for (let y = 0; y < out.height; y++) {
    const sy = Math.floor(y / factor)
    for (let x = 0; x < out.width; x++) out.data[y * out.width + x] = grid.data[sy * grid.width + Math.floor(x / factor)] as number
  }
  return out
}

/** Fills a rectangle with one color (clipped to the grid). */
export function fillRect(grid: PixelGrid, x: number, y: number, w: number, h: number, color: ColorName): void {
  const ci = colorIndex(color)
  for (let yy = Math.max(0, y); yy < Math.min(grid.height, y + h); yy++) {
    for (let xx = Math.max(0, x); xx < Math.min(grid.width, x + w); xx++) grid.data[yy * grid.width + xx] = ci
  }
}

/** The color names a grid uses. */
export function colorsUsed(grid: PixelGrid): Set<ColorName> {
  const out = new Set<ColorName>()
  for (const v of grid.data) {
    const n = colorNameAt(v)
    if (n) out.add(n)
  }
  return out
}

/** RGBA pixels of a grid in a palette (transparent pixels are 0,0,0,0). */
export function renderRgba(grid: PixelGrid, palette: Palette): Uint8ClampedArray {
  const rgb = COLOR_NAMES.map((n) => hexToRgb(resolveColor(palette, n)))
  const out = new Uint8ClampedArray(grid.width * grid.height * 4)
  for (let i = 0; i < grid.data.length; i++) {
    const v = grid.data[i] as number
    if (v === TRANSPARENT) continue
    const c = rgb[v]
    if (!c) continue
    out[i * 4] = c[0]
    out[i * 4 + 1] = c[1]
    out[i * 4 + 2] = c[2]
    out[i * 4 + 3] = 255
  }
  return out
}

/** Rows of characters for a grid, for debugging and snapshot tests. */
export function gridToRows(grid: PixelGrid, legend: Legend = BASE_LEGEND): string[] {
  const reverse = new Map<number, string>()
  for (const [ch, name] of Object.entries(legend)) if (name && !reverse.has(colorIndex(name))) reverse.set(colorIndex(name), ch)
  const rows: string[] = []
  for (let y = 0; y < grid.height; y++) {
    let row = ''
    for (let x = 0; x < grid.width; x++) {
      const v = grid.data[y * grid.width + x] as number
      row += v === TRANSPARENT ? '.' : (reverse.get(v) ?? '?')
    }
    rows.push(row)
  }
  return rows
}
