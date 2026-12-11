/**
 * The Host's cut pad on the control page: 180 x 230 virtual pixels (360 x 460 on a 360 px wide
 * phone), the round's cake on its plate, the knife, the clock and the Confirm button. The same two
 * steps as the phone (common/aim-pad.ts): drag to aim, let go, Confirm.
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { preparedCake } from '../common/cakes.ts'
import { type Pen, fill, text } from '../common/stage-draw.ts'
import { type StageLayout, drawCutLine, drawKnife, drawPlate, drawTouchMarker, knifeRestY } from '../half-baked/scene.ts'
import type { ScaleChoice } from '../profile/pixel-stage.ts'
import { drawGrid } from '../profile/sprites/bank.ts'
import type { PadScreen } from './view.ts'

export const PAD_W = 180
export const PAD_H = 230
const CX = PAD_W / 2

export const PAD_LAYOUT: StageLayout = { width: PAD_W, height: PAD_H, cakeCenter: { x: 90, y: 118 }, pivot: { x: 90, y: 400 } }
export const PAD_CONFIRM = { x: 20, y: 198, w: 140, h: 28 } as const
/** Touches at or below this row never aim. */
export const PAD_AIM_BOTTOM = 192
const CLOCK_Y = 184

export interface PadDraw {
  screen: PadScreen
  cakeSeed: number
  knife: number | null
  touchY: number | null
  timeLeft: number
  duration: number
  pressing: boolean
}

export function renderPad(pen: Pen, d: PadDraw): void {
  fill(pen, 0, 0, PAD_W, PAD_H, 'stage')
  text(pen, d.screen.headline, CX, 2, { align: 'center', scale: 2, color: 'primary' })
  const p = preparedCake(d.cakeSeed, PAD_LAYOUT)
  drawPlate(pen.ctx, p, pen.palette, true)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  if (d.knife !== null) drawKnife(pen.ctx, p.origin.x + d.knife, knifeRestY(p), pen.palette)
  // The clock.
  const w = 124
  const x = CX - 70
  fill(pen, x - 1, CLOCK_Y - 1, w + 2, 6, 'outline')
  fill(pen, x, CLOCK_Y, w, 4, 'bg')
  const share = d.duration > 0 ? Math.max(0, Math.min(1, d.timeLeft / d.duration)) : 0
  const color: ColorName = d.timeLeft <= 5000 ? 'danger' : 'primary'
  fill(pen, x, CLOCK_Y, Math.round(w * share), 4, color)
  text(pen, `${Math.ceil(d.timeLeft / 1000)}`, x + w + 14, CLOCK_Y - 7, { align: 'right', color: d.timeLeft <= 5000 ? 'danger' : 'text' })
  if (d.screen.confirm) {
    const b = PAD_CONFIRM
    const dy = d.pressing ? 2 : 0
    if (!d.pressing) fill(pen, b.x + 2, b.y + 2, b.w, b.h, 'outline')
    fill(pen, b.x, b.y + dy, b.w, b.h, 'outline')
    fill(pen, b.x + 1, b.y + 1 + dy, b.w - 2, b.h - 2, 'success')
    text(pen, 'Confirm cut', CX, b.y + dy + 5, { align: 'center', color: 'on-success', halo: null })
  }
}

export function insidePadConfirm(vx: number, vy: number): boolean {
  const b = PAD_CONFIRM
  return vx >= b.x && vx < b.x + b.w && vy >= b.y && vy < b.y + b.h + 2
}

export function padOverlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, d: PadDraw, palette: Pen['palette']): void {
  if (d.knife === null) return
  const p = preparedCake(d.cakeSeed, PAD_LAYOUT)
  drawCutLine(ctx, p, d.knife, choice.deviceScale, palette)
  if (d.touchY !== null) drawTouchMarker(ctx, p, d.knife, d.touchY, choice.deviceScale, palette)
}
