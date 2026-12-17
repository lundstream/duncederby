/**
 * The waiting TV and the party lobby on the 320 x 180 pixel stage: the fallback when the painted studio
 * cannot be shown (and with ?look=pixel). Words and figures are the profile's; the QR code alone is drawn
 * over them at device resolution in plain black and white, because it is for a camera to read.
 */
import { displayCodeText, type PartyLobby } from '@duncederby/shared/protocol.ts'
import { drawQr, qrBox, type QrMatrix } from '../common/qr.ts'
import { type Pen, fill, fitScale, label, text } from '../common/stage-draw.ts'
import type { ScaleChoice } from '../profile/pixel-stage.ts'
import { drawSprite } from '../profile/sprites/bank.ts'
import { lobbyWords, typedWay, WAITING, type WaitingView } from './party-start.ts'

const W = 320
const H = 180
const FLOOR_Y = 172

/** The square for a code, in virtual pixels: at 720p about 296 px with its quiet zone. */
const JOIN_AT = { cx: 46, cy: 70, size: 75 } as const
const SETUP_AT = { cx: 262, cy: 96, size: 75 } as const

function room(pen: Pen): void {
  fill(pen, 0, 0, W, H, 'stage')
  fill(pen, 0, FLOOR_Y, W, H - FLOOR_Y, 'bg')
  fill(pen, 0, FLOOR_Y, W, 1, 'outline')
}

export function renderWaiting(pen: Pen, v: WaitingView): void {
  room(pen)
  if (!v.code) {
    drawSprite(pen.ctx, 'logo-wordmark', W / 2 - 41, 10, pen.palette, 2)
    text(pen, WAITING.expired, W / 2, 96, { align: 'center', scale: 2, color: 'accent' })
    return
  }
  text(pen, WAITING.title, 8, 2, { scale: 2, color: 'primary' })
  text(pen, WAITING.scan, 8, 36)
  // The host's code has a colored frame and a label; the one for everyone has neither.
  fill(pen, SETUP_AT.cx - 43, SETUP_AT.cy - 43, 86, 86, 'accent')
  label(pen, 'Host', SETUP_AT.cx, SETUP_AT.cy + 46, { fill: 'accent', ink: 'on-accent' })
  const way = typedWay(v.origin)
  text(pen, way.open, 8, 54, { color: 'text-muted' })
  text(pen, way.address, 8, 67, { color: 'primary' })
  text(pen, way.enter, 8, 80, { color: 'text-muted' })
  label(pen, displayCodeText(v.code), 8, 97, { scale: 2, align: 'left', padX: 6, padY: 4 })
  // Two lines, clear of the host's label and of the page's button at the foot.
  const cut = WAITING.guests.indexOf(',') + 1
  text(pen, WAITING.guests.slice(0, cut), 8, 129)
  text(pen, WAITING.guests.slice(cut).trim(), 8, 141)
}

export function renderPartyLobby(pen: Pen, p: PartyLobby, roomCode: string, origin: string): void {
  room(pen)
  const w = lobbyWords(p, origin)
  text(pen, w.title, 8, 0, { scale: 2, color: 'primary' })
  if (w.full) text(pen, w.full, 8, 62, { color: 'accent' })
  else {
    text(pen, w.scan, JOIN_AT.cx, 108, { align: 'center' })
    text(pen, `${w.go} ${w.address}`, 96, 38, { scale: fitScale(pen, `${w.go} ${w.address}`, 218, [1]) })
    text(pen, w.enter, 96, 54, { color: 'text-muted' })
  }
  label(pen, roomCode, w.full ? 96 : 150, 50, { scale: 2, align: 'left', padX: 5, padY: 3 })
  text(pen, w.count, 96, 80, { color: 'success' })
  text(pen, w.pack, W - 6, 80, { align: 'right', color: 'text-muted' })
  w.roster.forEach((n, i) => {
    if (n) text(pen, n, 96 + (i % 2) * 112, 96 + Math.floor(i / 2) * 13)
  })
  text(pen, w.missing ? `${w.missing}. ${w.host}` : w.host, 8, 154, { color: w.missing ? 'primary' : 'text' })
}

/** The code over the pixel frame, at device resolution. */
export function pixelQr(ctx: CanvasRenderingContext2D, choice: ScaleChoice, qr: QrMatrix | null, which: 'join' | 'setup'): void {
  if (!qr) return
  const at = which === 'join' ? JOIN_AT : SETUP_AT
  const k = choice.deviceScale
  drawQr(ctx, qr, qrBox(qr, at.cx * k, at.cy * k, at.size * k))
}
