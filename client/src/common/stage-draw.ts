/**
 * Drawing helpers shared by the host screen and the phone: text with a halo, labels, the stamp,
 * cut lines at device resolution, and the split of a cut as text.
 *
 * Everything is drawn in palette roles only. Text is rasterized by pixel-text (one palette color,
 * no anti-aliasing); lines that mark a column boundary are drawn at device resolution in the stage
 * overlay, because a boundary has no width in virtual pixels.
 */
import { judgeCut } from '@duncederby/shared/half-baked/scoring.ts'
import type { FontDef } from '@duncederby/shared/profile/fonts.ts'
import { type ColorName, type Palette, resolveColor } from '@duncederby/shared/profile/palettes.ts'
import type { CutView } from '@duncederby/shared/protocol.ts'
import { type Align, drawText, measureText } from '../profile/pixel-text.ts'
import { ascent, lineHeight } from '../profile/stage-ui.ts'

export interface Pen {
  ctx: CanvasRenderingContext2D
  palette: Palette
  font: FontDef
}

export interface TextOptions {
  scale?: number
  color?: ColorName
  align?: Align
  /** Halo color (one pixel around the letters); null for none. */
  halo?: ColorName | null
}

/** Draws one line of text with its top at `top`. Returns the y below the line. */
export function text(pen: Pen, str: string, x: number, top: number, o: TextOptions = {}): number {
  const k = o.scale ?? 1
  drawText(
    pen.ctx,
    str,
    x,
    top + ascent(pen.font, k),
    pen.font,
    pen.palette,
    { color: o.color ?? 'text', scale: k, outline: o.halo === undefined ? 'stage' : o.halo },
    o.align ?? 'left',
  )
  return top + lineHeight(pen.font, k)
}

export function textWidth(pen: Pen, str: string, scale = 1): number {
  return measureText(str, pen.font, scale)
}

/** The largest of `scales` at which `str` fits in `maxWidth`. */
export function fitScale(pen: Pen, str: string, maxWidth: number, scales: readonly number[] = [3, 2, 1]): number {
  for (const k of scales) if (textWidth(pen, str, k) <= maxWidth) return k
  return scales[scales.length - 1] ?? 1
}

export function fill(pen: Pen, x: number, y: number, w: number, h: number, color: ColorName): void {
  pen.ctx.fillStyle = resolveColor(pen.palette, color)
  pen.ctx.fillRect(x, y, w, h)
}

/** A filled box with a one-pixel border and text inside, like drawLabel but at any scale. Returns its box. */
export function label(
  pen: Pen,
  str: string,
  x: number,
  top: number,
  o: { scale?: number; fill?: ColorName; ink?: ColorName; align?: Align; padX?: number; padY?: number } = {},
): { left: number; top: number; width: number; height: number } {
  const k = o.scale ?? 1
  const padX = o.padX ?? 3 * k
  const padY = o.padY ?? 2 * k
  const innerW = textWidth(pen, str, k) + padX * 2
  const innerH = pen.font.capHeight * k + padY * 2 + k
  const width = innerW + 2
  const height = innerH + 2
  const align = o.align ?? 'center'
  const left = align === 'left' ? x : align === 'center' ? x - Math.round(width / 2) : x - width
  fill(pen, left, top, width, height, 'border')
  fill(pen, left + 1, top + 1, innerW, innerH, o.fill ?? 'primary')
  drawText(pen.ctx, str, left + 1 + padX, top + 1 + padY + pen.font.capHeight * k, pen.font, pen.palette, { color: o.ink ?? 'on-primary', scale: k })
  return { left, top, width, height }
}

/**
 * A stamp: a filled red label with an inner frame, one or more lines of text in `on-danger`
 * (the ROTTED stamp's style, used here for "Saved by streamer privilege").
 */
export function stamp(pen: Pen, lines: readonly string[], cx: number, top: number, scale = 1): { left: number; top: number; width: number; height: number } {
  const lineH = (pen.font.capHeight + 4) * scale
  const textW = Math.max(...lines.map((l) => textWidth(pen, l, scale)))
  const width = textW + 12
  const height = lines.length * lineH + 8
  const left = cx - Math.round(width / 2)
  fill(pen, left, top, width, height, 'outline')
  fill(pen, left + 1, top + 1, width - 2, height - 2, 'danger')
  // Inner frame in the text color, one pixel inside, like a rubber stamp.
  fill(pen, left + 3, top + 3, width - 6, 1, 'on-danger')
  fill(pen, left + 3, top + height - 4, width - 6, 1, 'on-danger')
  fill(pen, left + 3, top + 3, 1, height - 6, 'on-danger')
  fill(pen, left + width - 4, top + 3, 1, height - 6, 'on-danger')
  lines.forEach((l, i) => {
    drawText(pen.ctx, l, cx, top + 4 + i * lineH + 2 * scale + pen.font.capHeight * scale, pen.font, pen.palette, { color: 'on-danger', scale }, 'center')
  })
  return { left, top, width, height }
}

/** "47 / 53", "Almost 50/50", "Perfect 50/50" or "Missed". Never shows a missed cut as zero. */
export function splitText(cut: CutView | null): string {
  if (!cut) return 'Missed'
  const r = judgeCut(cut.left, cut.right)
  if (r.exact) return 'Perfect 50/50'
  if (r.almost) return 'Almost 50/50'
  return `${r.leftPct} / ${r.rightPct}`
}

/** Shorter form for tight spaces: "47/53", "50/50" (exact or almost, with the heavier side elsewhere) or "Missed". */
export function splitShort(cut: CutView | null): string {
  if (!cut) return 'Missed'
  const r = judgeCut(cut.left, cut.right)
  return `${r.leftPct}/${r.rightPct}`
}

/**
 * A mark on a column boundary at device resolution: a dark core with colored edges, so it reads on
 * the icing, the crust and the stage alike. `x` is the boundary in virtual pixels.
 */
export function boundaryMark(
  ctx: CanvasRenderingContext2D,
  palette: Palette,
  x: number,
  top: number,
  bottom: number,
  deviceScale: number,
  edge: ColorName,
  weight: 1 | 2 = 1,
): void {
  const core = Math.max(1, Math.floor(deviceScale / 3)) * weight
  const side = Math.max(1, Math.floor(deviceScale / 2)) * weight
  const cx = Math.round(x * deviceScale)
  const y0 = top * deviceScale
  const h = (bottom - top) * deviceScale
  ctx.fillStyle = resolveColor(palette, edge)
  ctx.fillRect(cx - core - side, y0, (core + side) * 2, h)
  ctx.fillStyle = resolveColor(palette, 'outline')
  ctx.fillRect(cx - core, y0, core * 2, h)
}

/** A small downward arrow (virtual pixels) centered on a boundary, above a line. 6 wide, 5 tall. */
export function arrow(pen: Pen, boundaryX: number, bottom: number, color: ColorName): void {
  const rows = ['######', '#cccc#', '.#cc#.', '..##..']
  const left = boundaryX - 3
  const top = bottom - rows.length
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]
      if (ch === '.') continue
      fill(pen, left + x, top + y, 1, 1, ch === '#' ? 'outline' : color)
    }
  })
}
