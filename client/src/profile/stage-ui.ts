/**
 * UI drawn inside a pixel stage: stage text rows, a label box and the score badge (a primitive:
 * "Host 2-1 Chat" with sample numbers; the match format is not decided).
 * The HTML primitives in css/ui.css are the same design for page UI.
 */
import type { FontDef } from '@duncederby/shared/profile/fonts.ts'
import type { ColorName, Palette } from '@duncederby/shared/profile/palettes.ts'
import { drawText, measureText, type Align } from './pixel-text.ts'
import { resolveColor } from '@duncederby/shared/profile/palettes.ts'

/** Height in virtual pixels of one stage text line at a factor. */
export function lineHeight(font: FontDef, factor = 1): number {
  return font.stageLine * factor
}

/** Ascent used to place the first baseline below a top edge. */
export function ascent(font: FontDef, factor = 1): number {
  return font.capHeight * factor + Math.ceil((font.stageLine - font.capHeight) / 2) * factor
}

export interface StageTextLine {
  text: string
  color?: ColorName
  scale?: number
}

/**
 * Draws lines of text from `top`, each with a one-pixel halo in the stage color so it stays
 * readable over art. Returns the y below the last line.
 */
export function drawTextBlock(
  ctx: CanvasRenderingContext2D,
  lines: StageTextLine[],
  x: number,
  top: number,
  font: FontDef,
  palette: Palette,
  align: Align = 'center',
  halo: ColorName = 'stage',
): number {
  let y = top
  for (const line of lines) {
    const k = line.scale ?? 1
    const baseline = y + ascent(font, k)
    drawText(ctx, line.text, x, baseline, font, palette, { color: line.color ?? 'text', scale: k, outline: halo }, align)
    y += lineHeight(font, k)
  }
  return y
}

/** A short label in a filled box with a one-pixel border, such as "Host loses". Returns its width. */
export function drawLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  top: number,
  font: FontDef,
  palette: Palette,
  fill: ColorName = 'primary',
  ink: ColorName = 'on-primary',
  align: Align = 'center',
): number {
  const padX = 4
  const padY = 3
  const innerW = measureText(text, font) + padX * 2
  const innerH = font.capHeight + padY * 2 + 1
  const total = innerW + 2
  const left = align === 'left' ? x : align === 'center' ? x - Math.round(total / 2) : x - total
  ctx.fillStyle = resolveColor(palette, 'border')
  ctx.fillRect(left, top, total, innerH + 2)
  ctx.fillStyle = resolveColor(palette, fill)
  ctx.fillRect(left + 1, top + 1, innerW, innerH)
  drawText(ctx, text, left + 1 + padX, top + 1 + padY + font.capHeight, font, palette, { color: ink })
  return total
}

/** Score badge: [Host] 2-1 [Chat]. Returns its width. */
export function drawScore(
  ctx: CanvasRenderingContext2D,
  host: number,
  chat: number,
  x: number,
  top: number,
  font: FontDef,
  palette: Palette,
  align: Align = 'center',
): number {
  const padX = 3
  const padY = 3
  const h = font.capHeight + padY * 2 + 1
  const hostW = measureText('Host', font) + padX * 2
  const value = `${host}-${chat}`
  const valueW = measureText(value, font) + padX * 2
  const chatW = measureText('Chat', font) + padX * 2
  const total = hostW + valueW + chatW + 4 // 1 px outline between and around
  const left = align === 'left' ? x : align === 'center' ? x - Math.round(total / 2) : x - total
  const fill = (cx: number, cw: number, color: ColorName): void => {
    ctx.fillStyle = resolveColor(palette, color)
    ctx.fillRect(cx, top, cw, h)
  }
  fill(left, total, 'border')
  let cx = left + 1
  fill(cx, hostW, 'primary')
  const baseline = top + padY + font.capHeight
  drawText(ctx, 'Host', cx + padX, baseline, font, palette, { color: 'on-primary' })
  cx += hostW + 1
  fill(cx, valueW, 'stage')
  drawText(ctx, value, cx + padX, baseline, font, palette, { color: 'text' })
  cx += valueW + 1
  fill(cx, chatW, 'secondary')
  drawText(ctx, 'Chat', cx + padX, baseline, font, palette, { color: 'on-secondary' })
  return total
}
