/**
 * Pixel art in HTML screens, exactly: one virtual pixel is always a whole square of device pixels,
 * never smoothed, never smaller than one CSS pixel, in the active palette.
 */
import type { PixelGrid } from '@duncederby/shared/profile/sprites/grid.ts'
import { drawGrid, sprite } from '../profile/sprites/bank.ts'
import { currentPalette } from '../profile/theme.ts'

/** Device pixels per virtual pixel for a wanted CSS scale: whole, and at least one CSS pixel. */
export function deviceScale(cssScale: number, dpr: number): number {
  return Math.max(Math.ceil(dpr - 1e-9), Math.round(cssScale * dpr))
}

/** Draws a grid into a new canvas at a whole-number scale. Decorative unless a label is given. */
export function pixelCanvas(grid: PixelGrid, cssScale: number, label?: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.className = 'pixel-art'
  const dpr = window.devicePixelRatio || 1
  const k = deviceScale(cssScale, dpr)
  canvas.width = grid.width * k
  canvas.height = grid.height * k
  canvas.style.width = `${(grid.width * k) / dpr}px`
  canvas.style.height = `${(grid.height * k) / dpr}px`
  canvas.style.imageRendering = 'pixelated'
  const ctx = canvas.getContext('2d')
  if (ctx) drawGrid(ctx, grid, 0, 0, currentPalette(), k)
  if (label) {
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', label)
  } else canvas.setAttribute('aria-hidden', 'true')
  return canvas
}

/** A sprite from the profile's bank (the cast, the cap ...) as a canvas. */
export function spriteCanvas(id: string, cssScale: number, label?: string): HTMLCanvasElement {
  return pixelCanvas(sprite(id), cssScale, label)
}
