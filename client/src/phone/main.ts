/**
 * The phone page (/<CODE>): join by link with no typing, then follow the game.
 *
 * Cutting is two steps, so a slip of the thumb is never a cut: drag to aim (the line follows the
 * finger, drawn wider just above the fingertip), release to place the knife, then tap Confirm. The
 * locked state appears only after the server has acknowledged the cut; until then the phone says it
 * is sending, and it resends after a dropped connection.
 */
import '../profile/style.ts'
import './phone.css'
import type { Snapshot } from '@duncederby/shared/protocol.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import { boundaryAt, preparedCake } from '../common/cakes.ts'
import { Connection, CutSender, deviceToken } from '../common/net.ts'
import type { Pen } from '../common/stage-draw.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette, initTheme } from '../profile/theme.ts'
import { AIM_AREA_BOTTOM, CUT_LAYOUT, PHONE_H, PHONE_W, type PhoneDraw, insideConfirm, phoneOverlay, renderPhone } from './render.ts'
import { type PhoneScreen, phoneScreen } from './view.ts'

initTheme()

const host = document.getElementById('stage') as HTMLElement
const live = document.getElementById('live') as HTMLElement
const stage = new PixelStage(host, {
  width: PHONE_W,
  height: PHONE_H,
  maxHeight: () => window.innerHeight,
  className: 'phone__canvas',
  onFit: () => draw(),
})
stage.canvas.tabIndex = 0
stage.canvas.setAttribute('aria-describedby', 'live')

const room = normalizeRoomCode(location.pathname.split('/')[1]) ?? ''
let snapshot: Snapshot | null = null
let played = -1
/** The aimed boundary (pending until confirmed). */
let aim: number | null = null
let aimed = false
let aimedAt = 0
let aimPointer: number | null = null
let touchY: number | null = null
let pressPointer: number | null = null
let pressing = false

const conn = new Connection(() => ({ token: deviceToken(), role: 'viewer', room }), {
  state(s) {
    snapshot = s
    const r = s.game?.round
    if (r && r.played !== played) {
      played = r.played
      aim = null
      aimed = false
      aimPointer = null
      touchY = null
      pressing = false
    }
    cut.sync(s)
    draw()
  },
  status() {
    draw()
  },
})
const cut = new CutSender(conn, () => draw())

function screen(): PhoneScreen {
  return phoneScreen(snapshot, { status: conn.status, error: conn.error, cut: cut.state, aimed })
}

function knife(): number | null {
  if (cut.state === 'locked' || cut.state === 'sending') return cut.position
  return aim
}

let lastLive = ''
function draw(): void {
  const s = screen()
  const r = snapshot?.game?.round
  const d: PhoneDraw = {
    screen: s,
    cakeSeed: r?.cakeSeed ?? null,
    knife: s.scene.kind === 'cut' && (r?.youPlay ?? false) ? knife() : null,
    touchY,
    timeLeft: conn.timeLeft(),
    duration: r?.durationMs ?? 1,
    pressing,
  }
  const pen: Pen = { ctx: stage.ctx, palette: currentPalette(), font: currentFont() }
  stage.ctx.clearRect(0, 0, PHONE_W, PHONE_H)
  renderPhone(pen, d)
  stage.overlay = (ctx, choice) => phoneOverlay(ctx, choice, d, pen.palette)
  stage.present()
  const said = [...s.headline, ...s.lines].join(' ')
  if (said !== lastLive) {
    lastLive = said
    live.textContent = said
  }
}

function canAim(): boolean {
  const s = screen()
  return s.scene.kind === 'cut' && s.scene.interactive && cut.state === 'none'
}

function setAim(vx: number): void {
  const r = snapshot?.game?.round
  if (!r) return
  aim = boundaryAt(preparedCake(r.cakeSeed, CUT_LAYOUT), vx)
}

function confirm(): void {
  const r = snapshot?.game?.round
  if (!r || aim === null || !aimed) return
  // A tap that lands right after the release of the aim is the same thumb, not a decision.
  if (performance.now() - aimedAt < 250) return
  cut.send(r.played, aim)
}

stage.canvas.addEventListener('pointerdown', (e) => {
  const v = stage.toVirtual(e.clientX, e.clientY)
  if (screen().confirm && insideConfirm(v.x, v.y)) {
    pressPointer = e.pointerId
    pressing = true
    stage.canvas.setPointerCapture(e.pointerId)
    draw()
    return
  }
  if (!canAim() || v.y >= AIM_AREA_BOTTOM) return
  aimPointer = e.pointerId
  aimed = false
  touchY = e.pointerType === 'mouse' ? null : v.y
  setAim(v.x)
  stage.canvas.setPointerCapture(e.pointerId)
  draw()
})

stage.canvas.addEventListener('pointermove', (e) => {
  const v = stage.toVirtual(e.clientX, e.clientY)
  if (e.pointerId === aimPointer) {
    if (e.pointerType !== 'mouse') touchY = v.y
    setAim(v.x)
    draw()
  } else if (e.pointerId === pressPointer) {
    const inside = insideConfirm(v.x, v.y)
    if (inside !== pressing) {
      pressing = inside
      draw()
    }
  }
})

stage.canvas.addEventListener('pointerup', (e) => {
  const v = stage.toVirtual(e.clientX, e.clientY)
  if (e.pointerId === aimPointer) {
    aimPointer = null
    touchY = null
    aimed = aim !== null
    aimedAt = performance.now()
    draw()
  } else if (e.pointerId === pressPointer) {
    pressPointer = null
    pressing = false
    if (insideConfirm(v.x, v.y)) confirm()
    draw()
  }
})

stage.canvas.addEventListener('pointercancel', (e) => {
  if (e.pointerId === aimPointer) {
    aimPointer = null
    touchY = null
    aimed = aim !== null
    aimedAt = performance.now()
  }
  if (e.pointerId === pressPointer) {
    pressPointer = null
    pressing = false
  }
  draw()
})
stage.canvas.addEventListener('contextmenu', (e) => e.preventDefault())

// Keyboard, for desktop testing and keyboard users: arrows aim, Enter places the knife, Enter again confirms.
stage.canvas.addEventListener('keydown', (e) => {
  const r = snapshot?.game?.round
  if (!r || !canAim()) return
  const width = preparedCake(r.cakeSeed, CUT_LAYOUT).cake.width
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    const step = (e.shiftKey ? 5 : 1) * (e.key === 'ArrowLeft' ? -1 : 1)
    aim = Math.max(0, Math.min(width, (aim ?? Math.floor(width / 2)) + step))
    aimed = false
    draw()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    if (!aimed) {
      if (aim === null) aim = Math.floor(width / 2)
      aimed = true
      aimedAt = 0
    } else confirm()
    draw()
  }
})

// The clock bar: redraw while a round is open.
setInterval(() => {
  if (snapshot?.game?.round?.open) draw()
}, 100)
redrawWhenFontsLoad(() => draw())
draw()
