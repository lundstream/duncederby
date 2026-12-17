/**
 * Hold My Chalk's input: watch the chalk roll and press Stop once. The same press on three surfaces: the
 * phone (180 x 320, the whole screen), the organizer's pad on the control page (180 x 230) and solo play
 * (the phone's layout without a clock).
 *
 * The chalk starts at this phone's own start cue (the moment the round reached it and the input was put
 * up), so neither a stream's delay nor the network plays any part: the press is the elapsed time on this
 * phone's own clock, taken from the press event itself. The server computes where the chalk was.
 *
 * One press locks it. The Stop control fills the lower part of the screen, counts the moment the finger
 * goes down, and then is gone; a second tap lands on nothing. A tap in the first PRESS_GUARD_MS is a
 * thumb left over from the screen before and is ignored (the chalk has hardly moved by then).
 *
 * Before the release the phone never shows where the chalk stopped: once it is pressed the chalk is no
 * longer drawn, and while it rolls it disappears behind the books like everyone else's.
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { fill, type Pen, text } from '../../client/src/common/stage-draw.ts'
import type { InputContext, InputHandle, Rect } from '../../client/src/kit/contract.ts'
import { PixelStage } from '../../client/src/profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../../client/src/profile/pixel-text.ts'
import { currentFont, currentPalette } from '../../client/src/profile/theme.ts'
import { type Desk, generateDesk, positionAt } from './desk.ts'
import { facts } from './game.ts'
import { CLOCK_Y, DESK_AREA, inside, PAD_CLOCK_Y, PAD_DESK, PAD_H, PAD_STOP, PAD_W, PHONE_H, PHONE_W, PRESS_GUARD_MS, STOP } from './layout.ts'
import { type InputScreen, inputScreen, padScreen } from './phone-view.ts'
import { type DeskLayout, deskLayout, drawBooks, drawChalk, drawDesk, turnOf, xOf } from './scene.ts'
import type { ChalkTask } from './view.ts'

const CX = PHONE_W / 2
const HEAD_LINE = 36

/** Whether the rolling chalk is on view: until its left side reaches the books. */
export function chalkOnView(l: DeskLayout, d: Desk, positionMm: number): boolean {
  return xOf(l, d, positionMm) - l.r < xOf(l, d, d.booksMm) - 1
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
  text(pen, `${Math.ceil(left / 1000)}`, x + w + 14, top - 7, { align: 'right', color: left <= 5000 ? 'danger' : 'text' })
}

function stopButton(pen: Pen, b: Rect, pressed: boolean): void {
  const dy = pressed ? 3 : 0
  if (!pressed) fill(pen, b.x + 3, b.y + 3, b.w, b.h, 'outline')
  fill(pen, b.x, b.y + dy, b.w, b.h, 'outline')
  fill(pen, b.x + 2, b.y + 2 + dy, b.w - 4, b.h - 4, 'danger')
  fill(pen, b.x + 5, b.y + 5 + dy, b.w - 10, 1, 'on-danger')
  const k = b.h >= 100 ? 4 : 3
  text(pen, 'STOP', b.x + b.w / 2, b.y + dy + Math.round((b.h - 9 * k) / 2) - k, { align: 'center', scale: k, color: 'on-danger', halo: null })
}

interface Draw {
  desk: Desk
  headline: string[]
  lines: string[]
  cue: boolean
  stop: boolean
  /** The chalk's position while it is drawn, or null. */
  chalkMm: number | null
  timeLeft: number | null
  duration: number
  pressing: boolean
}

export function renderPhoneInput(pen: Pen, d: Draw): void {
  fill(pen, 0, 0, PHONE_W, PHONE_H, 'stage')
  let y = 4
  if (d.cue) {
    fill(pen, 0, 0, PHONE_W, 4 + d.headline.length * HEAD_LINE, 'primary')
    fill(pen, 0, 4 + d.headline.length * HEAD_LINE, PHONE_W, 1, 'outline')
  }
  for (const line of d.headline) {
    text(pen, line, CX, y, d.cue ? { align: 'center', scale: 2, color: 'on-primary', halo: null } : { align: 'center', scale: 2, color: 'primary' })
    y += HEAD_LINE
  }
  y += 2
  for (const [i, line] of d.lines.entries()) y = text(pen, line, CX, y, { align: 'center', color: i === 0 ? 'text' : 'text-muted' })
  const l = deskLayout(DESK_AREA)
  drawScene(pen, l, d)
  if (d.timeLeft !== null) timeBar(pen, CLOCK_Y, d.timeLeft, d.duration)
  if (d.stop) stopButton(pen, STOP, d.pressing)
}

export function renderPadInput(pen: Pen, d: Draw): void {
  fill(pen, 0, 0, PAD_W, PAD_H, 'stage')
  text(pen, d.headline.join(' '), CX, 2, { align: 'center', scale: 2, color: 'primary' })
  const l = deskLayout(PAD_DESK)
  drawScene(pen, l, d)
  if (d.timeLeft !== null) timeBar(pen, PAD_CLOCK_Y, d.timeLeft, d.duration)
  if (d.stop) stopButton(pen, PAD_STOP, d.pressing)
}

function drawScene(pen: Pen, l: DeskLayout, d: Draw): void {
  drawDesk(pen, l, d.desk)
  if (d.chalkMm !== null && chalkOnView(l, d.desk, d.chalkMm)) drawChalk(pen, xOf(l, d.desk, d.chalkMm), l.top, l.r, turnOf(d.chalkMm))
  drawBooks(pen, l, d.desk)
}

export function mountInput(host: HTMLElement, ctx: InputContext): InputHandle {
  const pad = ctx.surface === 'pad'
  const solo = ctx.surface === 'solo'
  const W = pad ? PAD_W : PHONE_W
  const H = pad ? PAD_H : PHONE_H
  const desk = generateDesk((ctx.task as ChalkTask).deskSeed)
  const stopRect = pad ? PAD_STOP : STOP
  const stage = new PixelStage(host, {
    width: W,
    height: H,
    ...(pad ? { mode: { kind: 'fit' as const, maxCssScale: 3 } } : { maxHeight: () => window.innerHeight - (solo ? 72 : 0) }),
    className: pad ? 'control__pad-canvas' : 'phone__canvas',
    onFit: () => draw(),
  })
  stage.canvas.tabIndex = 0
  stage.canvas.setAttribute(pad ? 'aria-label' : 'aria-describedby', pad ? 'Stop the chalk: press Stop, or Space or Enter.' : 'live')
  stage.canvas.style.touchAction = 'none'

  /** This phone's own start: the chalk's 0 ms. */
  const start = performance.now()
  let pressed = false
  let pressing = false
  let frame = 0
  let destroyed = false

  const elapsed = (at = performance.now()): number => Math.max(0, Math.round(at - start))
  const timeUp = (): boolean => {
    const left = ctx.timeLeft()
    return left !== null && left <= 0
  }
  const screen = (): InputScreen => {
    if (pad) {
      const p = padScreen({ lock: ctx.lockState(), timeUp: timeUp() })
      return { headline: [p.headline], lines: [], stop: p.stop && !pressed, chalk: p.chalk && !pressed, cue: false, clock: true }
    }
    const s = inputScreen(
      { lock: ctx.lockState(), cue: ctx.cue(), timeUp: timeUp(), notes: ctx.notes(), untimed: ctx.timeLeft() === null, tv: ctx.tv },
      ctx.intro,
    )
    return pressed && ctx.lockState() === 'none' ? { ...s, stop: false, chalk: false } : s
  }

  function press(at: number): void {
    if (pressed || ctx.lockState() !== 'none' || timeUp()) return
    const ms = elapsed(at)
    if (ms < PRESS_GUARD_MS) return
    pressed = true
    ctx.lock({ elapsedMs: ms })
    draw()
  }

  const canvas = stage.canvas
  canvas.addEventListener('pointerdown', (e) => {
    const v = stage.toVirtual(e.clientX, e.clientY)
    if (!screen().stop || !inside(stopRect, v.x, v.y)) return
    e.preventDefault()
    pressing = true
    // The moment the finger went down, on the same clock as the start.
    press(e.timeStamp > 0 ? e.timeStamp : performance.now())
  })
  const release = (): void => {
    if (pressing) {
      pressing = false
      draw()
    }
  }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    if (screen().stop && !e.repeat) press(e.timeStamp > 0 ? e.timeStamp : performance.now())
  })

  let said = ''
  function draw(): void {
    if (destroyed) return
    const now = performance.now()
    // Solo has no clock: when the longest roll is long over, the press is taken as it stands.
    if (solo && !pressed && ctx.lockState() === 'none' && elapsed(now) >= facts.roundMs) {
      pressed = true
      ctx.lock({ elapsedMs: facts.roundMs })
    }
    const s = screen()
    const d: Draw = {
      desk,
      headline: s.headline,
      lines: s.lines,
      cue: s.cue,
      stop: s.stop,
      chalkMm: s.chalk ? positionAt(desk, elapsed(now)) : null,
      timeLeft: ctx.timeLeft(),
      duration: ctx.durationMs,
      pressing,
    }
    const pen: Pen = { ctx: stage.ctx, palette: currentPalette(), font: currentFont() }
    stage.ctx.clearRect(0, 0, W, H)
    if (pad) renderPadInput(pen, d)
    else renderPhoneInput(pen, d)
    stage.present()
    const words = [...s.headline, ...s.lines].join(' ')
    if (words !== said) {
      said = words
      ctx.say(words)
    }
  }
  // Smooth rolling while the chalk is on screen; the foundation's own redraws keep the clock going after that.
  const tick = (): void => {
    if (destroyed) return
    draw()
    frame = screen().stop ? window.requestAnimationFrame(tick) : 0
  }
  redrawWhenFontsLoad(() => draw())
  tick()
  return {
    update: () => {
      draw()
      if (screen().stop && frame === 0) frame = window.requestAnimationFrame(tick)
    },
    destroy: () => {
      destroyed = true
      window.cancelAnimationFrame(frame)
      stage.destroy()
    },
  }
}
