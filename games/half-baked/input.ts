/**
 * Half Baked's input: aim and confirm one cut on the round's cake (aim-pad.ts: drag to aim, let go,
 * tap Confirm). The same cut on three surfaces: the phone (180 x 320, the whole screen), the Host's
 * pad on the control page (180 x 230) and solo play (the phone's layout without a clock).
 *
 * The cut counts as locked only after the server's acknowledgement; the foundation sends it and
 * says so through the context. At the phone's own visible zero the input stops taking a confirmation.
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { type Pen, fill, text } from '../../client/src/common/stage-draw.ts'
import type { InputContext, InputHandle } from '../../client/src/kit/contract.ts'
import { PixelStage, type ScaleChoice } from '../../client/src/profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../../client/src/profile/pixel-text.ts'
import { drawGrid } from '../../client/src/profile/sprites/bank.ts'
import { currentFont, currentPalette } from '../../client/src/profile/theme.ts'
import { AimPad } from './aim-pad.ts'
import { boundaryAt, preparedCake } from './cakes.ts'
import { type InputScreen, inputScreen, padScreen } from './phone-view.ts'
import { type StageLayout, drawCutLine, drawKnife, drawPlate, drawTouchMarker, knifeRestY } from './scene.ts'
import type { CutView, HalfBakedTask } from './view.ts'

/* ---------- The phone and solo: 180 x 320 ---------- */

export const PHONE_W = 180
export const PHONE_H = 320
const CX = PHONE_W / 2
const HEAD_LINE = 36 // 2x line height of Jersey 10

/** Aiming: the cake on its plate under a two-line headline. */
export const CUT_LAYOUT: StageLayout = { width: PHONE_W, height: PHONE_H, cakeCenter: { x: 90, y: 150 }, pivot: { x: 90, y: 400 } }
/** The Confirm button, in virtual pixels. */
export const CONFIRM = { x: 20, y: 270, w: 140, h: 36 } as const
/** Touches above this row aim the knife. */
export const AIM_AREA_BOTTOM = 230

export function insideConfirm(vx: number, vy: number): boolean {
  return vx >= CONFIRM.x && vx < CONFIRM.x + CONFIRM.w && vy >= CONFIRM.y && vy < CONFIRM.y + CONFIRM.h + 2
}

/* ---------- The Host's pad: 180 x 230 ---------- */

export const PAD_W = 180
export const PAD_H = 230
export const PAD_LAYOUT: StageLayout = { width: PAD_W, height: PAD_H, cakeCenter: { x: 90, y: 118 }, pivot: { x: 90, y: 400 } }
export const PAD_CONFIRM = { x: 20, y: 198, w: 140, h: 28 } as const
/** Touches at or below this row never aim. */
export const PAD_AIM_BOTTOM = 192
const PAD_CLOCK_Y = 184

export function insidePadConfirm(vx: number, vy: number): boolean {
  const b = PAD_CONFIRM
  return vx >= b.x && vx < b.x + b.w && vy >= b.y && vy < b.y + b.h + 2
}

interface Draw {
  screen: InputScreen
  cakeSeed: number
  /** The knife's boundary: the aim, the pending or the locked cut. */
  knife: number | null
  touchY: number | null
  timeLeft: number | null
  duration: number
  pressing: boolean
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

function confirmButton(pen: Pen, b: { x: number; y: number; w: number; h: number }, pressed: boolean, textTop: number): void {
  const dy = pressed ? 2 : 0
  if (!pressed) fill(pen, b.x + 2, b.y + 2, b.w, b.h, 'outline')
  fill(pen, b.x, b.y + dy, b.w, b.h, 'outline')
  fill(pen, b.x + 1, b.y + 1 + dy, b.w - 2, b.h - 2, 'success')
  text(pen, 'Confirm cut', CX, b.y + dy + textTop, { align: 'center', color: 'on-success', halo: null })
}

export function renderPhoneInput(pen: Pen, d: Draw): void {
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
  const p = preparedCake(d.cakeSeed, CUT_LAYOUT)
  drawPlate(pen.ctx, p, pen.palette, true)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  if (d.knife !== null) drawKnife(pen.ctx, p.origin.x + d.knife, knifeRestY(p), pen.palette)
  let below = p.plateAt.y + p.plate.height + 4
  if (s.clock && d.timeLeft !== null) {
    timeBar(pen, below, d.timeLeft, d.duration)
    below += 14
  }
  s.lines.forEach((l, i) => {
    below = text(pen, l, CX, below, { align: 'center', color: i === 0 ? 'text' : 'text-muted' })
  })
  if (s.confirm) confirmButton(pen, CONFIRM, d.pressing, 9)
}

export function renderPadInput(pen: Pen, d: Draw): void {
  fill(pen, 0, 0, PAD_W, PAD_H, 'stage')
  text(pen, d.screen.headline.join(' '), CX, 2, { align: 'center', scale: 2, color: 'primary' })
  const p = preparedCake(d.cakeSeed, PAD_LAYOUT)
  drawPlate(pen.ctx, p, pen.palette, true)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  if (d.knife !== null) drawKnife(pen.ctx, p.origin.x + d.knife, knifeRestY(p), pen.palette)
  if (d.timeLeft !== null) {
    const w = 124
    const x = CX - 70
    fill(pen, x - 1, PAD_CLOCK_Y - 1, w + 2, 6, 'outline')
    fill(pen, x, PAD_CLOCK_Y, w, 4, 'bg')
    const share = d.duration > 0 ? Math.max(0, Math.min(1, d.timeLeft / d.duration)) : 0
    const color: ColorName = d.timeLeft <= 5000 ? 'danger' : 'primary'
    fill(pen, x, PAD_CLOCK_Y, Math.round(w * share), 4, color)
    text(pen, `${Math.ceil(d.timeLeft / 1000)}`, x + w + 14, PAD_CLOCK_Y - 7, { align: 'right', color: d.timeLeft <= 5000 ? 'danger' : 'text' })
  }
  if (d.screen.confirm) confirmButton(pen, PAD_CONFIRM, d.pressing, 5)
}

function overlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, d: Draw, layout: StageLayout, palette: Pen['palette']): void {
  if (d.knife === null) return
  const p = preparedCake(d.cakeSeed, layout)
  drawCutLine(ctx, p, d.knife, choice.deviceScale, palette)
  if (d.touchY !== null) drawTouchMarker(ctx, p, d.knife, d.touchY, choice.deviceScale, palette)
}

export function mountInput(host: HTMLElement, ctx: InputContext): InputHandle {
  const pad = ctx.surface === 'pad'
  const W = pad ? PAD_W : PHONE_W
  const H = pad ? PAD_H : PHONE_H
  const layout = pad ? PAD_LAYOUT : CUT_LAYOUT
  const cakeSeed = (ctx.task as HalfBakedTask).cakeSeed
  const stage = new PixelStage(host, {
    width: W,
    height: H,
    ...(pad ? { mode: { kind: 'fit' as const, maxCssScale: 3 } } : { maxHeight: () => window.innerHeight - (ctx.surface === 'solo' ? 72 : 0) }),
    className: pad ? 'control__pad-canvas' : 'phone__canvas',
    onFit: () => draw(),
  })
  stage.canvas.tabIndex = 0
  stage.canvas.setAttribute(
    pad ? 'aria-label' : 'aria-describedby',
    pad ? 'Your cut: drag to aim, let go, then Confirm. Keyboard: arrows aim, Enter places, Enter again confirms.' : 'live',
  )

  const timeUp = (): boolean => {
    const left = ctx.timeLeft()
    return left !== null && left <= 0
  }
  const screen = (): InputScreen => {
    if (pad) {
      const p = padScreen({ lock: ctx.lockState(), aimed: aim.aimed, timeUp: timeUp() })
      return { headline: [p.headline], lines: [], interactive: p.interactive, confirm: p.confirm, cue: false, clock: true }
    }
    return inputScreen(
      { lock: ctx.lockState(), aimed: aim.aimed, cue: ctx.cue() && !aim.aimed, timeUp: timeUp(), notes: ctx.notes(), untimed: ctx.timeLeft() === null },
      ctx.intro,
    )
  }
  const knife = (): number | null => {
    const lock = ctx.lockState()
    const locked = ctx.locked() as Pick<CutView, 'position'> | null
    if (lock === 'locked' && locked) return locked.position
    if (lock === 'sending' || lock === 'locked') return sent
    return timeUp() ? null : aim.aim
  }
  let sent: number | null = null

  const aim = new AimPad(stage, {
    boundary: (vx) => boundaryAt(preparedCake(cakeSeed, layout), vx),
    cakeWidth: () => preparedCake(cakeSeed, layout).cake.width,
    canAim: () => screen().interactive && ctx.lockState() === 'none',
    confirmShown: () => screen().confirm,
    insideConfirm: pad ? insidePadConfirm : insideConfirm,
    aimAreaBottom: pad ? PAD_AIM_BOTTOM : AIM_AREA_BOTTOM,
    confirm(position) {
      if (timeUp() || ctx.lockState() !== 'none') return
      sent = position
      ctx.lock({ position })
    },
    redraw: () => draw(),
  })

  let said = ''
  function draw(): void {
    const s = screen()
    const d: Draw = { screen: s, cakeSeed, knife: knife(), touchY: aim.touchY, timeLeft: ctx.timeLeft(), duration: ctx.durationMs, pressing: aim.pressing }
    const pen: Pen = { ctx: stage.ctx, palette: currentPalette(), font: currentFont() }
    stage.ctx.clearRect(0, 0, W, H)
    if (pad) renderPadInput(pen, d)
    else renderPhoneInput(pen, d)
    stage.overlay = (c, choice) => overlay(c, choice, d, layout, pen.palette)
    stage.present()
    const words = [...s.headline, ...s.lines].join(' ')
    if (words !== said) {
      said = words
      ctx.say(words)
    }
  }
  redrawWhenFontsLoad(() => draw())
  draw()
  return {
    update: () => draw(),
    destroy: () => stage.destroy(),
  }
}
