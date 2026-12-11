/**
 * A small pixel pen for drawing the pictures in code: whole pixels only, palette roles only.
 * Shapes are painted on a 22 x 22 body; the finished picture is the body with a one-pixel outline
 * around it (24 x 24), plus an optional top layer drawn after the outline (steam, sparkles).
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { blit, colorIndex, emptyGrid, type PixelGrid, TRANSPARENT } from '@duncederby/shared/profile/sprites/grid.ts'

function setPixel(grid: PixelGrid, x: number, y: number, color: ColorName | null): void {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return
  grid.data[y * grid.width + x] = color === null ? TRANSPARENT : colorIndex(color)
}

export const BODY = 22
export const SIZE = BODY + 2

type Color = ColorName | null

export class Pen {
  readonly body: PixelGrid = emptyGrid(BODY, BODY)
  readonly top: PixelGrid = emptyGrid(SIZE, SIZE)

  set(x: number, y: number, c: Color): void {
    setPixel(this.body, Math.round(x), Math.round(y), c)
  }

  /** Sets a pixel on the top layer (picture coordinates, 0 to 23), not outlined. */
  over(x: number, y: number, c: Color): void {
    setPixel(this.top, x, y, c)
  }

  has(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= BODY || y >= BODY) return false
    return this.body.data[y * BODY + x] !== TRANSPARENT
  }

  each(fn: (x: number, y: number) => Color | undefined): void {
    for (let y = 0; y < BODY; y++) {
      for (let x = 0; x < BODY; x++) {
        const c = fn(x, y)
        if (c !== undefined) this.set(x, y, c)
      }
    }
  }

  rect(x: number, y: number, w: number, h: number, c: Color): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c)
  }

  /** Pixels whose centres lie in the ellipse. Use .5 centres for odd widths. */
  ellipse(cx: number, cy: number, rx: number, ry: number, c: Color, keep: (x: number, y: number) => boolean = () => true): void {
    this.each((x, y) => {
      const dx = (x + 0.5 - cx) / rx
      const dy = (y + 0.5 - cy) / ry
      return dx * dx + dy * dy <= 1 && keep(x, y) ? c : undefined
    })
  }

  /** An ellipse turned by `deg` degrees (for things lying at an angle). */
  tilted(cx: number, cy: number, rx: number, ry: number, deg: number, c: Color): void {
    const a = (deg * Math.PI) / 180
    const [cos, sin] = [Math.cos(a), Math.sin(a)]
    this.each((x, y) => {
      const px = x + 0.5 - cx
      const py = y + 0.5 - cy
      const u = (px * cos + py * sin) / rx
      const v = (-px * sin + py * cos) / ry
      return u * u + v * v <= 1 ? c : undefined
    })
  }

  ring(cx: number, cy: number, rx: number, ry: number, thick: number, c: Color, keep: (x: number, y: number) => boolean = () => true): void {
    this.each((x, y) => {
      const outer = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1
      const inner = ((x + 0.5 - cx) / (rx - thick)) ** 2 + ((y + 0.5 - cy) / (ry - thick)) ** 2 <= 1
      return outer && !inner && keep(x, y) ? c : undefined
    })
  }

  /** Fills a polygon (pixel centres inside, even-odd rule). */
  poly(points: ReadonlyArray<readonly [number, number]>, c: Color): void {
    this.each((x, y) => {
      const px = x + 0.5
      const py = y + 0.5
      let inside = false
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i]!
        const [xj, yj] = points[j]!
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
      }
      return inside ? c : undefined
    })
  }

  /** A straight line of square dots `w` pixels wide. */
  line(x0: number, y0: number, x1: number, y1: number, c: Color, w = 1): void {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps)
      const y = Math.round(y0 + ((y1 - y0) * i) / steps)
      this.rect(x, y, w, w, c)
    }
  }

  /** The body with its outline, plus the top layer. */
  finish(): PixelGrid {
    const out = emptyGrid(SIZE, SIZE)
    blit(out, this.body, 1, 1)
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (out.data[y * SIZE + x] !== TRANSPARENT) continue
        const bx = x - 1
        const by = y - 1
        if (this.has(bx - 1, by) || this.has(bx + 1, by) || this.has(bx, by - 1) || this.has(bx, by + 1)) setPixel(out, x, y, 'outline')
      }
    }
    blit(out, this.top, 0, 0)
    return out
  }
}

export function draw(paint: (p: Pen) => void): PixelGrid {
  const pen = new Pen()
  paint(pen)
  return pen.finish()
}
