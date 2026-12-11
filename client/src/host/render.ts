/**
 * The host screen: a 320 x 180 stage meant to be captured in a stream. Every state is readable in
 * a 320 x 180 thumbnail: the words that matter are drawn at 2x or larger.
 *
 * Layout: a left column (the Host and the round), the cake in the middle, a right column (Chat, the
 * clock, the Judge). Lines that mark column boundaries (cuts) are drawn by `overlay` at device
 * resolution after the virtual frame is scaled.
 */
import { tieLine, roundTitle, type CutView, type Snapshot } from '@duncederby/shared/protocol.ts'
import { resolveColor } from '@duncederby/shared/profile/palettes.ts'
import { drawCastFigure } from '../common/cast-draw.ts'
import { preparedCake } from '../common/cakes.ts'
import type { CutSender } from '../common/net.ts'
import { type Pen, arrow, boundaryMark, fill, fitScale, label, splitShort, splitText, stamp, text } from '../common/stage-draw.ts'
import { type PreparedCake, type StageLayout, drawCutLine, drawKnife, drawPlate, knifeRestY } from '../half-baked/scene.ts'
import type { ScaleChoice } from '../profile/pixel-stage.ts'
import { drawGrid, drawSprite } from '../profile/sprites/bank.ts'

export const HOST_W = 320
export const HOST_H = 180
/** Feet of the figures stand on this row; the floor starts below it. */
export const FLOOR_Y = 172
// Columns: left 0..100 (the Host), right 220..320 (Chat, the Judge); the cake (at most 112 px wide) between.
const LEFT_X = 50 // center of the left column
const RIGHT_X = 270 // center of the right column
const COLUMN_W = 98

/** While cutting: the cake on its plate in the middle. */
export const ROUND_LAYOUT: StageLayout = { width: HOST_W, height: HOST_H, cakeCenter: { x: 160, y: 100 }, pivot: { x: 160, y: 200 } }
/** At a reveal: the cake alone, under the headline, with room for the spread above and the tie below. */
export const REVEAL_LAYOUT: StageLayout = { width: HOST_W, height: HOST_H, cakeCenter: { x: 160, y: 94 }, pivot: { x: 160, y: 200 } }

export interface HostView {
  snap: Snapshot
  /** Milliseconds left on the clock. */
  timeLeft: number
  /** The boundary under the mouse while the Host aims, or null. */
  aim: number | null
  cut: CutSender
  chatCut: number
  chatTotal: number
  /** e.g. "duncederby.example.com/BCDF" */
  joinAddress: string
}

export function renderHost(pen: Pen, v: HostView): void {
  fill(pen, 0, 0, HOST_W, HOST_H, 'stage')
  fill(pen, 0, FLOOR_Y, HOST_W, HOST_H - FLOOR_Y, 'bg')
  fill(pen, 0, FLOOR_Y, HOST_W, 1, 'outline')
  const s = v.snap
  switch (s.phase) {
    case 'lobby':
      lobby(pen, v)
      break
    case 'round-open':
    case 'final-open':
    case 'round-closed':
    case 'final-closed':
      round(pen, v)
      break
    case 'revealed':
      reveal(pen, v)
      break
    case 'finished':
      finalReveal(pen, v)
      break
  }
}

/* ---------- Lobby ---------- */

function lobby(pen: Pen, v: HostView): void {
  drawSprite(pen.ctx, 'logo-wordmark', LEFT_X - 41, 14, pen.palette, 2)
  text(pen, 'Half Baked', LEFT_X, 104, { align: 'center', color: 'primary' })
  text(pen, 'Cut it 50/50', LEFT_X, 122, { align: 'center', color: 'text-muted' })

  const cx = 212
  const maxW = 196
  text(pen, 'Join on your phone', cx, 6, { align: 'center', scale: 1 })
  const addrScale = fitScale(pen, v.joinAddress, maxW, [2, 1])
  text(pen, v.joinAddress, cx, 26, { align: 'center', scale: addrScale, color: 'primary' })
  text(pen, 'Room code', cx, 66, { align: 'center', color: 'text-muted' })
  label(pen, v.snap.room, cx, 86, { scale: 3, fill: 'primary', ink: 'on-primary', padX: 8, padY: 6 })
  const n = v.snap.viewersJoined
  text(pen, `${n} joined`, cx, 136, { align: 'center', scale: 2, color: n > 0 ? 'success' : 'text-muted' })
}

/* ---------- A round (open or closed) ---------- */

function round(pen: Pen, v: HostView): void {
  const r = v.snap.game?.round
  if (!r) return
  const p = preparedCake(r.cakeSeed, ROUND_LAYOUT)
  const final = r.kind === 'final'

  // Title and what is at stake.
  text(pen, roundTitle(r), 6, 2, { scale: 2, color: 'primary' })
  const sub = final ? 'Host vs Challenger' : r.replay ? 'New cake' : `${r.places} advance`
  text(pen, sub, 6, 38, { color: 'text' })

  // The cake on its plate, and the Host's knife.
  drawPlate(pen.ctx, p, pen.palette, true)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  const knifeAt = hostKnife(v)
  if (knifeAt !== null) drawKnife(pen.ctx, p.origin.x + knifeAt, knifeRestY(p), pen.palette)

  // The clock, or that the cuts are in.
  if (r.open) {
    const secs = Math.ceil(v.timeLeft / 1000)
    text(pen, String(secs), HOST_W - 8, 0, { scale: 3, align: 'right', color: secs <= 5 ? 'danger' : 'text' })
  } else {
    text(pen, 'Cuts are in', HOST_W - 6, 6, { align: 'right', color: 'primary' })
    text(pen, 'Reveal next', HOST_W - 6, 24, { align: 'right', color: 'text-muted' })
  }

  // The Host's status above the Host.
  const hostLine = hostStatus(v)
  text(pen, 'Host', LEFT_X, 88, { align: 'center', color: 'primary' })
  text(pen, hostLine, LEFT_X, 104, { align: 'center', color: hostLine === 'Missed' ? 'danger' : 'text' })
  drawCastFigure(pen, 'host', LEFT_X, FLOOR_Y)

  // Chat's counter, or the Challenger's status in the final.
  if (final) {
    text(pen, 'Challenger', RIGHT_X, 88, { align: 'center', color: 'secondary' })
    const done = v.chatCut > 0
    text(pen, done ? 'Locked in' : r.open ? 'Cutting' : 'Missed', RIGHT_X, 104, { align: 'center', color: done ? 'success' : r.open ? 'text' : 'danger' })
    drawCastFigure(pen, 'chat', RIGHT_X, FLOOR_Y)
  } else {
    text(pen, 'Chat', RIGHT_X, 100, { align: 'center', color: 'secondary' })
    const count = `${v.chatCut} / ${v.chatTotal}`
    text(pen, count, RIGHT_X, 118, { align: 'center', scale: fitScale(pen, count, 88, [2, 1]) })
    text(pen, 'cut', RIGHT_X, 152, { align: 'center', color: 'text-muted' })
  }
}

/** Where the Host's knife is: the locked or sending cut, else the aim. */
function hostKnife(v: HostView): number | null {
  if (v.cut.state === 'locked' || v.cut.state === 'sending') return v.cut.position
  const r = v.snap.game?.round
  return r?.open ? v.aim : null
}

function hostStatus(v: HostView): string {
  const r = v.snap.game?.round
  if (v.cut.state === 'locked') return 'Locked in'
  if (v.cut.state === 'sending') return 'Sending'
  if (!r?.open) return 'Missed'
  return 'Aiming'
}

/* ---------- Reveal of a qualifying round ---------- */

function reveal(pen: Pen, v: HostView): void {
  const rv = v.snap.game?.reveal
  if (!rv) return
  text(pen, roundTitle({ kind: 'qualifying', number: rv.number }), LEFT_X, 28, { align: 'center', color: 'text-muted' })
  const headline = rv.replay ? 'Nobody cut · new cake' : rv.next === 'final' ? 'Challenger found' : `${rv.advancing} advance`
  text(pen, headline, 160, 0, { align: 'center', scale: fitScale(pen, headline, 300, [2, 1]), color: 'primary' })

  // The Host's result over the Host (who stands at the edge, to leave room for the stamp); the Judge on the right.
  hostResult(pen, rv.host, 46)
  drawCastFigure(pen, 'host', REVEAL_HOST_X, FLOOR_Y)
  drawCastFigure(pen, 'judge', RIGHT_X, FLOOR_Y)

  // Chat's side.
  text(pen, 'Chat', RIGHT_X, 46, { align: 'center', color: 'secondary' })
  if (rv.replay) {
    text(pen, 'Nobody is out', RIGHT_X, 64, { align: 'center' })
    return
  }
  text(pen, `${rv.eliminated} out`, RIGHT_X, 64, { align: 'center' })
  let y = 82
  if (rv.missedCount > 0) {
    text(pen, `${rv.missedCount} missed`, RIGHT_X, y, { align: 'center', color: 'text-muted' })
    y += 18
  }
  text(pen, `Best ${splitShortText(rv.best)}`, RIGHT_X, y, { align: 'center', color: 'text-muted' })

  const p = preparedCake(rv.cakeSeed, REVEAL_LAYOUT)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  if (rv.lines) {
    // A marker above every line; the advancing ones in green, the Host's in yellow (drawn last, on top).
    for (const l of rv.lines) arrow(pen, p.origin.x + l.position, p.origin.y - 4, l.advanced ? 'success' : 'secondary')
  }
  if (rv.host) arrow(pen, p.origin.x + rv.host.position, p.origin.y - (rv.lines ? 10 : 4), 'primary')

  // Below the cake: the tie at the line if there was one (two lines, clear of the stamp), otherwise
  // in the round that decides it, a label on the Challenger's line.
  const below = p.origin.y + p.cake.height + 6
  if (rv.tie) {
    const [count, method] = tieLine(rv.tie).split(' · ')
    text(pen, count ?? '', TIE_X, below, { align: 'center', color: 'accent' })
    text(pen, method ?? '', TIE_X, below + 14, { align: 'center', color: 'accent' })
  } else if (rv.lines && rv.next === 'final') {
    const ch = rv.lines.find((l) => l.advanced)
    if (ch) label(pen, 'Challenger', p.origin.x + ch.position, below, { fill: 'success', ink: 'on-success' })
  }

  if (rv.hostSaved) stamp(pen, ['Saved by', 'streamer', 'privilege'], STAMP_X, 118)
}

/** In a reveal the Host stands at the left edge, with the privilege stamp beside him. */
const REVEAL_HOST_X = 22
const STAMP_X = 72
/** The tie lines sit a little right of center, so they never run into the stamp. */
const TIE_X = 164

/** "Host" and the Host's split, centered over the left column. */
function hostResult(pen: Pen, cut: CutView | null, top: number): void {
  text(pen, 'Host', LEFT_X, top, { align: 'center', color: 'primary' })
  const s = splitText(cut)
  text(pen, s, LEFT_X, top + 18, { align: 'center', scale: fitScale(pen, s, COLUMN_W, [2, 1]), color: cut ? 'text' : 'danger' })
}

/** "32/68" or "Missed": short enough for a column. */
function splitShortText(cut: CutView | null): string {
  return splitShort(cut)
}

/* ---------- The final ---------- */

const FINAL_TEXT: Record<string, string> = {
  host: 'Host wins',
  challenger: 'Challenger wins',
  shared: 'Shared win',
}

const REASON_TEXT: Record<string, string> = {
  closer: 'Closer to 50/50',
  'tie-after-privilege': 'Exact tie · the Host was saved before',
  tie: 'Exact tie',
  'both-missed': 'Both missed',
  'host-missed': 'The Host missed',
  'challenger-missed': 'The Challenger missed',
}

function finalReveal(pen: Pen, v: HostView): void {
  const f = v.snap.game?.final
  if (!f) return
  text(pen, 'Final', LEFT_X, 28, { align: 'center', color: 'text-muted' })
  const result = FINAL_TEXT[f.winner] ?? ''
  text(pen, result, 160, 0, { align: 'center', scale: fitScale(pen, result, 300, [2, 1]), color: f.winner === 'shared' ? 'accent' : 'primary' })

  const p = preparedCake(f.cakeSeed, FINAL_LAYOUT)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  if (f.challenger) arrow(pen, p.origin.x + f.challenger.position, p.origin.y - 4, 'secondary')
  if (f.host) arrow(pen, p.origin.x + f.host.position, p.origin.y - (f.challenger && Math.abs(f.challenger.position - f.host.position) < 7 ? 10 : 4), 'primary')
  const reason = REASON_TEXT[f.reason] ?? ''
  text(pen, reason, 160, Math.min(p.origin.y + p.cake.height + 6, FLOOR_Y - 18), { align: 'center', color: 'text' })

  hostResult(pen, f.host, 46)
  drawCastFigure(pen, 'host', LEFT_X, FLOOR_Y, { cap: f.capOn === 'host' })

  text(pen, 'Challenger', RIGHT_X, 46, { align: 'center', color: 'secondary' })
  const cs = splitText(f.challenger)
  text(pen, cs, RIGHT_X, 64, { align: 'center', scale: fitScale(pen, cs, COLUMN_W, [2, 1]), color: f.challenger ? 'text' : 'danger' })
  drawCastFigure(pen, 'judge', JUDGE_FINAL_X, FLOOR_Y)
  drawCastFigure(pen, 'chat', CHALLENGER_X, FLOOR_Y, { cap: f.capOn === 'challenger' })
}

const CHALLENGER_X = 294
const JUDGE_FINAL_X = 246
/** The final's cake: in the middle, under the result, with the reason below it. */
export const FINAL_LAYOUT: StageLayout = { width: HOST_W, height: HOST_H, cakeCenter: { x: 160, y: 94 }, pivot: { x: 160, y: 200 } }

/* ---------- Device-resolution overlay: cut lines ---------- */

export function hostOverlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, v: HostView, palette: Pen['palette']): void {
  const k = choice.deviceScale
  const s = v.snap
  if (s.phase === 'round-open' || s.phase === 'final-open' || s.phase === 'round-closed' || s.phase === 'final-closed') {
    const r = s.game?.round
    if (!r) return
    const p = preparedCake(r.cakeSeed, ROUND_LAYOUT)
    const at = hostKnife(v)
    if (at !== null) drawCutLine(ctx, p, at, k, palette)
    return
  }
  if (s.phase === 'revealed') {
    const rv = s.game?.reveal
    if (!rv || rv.replay) return
    const p = preparedCake(rv.cakeSeed, REVEAL_LAYOUT)
    const top = p.origin.y - 3
    const bottom = p.origin.y + p.cake.height + 3
    if (rv.lines) {
      for (const l of rv.lines) if (!l.advanced) boundaryMark(ctx, palette, p.origin.x + l.position, top, bottom, k, 'secondary')
      for (const l of rv.lines) if (l.advanced) boundaryMark(ctx, palette, p.origin.x + l.position, top, bottom, k, 'success', 2)
    } else {
      spreadBars(ctx, palette, p, rv.spread, k)
    }
    if (rv.host) boundaryMark(ctx, palette, p.origin.x + rv.host.position, top - 6, bottom, k, 'primary', 2)
    return
  }
  if (s.phase === 'finished') {
    const f = s.game?.final
    if (!f) return
    const p = preparedCake(f.cakeSeed, FINAL_LAYOUT)
    const top = p.origin.y - 3
    const bottom = p.origin.y + p.cake.height + 3
    if (f.challenger) boundaryMark(ctx, palette, p.origin.x + f.challenger.position, top, bottom, k, 'secondary', 2)
    if (f.host) boundaryMark(ctx, palette, p.origin.x + f.host.position, top, bottom, k, 'primary', 2)
  }
}

/** How Chat's cuts are spread: one bar per column boundary above the cake, centered on it. */
function spreadBars(ctx: CanvasRenderingContext2D, palette: Pen['palette'], p: PreparedCake, spread: readonly number[], k: number): void {
  const max = Math.max(1, ...spread)
  const baseY = p.origin.y - 6
  // As tall as 22 px, but never into the headline (2x text, 36 px).
  const tallest = Math.max(6, Math.min(22, baseY - 38))
  ctx.fillStyle = resolveColor(palette, 'secondary')
  spread.forEach((count, position) => {
    if (!count) return
    const h = Math.max(1, Math.round((count / max) * tallest))
    const x = Math.round((p.origin.x + position - 0.5) * k)
    ctx.fillRect(x, (baseY - h) * k, k, h * k)
  })
  ctx.fillStyle = resolveColor(palette, 'outline')
  ctx.fillRect((p.origin.x - 1) * k, baseY * k, (p.cake.width + 2) * k, k)
}
