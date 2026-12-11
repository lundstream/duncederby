/**
 * Text on a pixel stage.
 *
 * Text is rasterized once with the active pixel font at its native size (one font pixel = one
 * virtual pixel), thresholded to fully on or off, and stored as a pixel grid in one palette
 * color. So stage text is crisp, follows the font switcher and never adds anti-aliased colors
 * outside the palette. Larger text uses a whole-number factor.
 */
import { canvasFont, type FontDef } from '@duncederby/shared/profile/fonts.ts'
import type { ColorName, Palette } from '@duncederby/shared/profile/palettes.ts'
import { drawGrid } from './sprites/bank.ts'
import { colorIndex, emptyGrid, outlined, scaled, type PixelGrid } from '@duncederby/shared/profile/sprites/grid.ts'

export interface TextGrid {
  grid: PixelGrid
  /** Row of the baseline inside the grid. */
  baseline: number
  /** Advance width in virtual pixels (where the next text would start). */
  advance: number
  /** Column of the text origin inside the grid. */
  originX: number
}

export interface TextStyle {
  color: ColorName
  /** Whole-number size factor. */
  scale?: number
  /** One-pixel outline around the letters (8-neighborhood), for text over busy art. */
  outline?: ColorName | null
}

const cache = new Map<string, TextGrid>()
let scratch: CanvasRenderingContext2D | null = null

function scratchContext(): CanvasRenderingContext2D {
  if (!scratch) {
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Canvas 2D is not available')
    scratch = ctx
  }
  return scratch
}

/** Rasterizes `text` in `font` as a grid of `style.color` pixels. Cached. */
export function textGrid(text: string, font: FontDef, style: TextStyle): TextGrid {
  const factor = style.scale ?? 1
  const key = `${font.id}|${style.color}|${style.outline ?? ''}|${factor}|${text}`
  const hit = cache.get(key)
  if (hit) return hit

  const ctx = scratchContext()
  ctx.font = canvasFont(font)
  const advance = Math.round(ctx.measureText(text).width)
  const ascent = Math.ceil(font.nativePx)
  const descent = Math.ceil(font.nativePx * 0.4)
  const pad = 2
  const w = Math.max(1, advance + pad * 2)
  const h = ascent + descent
  ctx.canvas.width = w
  ctx.canvas.height = h
  ctx.font = canvasFont(font)
  ctx.textBaseline = 'alphabetic'
  // Only the alpha channel is read, so the (default) fill color does not matter.
  ctx.clearRect(0, 0, w, h)
  ctx.fillText(text, pad, ascent)
  const pixels = ctx.getImageData(0, 0, w, h).data

  let grid = emptyGrid(w, h)
  const ci = colorIndex(style.color)
  for (let i = 0; i < w * h; i++) if ((pixels[i * 4 + 3] as number) >= 128) grid.data[i] = ci

  let baseline = ascent
  let originX = pad
  if (style.outline) {
    grid = outlined(grid, style.outline, true)
    baseline += 1
    originX += 1
  }
  if (factor > 1) grid = scaled(grid, factor)
  const result: TextGrid = { grid, baseline: baseline * factor, advance: advance * factor, originX: originX * factor }
  cache.set(key, result)
  return result
}

export type Align = 'left' | 'center' | 'right'

/** Draws text with its baseline at `y`. Returns the drawn width. */
export function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  font: FontDef,
  palette: Palette,
  style: TextStyle,
  align: Align = 'left',
): number {
  const t = textGrid(text, font, style)
  const left = align === 'left' ? x : align === 'center' ? x - Math.round(t.advance / 2) : x - t.advance
  drawGrid(ctx, t.grid, Math.round(left - t.originX), Math.round(y - t.baseline), palette)
  return t.advance
}

/** Width of `text` in virtual pixels at a factor. */
export function measureText(text: string, font: FontDef, factor = 1): number {
  return textGrid(text, font, { color: 'ink', scale: factor }).advance
}

/** Forget cached text (call after a font finishes loading). */
export function clearTextCache(): void {
  cache.clear()
}

/**
 * Calls `redraw` once the pixel fonts can be drawn, and again whenever a font finishes loading
 * later (for example after switching fonts). Text rasterized before its font arrived would be
 * drawn with a fallback font, so the cache is cleared first.
 */
export function redrawWhenFontsLoad(redraw: () => void): void {
  if (!('fonts' in document)) return
  const refresh = (): void => {
    clearTextCache()
    redraw()
  }
  void document.fonts.ready.then(refresh)
  document.fonts.addEventListener('loadingdone', refresh)
}
