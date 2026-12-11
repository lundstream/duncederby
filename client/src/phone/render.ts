/**
 * The phone stage: 180 x 320, portrait, touch first. The headline (the largest text, 2x) says what
 * to do or what just happened; everything else is 1x. The clock is a bar, not a number, so it never
 * competes with the headline.
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { preparedCake } from '../common/cakes.ts'
import { type Pen, arrow, boundaryMark, fill, stamp, text } from '../common/stage-draw.ts'
import { type StageLayout, drawCutLine, drawKnife, drawPlate, drawTouchMarker, knifeRestY } from '../half-baked/scene.ts'
import type { ScaleChoice } from '../profile/pixel-stage.ts'
import { drawGrid, drawSprite, sprite } from '../profile/sprites/bank.ts'
import type { PhoneScreen } from './view.ts'

export const PHONE_W = 180
export const PHONE_H = 320
const CX = PHONE_W / 2
const HEAD_LINE = 36 // 2x line height of Jersey 10

/** Aiming: the cake on its plate under a two-line headline. */
export const CUT_LAYOUT: StageLayout = { width: PHONE_W, height: PHONE_H, cakeCenter: { x: 90, y: 150 }, pivot: { x: 90, y: 400 } }
/** A settled reveal: the cake alone, under the headline, with the result lines below it. */
export const LINES_LAYOUT: StageLayout = { width: PHONE_W, height: PHONE_H, cakeCenter: { x: 90, y: 128 }, pivot: { x: 90, y: 400 } }

/** The Confirm button, in virtual pixels. */
export const CONFIRM = { x: 20, y: 270, w: 140, h: 36 } as const
/** Touches above this row aim the knife. */
export const AIM_AREA_BOTTOM = 230

export interface PhoneDraw {
  screen: PhoneScreen
  cakeSeed: number | null
  /** The knife's boundary: the aim, the pending or the locked cut. */
  knife: number | null
  /** While a finger is down: its row, for the touch marker. */
  touchY: number | null
  timeLeft: number
  duration: number
  /** Confirm is pressed down (drawn pressed). */
  pressing: boolean
}

export function renderPhone(pen: Pen, d: PhoneDraw): void {
  fill(pen, 0, 0, PHONE_W, PHONE_H, 'stage')
  const s = d.screen
  let y = 4
  // The start cue: the headline on a bright band across the top, so the start is unmistakable.
  if (s.cue) {
    fill(pen, 0, 0, PHONE_W, 4 + s.headline.length * HEAD_LINE, 'primary')
    fill(pen, 0, 4 + s.headline.length * HEAD_LINE, PHONE_W, 1, 'outline')
  }
  for (const line of s.headline) {
    text(pen, line, CX, y, s.cue ? { align: 'center', scale: 2, color: 'on-primary', halo: null } : { align: 'center', scale: 2, color: 'primary' })
    y += HEAD_LINE
  }
  const sc = s.scene
  if (sc.kind === 'text') {
    if (sc.logo) {
      drawSprite(pen.ctx, 'logo-wordmark', CX - 41, y + 10, pen.palette, 2)
      y += 10 + 78 + 10
    }
    lines(pen, s.lines, y + 8)
    return
  }
  if (sc.kind === 'cap') {
    const cap = sprite('dunce-cap-32')
    drawSprite(pen.ctx, 'dunce-cap-32', CX - Math.floor((cap.width * 3) / 2), y, pen.palette, 3)
    lines(pen, s.lines, y + cap.height * 3 + 6)
    return
  }
  if (sc.kind === 'cut') {
    if (d.cakeSeed === null) return
    const p = preparedCake(d.cakeSeed, CUT_LAYOUT)
    drawPlate(pen.ctx, p, pen.palette, true)
    drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
    if (d.knife !== null) drawKnife(pen.ctx, p.origin.x + d.knife, knifeRestY(p), pen.palette)
    let below = p.plateAt.y + p.plate.height + 4
    if (s.clock) {
      timeBar(pen, below, d.timeLeft, d.duration)
      below += 14
    }
    lines(pen, s.lines, below)
    if (s.confirm) confirmButton(pen, d.pressing)
    return
  }
  // A settled reveal.
  const p = preparedCake(sc.cakeSeed, LINES_LAYOUT)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  for (const l of sc.others ?? []) arrow(pen, p.origin.x + l.position, p.origin.y - 4, l.advanced ? 'success' : 'secondary')
  if (sc.you) arrow(pen, p.origin.x + sc.you.position, p.origin.y - 4, 'secondary')
  if (sc.host) arrow(pen, p.origin.x + sc.host.position, p.origin.y - 10, 'primary')
  const end = lines(pen, s.lines, p.origin.y + p.cake.height + 8)
  if (s.stamp) stamp(pen, ['Saved by', 'streamer privilege'], CX, Math.min(end + 4, PHONE_H - 38))
}

/** Lines of 1x text, centered; the first in the text color, the rest muted. Returns the y below them. */
function lines(pen: Pen, list: readonly string[], top: number): number {
  let y = top
  list.forEach((l, i) => {
    y = text(pen, l, CX, y, { align: 'center', color: i === 0 ? 'text' : 'text-muted' })
  })
  return y
}

/** The phone's own countdown: a bar that empties and the seconds left; red for the last five seconds. */
function timeBar(pen: Pen, top: number, left: number, total: number): void {
  const w = 124
  const x = CX - 70
  fill(pen, x - 1, top - 1, w + 2, 6, 'outline')
  fill(pen, x, top, w, 4, 'bg')
  const share = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0
  const color: ColorName = left <= 5000 ? 'danger' : 'primary'
  fill(pen, x, top, Math.round(w * share), 4, color)
  const secs = Math.ceil(left / 1000)
  text(pen, `${secs}`, x + w + 14, top - 7, { align: 'right', color: left <= 5000 ? 'danger' : 'text' })
}

function confirmButton(pen: Pen, pressed: boolean): void {
  const b = CONFIRM
  const dy = pressed ? 2 : 0
  if (!pressed) fill(pen, b.x + 2, b.y + 2, b.w, b.h, 'outline')
  fill(pen, b.x, b.y + dy, b.w, b.h, 'outline')
  fill(pen, b.x + 1, b.y + 1 + dy, b.w - 2, b.h - 2, 'success')
  text(pen, 'Confirm cut', CX, b.y + dy + 9, { align: 'center', color: 'on-success', halo: null })
}

export function insideConfirm(vx: number, vy: number): boolean {
  return vx >= CONFIRM.x && vx < CONFIRM.x + CONFIRM.w && vy >= CONFIRM.y && vy < CONFIRM.y + CONFIRM.h + 2
}

/** Cut lines at device resolution: the knife's line while aiming, the result lines at a reveal. */
export function phoneOverlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, d: PhoneDraw, palette: Pen['palette']): void {
  const k = choice.deviceScale
  const sc = d.screen.scene
  if (sc.kind === 'cut' && d.cakeSeed !== null && d.knife !== null) {
    const p = preparedCake(d.cakeSeed, CUT_LAYOUT)
    drawCutLine(ctx, p, d.knife, k, palette)
    if (d.touchY !== null) drawTouchMarker(ctx, p, d.knife, d.touchY, k, palette)
    return
  }
  if (sc.kind === 'lines') {
    const p = preparedCake(sc.cakeSeed, LINES_LAYOUT)
    const top = p.origin.y - 3
    const bottom = p.origin.y + p.cake.height + 3
    for (const l of sc.others ?? []) boundaryMark(ctx, palette, p.origin.x + l.position, top, bottom, k, l.advanced ? 'success' : 'secondary')
    if (sc.you) boundaryMark(ctx, palette, p.origin.x + sc.you.position, top, bottom, k, 'secondary', 2)
    if (sc.host) boundaryMark(ctx, palette, p.origin.x + sc.host.position, top - 6, bottom, k, 'primary', 2)
  }
}
