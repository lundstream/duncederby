/**
 * QR codes on the TV, drawn as plain squares: whole device pixels per module, no smoothing, no texture, no
 * light and no angle, on a quiet zone of four modules. The codes come from qr-encode.ts.
 */

/** Rows of modules, true for dark. */
export type QrMatrix = readonly (readonly boolean[])[]

/** Free modules around the code, as the standard asks. */
export const QUIET = 4

export interface QrBox {
  x: number
  y: number
  /** The side of the whole plate, quiet zone included. */
  size: number
  module: number
}

/** The largest plate of whole-pixel modules inside a square of `max` pixels, centred on (cx, cy). */
export function qrBox(qr: QrMatrix, cx: number, cy: number, max: number): QrBox {
  const modules = qr.length + QUIET * 2
  const module = Math.max(1, Math.floor(max / modules))
  const size = module * modules
  return { x: Math.round(cx - size / 2), y: Math.round(cy - size / 2), size, module }
}

/** What drawing a code takes of a canvas. */
interface Squares {
  save(): void
  restore(): void
  globalAlpha: number
  fillStyle: unknown
  fillRect(x: number, y: number, w: number, h: number): void
}

/** Draws the plate and the code at device resolution. */
export function drawQr(ctx: Squares, qr: QrMatrix, box: QrBox, colors: { light: string; dark: string } = { light: '#ffffff', dark: '#000000' }): void {
  ctx.save()
  ctx.globalAlpha = 1
  ctx.fillStyle = colors.light
  ctx.fillRect(box.x, box.y, box.size, box.size)
  ctx.fillStyle = colors.dark
  qr.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x]) ctx.fillRect(box.x + (x + QUIET) * box.module, box.y + (y + QUIET) * box.module, box.module, box.module)
    }
  })
  ctx.restore()
}
