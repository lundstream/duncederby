/**
 * Drawing helpers for the painted Party studio (client/src/studio/), for the foundation and for a
 * game's optional `studio` hook. Text is Jersey 10 at device resolution, with a dark outline so it
 * reads on the chalkboard and on the painting alike. Colors here are the studio's, not palette
 * roles: the painted presentation is the one place full color is allowed (decisions.md).
 */
import { currentFont } from '../profile/theme.ts'

/** The studio's colors: chalk on the board, gold for the best line, warm light. */
export const STUDIO_INK = {
  chalk: '#f4ecd8',
  chalkMuted: '#b9c4b5',
  gold: '#f2c14e',
  goldDeep: '#9a6a12',
  outline: '#0d1712',
  warm: '#ffb45a',
  danger: '#ff7a63',
  success: '#9be08a',
  /** Names being called out: no award has this color. */
  accent: '#a9dcff',
} as const

/** "1st", "2nd", "3rd", "4th" ... */
export const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`

export interface ChalkOptions {
  align?: CanvasTextAlign
  color?: string
  /** Outline width as a share of the size (0 for none). */
  outline?: number
  /** Vertical anchor of `y`: the top of the letters (default) or the baseline. */
  baseline?: 'top' | 'alphabetic' | 'middle'
}

export function fontAt(size: number): string {
  return `${Math.round(size)}px "${currentFont().family}", monospace`
}

export function chalkWidth(ctx: CanvasRenderingContext2D, text: string, size: number): number {
  ctx.save()
  ctx.font = fontAt(size)
  const w = ctx.measureText(text).width
  ctx.restore()
  return w
}

/** One line of text at device resolution; returns its width. */
export function chalk(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: ChalkOptions = {}): number {
  ctx.save()
  ctx.font = fontAt(size)
  ctx.textAlign = o.align ?? 'left'
  ctx.textBaseline = o.baseline ?? 'top'
  // Large letters need no thicker an outline than the board's ordinary ones.
  const outline = o.outline ?? Math.min(0.16, (0.16 * 62 * ctx.canvas.width) / 1920 / size)
  if (outline > 0) {
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    ctx.lineWidth = Math.max(2, size * outline)
    ctx.strokeStyle = STUDIO_INK.outline
    ctx.strokeText(text, x, y)
  }
  ctx.fillStyle = o.color ?? STUDIO_INK.chalk
  ctx.fillText(text, x, y)
  const w = ctx.measureText(text).width
  ctx.restore()
  return w
}

/** A short label on a dark ground, centred on (cx, cy): readable on the plate, the cake and the board alike. */
export function chip(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, o: { color?: string; padX?: number } = {}): void {
  const w = chalkWidth(ctx, text, size) + (o.padX ?? size * 0.26) * 2
  const h = size * 0.86
  ctx.save()
  ctx.fillStyle = STUDIO_INK.outline
  ctx.beginPath()
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, size * 0.12)
  ctx.fill()
  ctx.lineWidth = Math.max(1, size * 0.05)
  ctx.strokeStyle = o.color ?? STUDIO_INK.chalk
  ctx.stroke()
  ctx.restore()
  chalk(ctx, text, cx, cy, size, { align: 'center', baseline: 'middle', color: o.color ?? STUDIO_INK.chalk, outline: 0 })
}

/** A quiet dark plate under words that stand on the painting instead of the board. */
export function backing(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.save()
  ctx.fillStyle = 'rgba(8,15,12,0.82)'
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fill()
  ctx.restore()
}

/** The largest size from `size` down to `min` at which `text` fits `maxW`. */
export function fitSize(ctx: CanvasRenderingContext2D, text: string, size: number, maxW: number, min = size * 0.6): number {
  let s = size
  while (s > min && chalkWidth(ctx, text, s) > maxW) s -= 1
  return s
}

/** Shortens `text` with a dot until it fits `maxW` at `size`, keeping all of a label's numbers ("Anna (2)", "Anna (2) (2)"). */
export function fitLabel(ctx: CanvasRenderingContext2D, text: string, size: number, maxW: number): string {
  if (chalkWidth(ctx, text, size) <= maxW) return text
  const m = /^(.*?)((?: #\d+| \(\d+\))+)$/.exec(text)
  const head = m ? (m[1] as string) : text
  const tail = m ? (m[2] as string) : ''
  let t = head
  while (t.length > 1 && chalkWidth(ctx, `${t}.${tail}`, size) > maxW) t = t.slice(0, -1).trimEnd()
  return `${t}.${tail}`
}
