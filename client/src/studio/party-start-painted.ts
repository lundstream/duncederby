/**
 * The waiting TV and the party lobby on the painted studio's board (design units of 1920 x 1080, see
 * shot.ts). Everything stays right of the Presenter's hand and left of the gavel. The two codes cannot be
 * taken for one another: the host's is on the right, amber, framed and labelled; the one for everyone is
 * on the left, larger, plain black on a plain white plate with nothing over or under it.
 */
import { displayCodeText, type PartyLobby } from '@duncederby/shared/protocol.ts'
import { drawQr, qrBox, type QrMatrix } from '../common/qr.ts'
import { backing, chalk, chalkWidth, chip, fitLabel, fitSize, STUDIO_INK } from '../kit/painted.ts'
import { lobbyWords, typedWay, WAITING, type WaitingView } from '../stage/party-start.ts'

type Ctx = CanvasRenderingContext2D
type Logo = { image: HTMLImageElement }

const LEFT = 424
const RIGHT = 1532

/** The gavel's left edge, under the Judge's face: names stay clear of it. */
const GAVEL = 1436

/** The join code's plate: 460 design units is 307 px at 720p before it is cut to whole modules. */
const JOIN = { x: LEFT, y: 250, size: 460 } as const
const SETUP = { cx: 1226, cy: 520, size: 392 } as const
const AMBER = { light: '#ffd27a', dark: '#1a0d02', frame: '#c4541a' } as const

/** The brand, small, at the start of a heading; returns where the heading may begin. */
function brand(ctx: Ctx, logo: Logo, u: number): number {
  const w = 158 * u
  ctx.drawImage(logo.image, (LEFT - 6) * u, 138 * u, w, (w * logo.image.naturalHeight) / logo.image.naturalWidth)
  return (LEFT - 6) * u + w + 26 * u
}

/** Words on the stage floor, on their own dark plate. */
function floor(ctx: Ctx, u: number, lines: ReadonlyArray<{ text: string; color: string; size: number }>): void {
  const cx = 910 * u
  const sized = lines.map((l) => ({ ...l, size: fitSize(ctx, l.text, l.size * u, 960 * u) }))
  const w = Math.max(...sized.map((l) => chalkWidth(ctx, l.text, l.size))) + 60 * u
  const step = (i: number): number => sized.slice(0, i).reduce((n, l) => n + l.size * 1.02, 0)
  backing(ctx, cx - w / 2, 826 * u, w, step(sized.length) + 18 * u, 12 * u)
  sized.forEach((l, i) => chalk(ctx, l.text, cx, 832 * u + step(i), l.size, { align: 'center', color: l.color }))
}

export function paintWaiting(ctx: Ctx, u: number, v: WaitingView, logo: Logo): void {
  if (!v.code) {
    const w = 430 * u
    ctx.drawImage(logo.image, 960 * u - w / 2, 190 * u, w, (w * logo.image.naturalHeight) / logo.image.naturalWidth)
    chalk(ctx, WAITING.expired, 960 * u, 560 * u, 110 * u, { align: 'center', color: STUDIO_INK.warm })
    return
  }
  const x = brand(ctx, logo, u)
  chalk(ctx, WAITING.title, x, 144 * u, 100 * u, { color: STUDIO_INK.warm })
  chalk(ctx, WAITING.scan, LEFT * u, 254 * u, fitSize(ctx, WAITING.scan, 62 * u, 960 * u))
  const way = typedWay(v.origin)
  chalk(ctx, way.open, LEFT * u, 366 * u, 54 * u, { color: STUDIO_INK.chalkMuted })
  chalk(ctx, way.address, LEFT * u, 420 * u, fitSize(ctx, way.address, 66 * u, 590 * u, 34 * u))
  chalk(ctx, way.enter, LEFT * u, 500 * u, 54 * u, { color: STUDIO_INK.chalkMuted })
  const digits = displayCodeText(v.code)
  chip(ctx, digits, LEFT * u + chalkWidth(ctx, digits, 150 * u) / 2 + 30 * u, 644 * u, 150 * u, { padX: 30 * u })
  if (v.qr) {
    const box = qrBox(v.qr, SETUP.cx * u, SETUP.cy * u, SETUP.size * u)
    const f = 14 * u
    ctx.save()
    ctx.fillStyle = AMBER.frame
    ctx.beginPath()
    ctx.roundRect(box.x - f, box.y - f, box.size + f * 2, box.size + f * 2 + 62 * u, 14 * u)
    ctx.fill()
    ctx.restore()
    drawQr(ctx, v.qr, box, AMBER)
    chalk(ctx, 'HOST', SETUP.cx * u, box.y + box.size + 10 * u, 62 * u, { align: 'center' })
  }
  floor(ctx, u, [{ text: WAITING.guests, color: STUDIO_INK.chalk, size: 58 }])
}

export function paintPartyLobby(ctx: Ctx, u: number, p: PartyLobby, room: string, origin: string, qr: QrMatrix | null, logo: Logo): void {
  const w = lobbyWords(p, origin)
  chalk(ctx, w.title, brand(ctx, logo, u), 146 * u, 96 * u, { color: STUDIO_INK.warm })

  const cx = (JOIN.x + JOIN.size / 2) * u
  if (w.full) {
    const size = fitSize(ctx, w.full, 84 * u, JOIN.size * u)
    chalk(ctx, w.full, cx, 440 * u, size, { align: 'center', color: STUDIO_INK.success })
  } else {
    // Nothing is drawn until the code is there: an empty white plate would invite people to scan it.
    if (qr) drawQr(ctx, qr, qrBox(qr, cx, (JOIN.y + JOIN.size / 2) * u, JOIN.size * u))
    chalk(ctx, w.scan, cx, 722 * u, 64 * u, { align: 'center' })
  }

  const x = 930 * u
  const right = RIGHT * u
  if (w.full) {
    chalk(ctx, 'Room', x, 288 * u, 56 * u, { color: STUDIO_INK.chalkMuted })
    chip(ctx, room, x + 290 * u, 318 * u, 110 * u, { padX: 24 * u })
  } else {
    const line = `${w.go} ${w.address}`
    chalk(ctx, line, x, 252 * u, fitSize(ctx, line, 56 * u, right - x, 30 * u))
    chalk(ctx, w.enter, x, 332 * u, 56 * u)
    chip(ctx, room, x + chalkWidth(ctx, w.enter, 56 * u) + 190 * u, 362 * u, 118 * u, { padX: 24 * u })
  }
  chalk(ctx, w.pack, right, 166 * u, fitSize(ctx, w.pack, 54 * u, 430 * u), { align: 'right', color: STUDIO_INK.chalkMuted })
  chalk(ctx, w.count, x, 438 * u, 60 * u, { color: STUDIO_INK.success })
  // Two columns of four, filled by seat: whoever has a place keeps it.
  const col = ((GAVEL - 930) / 2) * u
  w.roster.forEach((name, i) => {
    if (!name) return
    const size = fitSize(ctx, name, 54 * u, col - 14 * u, 34 * u)
    const y = (518 + Math.floor(i / 2) * 58) * u + (54 * u - size) / 2
    chalk(ctx, fitLabel(ctx, name, size, col - 14 * u), x + (i % 2) * col, y, size)
  })
  floor(ctx, u, [
    ...(w.missing ? [{ text: w.missing, color: STUDIO_INK.warm, size: 64 }] : []),
    { text: w.host, color: STUDIO_INK.chalk, size: w.missing ? 48 : 60 },
  ])
}
