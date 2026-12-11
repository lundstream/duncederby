/**
 * Browser-side sprite access: the asset manifest and canvas drawing in the active palette.
 * Rendered sprites are cached per palette.
 *
 * Adapted from the landing repository: the game has no replacement-PNG overrides at runtime. Its
 * hand-drawn cast sprites are converted into role grids at build time (scripts/build-sprites.ts)
 * and live in the manifest like every other sprite.
 */
import type { Palette } from '@duncederby/shared/profile/palettes.ts'
import { renderRgba, type PixelGrid } from '@duncederby/shared/profile/sprites/grid.ts'
import { resolveSprite } from '@duncederby/shared/profile/sprites/manifest.ts'

/** The grid for a sprite id. */
export function sprite(id: string): PixelGrid {
  return resolveSprite(id)
}

const cache = new WeakMap<PixelGrid, Map<string, HTMLCanvasElement>>()

/** A 1x canvas of a grid in a palette. Cached, so drawing every frame is cheap. */
export function gridCanvas(grid: PixelGrid, palette: Palette): HTMLCanvasElement {
  let perPalette = cache.get(grid)
  if (!perPalette) {
    perPalette = new Map()
    cache.set(grid, perPalette)
  }
  let canvas = perPalette.get(palette.id)
  if (!canvas) {
    canvas = document.createElement('canvas')
    canvas.width = grid.width
    canvas.height = grid.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not available')
    const img = ctx.createImageData(grid.width, grid.height)
    img.data.set(renderRgba(grid, palette))
    ctx.putImageData(img, 0, 0)
    perPalette.set(palette.id, canvas)
  }
  return canvas
}

/** Draws a grid at a whole-number position and an optional whole-number scale. */
export function drawGrid(ctx: CanvasRenderingContext2D, grid: PixelGrid, x: number, y: number, palette: Palette, factor = 1): void {
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(gridCanvas(grid, palette), Math.round(x), Math.round(y), grid.width * factor, grid.height * factor)
}

export function drawSprite(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, palette: Palette, factor = 1): void {
  drawGrid(ctx, sprite(id), x, y, palette, factor)
}
