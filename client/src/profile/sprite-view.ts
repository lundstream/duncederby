/**
 * Shows one sprite (or any pixel grid) as a canvas at the largest whole-number scale that fits,
 * redrawn in the active palette whenever the palette changes.
 */
import { PixelStage, type StageMode } from './pixel-stage.ts'
import { drawGrid, sprite } from './sprites/bank.ts'
import type { PixelGrid } from '@duncederby/shared/profile/sprites/grid.ts'
import { currentPalette, onThemeChange } from './theme.ts'

export interface SpriteViewOptions {
  mode?: StageMode | (() => StageMode)
  className?: string
  /** Accessible name; without it the canvas is hidden from assistive technology. */
  label?: string
}

export function mountGrid(container: HTMLElement, grid: PixelGrid | (() => PixelGrid), options: SpriteViewOptions = {}): PixelStage {
  const get = typeof grid === 'function' ? grid : () => grid
  const first = get()
  const stage = new PixelStage(container, {
    width: first.width,
    height: first.height,
    mode: options.mode ?? { kind: 'fit' },
    className: options.className,
  })
  if (options.label) {
    stage.canvas.setAttribute('role', 'img')
    stage.canvas.setAttribute('aria-label', options.label)
  } else {
    stage.canvas.setAttribute('aria-hidden', 'true')
  }
  const draw = (): void => {
    stage.ctx.clearRect(0, 0, stage.width, stage.height)
    drawGrid(stage.ctx, get(), 0, 0, currentPalette())
    stage.present()
  }
  draw()
  onThemeChange(draw)
  return stage
}

export function mountSprite(container: HTMLElement, id: string, options: SpriteViewOptions = {}): PixelStage {
  return mountGrid(container, () => sprite(id), options)
}
