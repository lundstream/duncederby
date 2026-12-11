/**
 * The phone page (/<CODE>): join by link with no typing, then follow the game.
 *
 * The phone is the player's clock: a stream can be many seconds behind, so a viewer never needs
 * it to know when to cut. Each round the phone gives its own start cue (a bright band and a short
 * vibration), its own countdown (a bar and the seconds) and its own confirmation ("Cut locked",
 * only after the server acknowledged the cut). At the visible zero it stops taking a confirmation.
 *
 * Cutting is two steps (common/aim-pad.ts): drag to aim, let go, tap Confirm.
 */
import '../profile/style.ts'
import './phone.css'
import type { Snapshot } from '@duncederby/shared/protocol.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import { AimPad } from '../common/aim-pad.ts'
import { boundaryAt, preparedCake } from '../common/cakes.ts'
import { Connection, CutSender, deviceToken } from '../common/net.ts'
import type { Pen } from '../common/stage-draw.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette, initTheme } from '../profile/theme.ts'
import { AIM_AREA_BOTTOM, CUT_LAYOUT, PHONE_H, PHONE_W, type PhoneDraw, insideConfirm, phoneOverlay, renderPhone } from './render.ts'
import { type PhoneScreen, phoneScreen } from './view.ts'

initTheme()

/** How long the start cue shows. */
const CUE_MS = 1500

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
let cueUntil = 0

const conn = new Connection<Snapshot>(() => ({ role: 'viewer', token: deviceToken(), room }), {
  state(s) {
    snapshot = s
    const r = s.game?.round
    if (r && r.played !== played) {
      played = r.played
      pad.reset()
      // A round this phone plays has just reached it: the start cue.
      if (r.open && r.youPlay && !r.yourCut && conn.timeLeft(r) > 1000) {
        cueUntil = performance.now() + CUE_MS
        try {
          // Browsers only allow vibration after the page has had a tap; asking earlier logs an error.
          if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(120)
        } catch {
          // Not allowed or not supported: the band is the cue.
        }
      }
    }
    cut.sync(r, r?.yourCut ?? null)
    draw()
  },
  status() {
    draw()
  },
})
const cut = new CutSender(conn as Connection<unknown>, () => draw())

function round() {
  return snapshot?.game?.round ?? null
}

/** The phone's own clock reached zero while the round is open. */
function timeUp(): boolean {
  const r = round()
  return !!r?.open && conn.timeLeft(r) <= 0
}

function screen(): PhoneScreen {
  return phoneScreen(snapshot, {
    status: conn.status,
    error: conn.error,
    cut: cut.state,
    aimed: pad.aimed,
    cue: performance.now() < cueUntil && !pad.aimed,
    timeUp: timeUp(),
  })
}

function knife(): number | null {
  if (cut.state === 'locked' || cut.state === 'sending') return cut.position
  return timeUp() ? null : pad.aim
}

const pad = new AimPad(stage, {
  boundary(vx) {
    const r = round()
    return r ? boundaryAt(preparedCake(r.cakeSeed, CUT_LAYOUT), vx) : null
  },
  cakeWidth() {
    const r = round()
    return r ? preparedCake(r.cakeSeed, CUT_LAYOUT).cake.width : null
  },
  canAim() {
    const s = screen()
    return s.scene.kind === 'cut' && s.scene.interactive && cut.state === 'none'
  },
  confirmShown: () => !!screen().confirm,
  insideConfirm,
  aimAreaBottom: AIM_AREA_BOTTOM,
  confirm(position) {
    const r = round()
    if (!r || timeUp()) return
    cut.send(r.played, position)
  },
  redraw: () => draw(),
})

let lastLive = ''
function draw(): void {
  const s = screen()
  const r = round()
  const d: PhoneDraw = {
    screen: s,
    cakeSeed: r?.cakeSeed ?? null,
    knife: s.scene.kind === 'cut' && (r?.youPlay ?? false) ? knife() : null,
    touchY: pad.touchY,
    timeLeft: conn.timeLeft(r),
    duration: r?.durationMs ?? 1,
    pressing: pad.pressing,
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

// The clock: redraw while a round is open (the cue and the zero are local).
setInterval(() => {
  if (round()?.open) draw()
}, 100)
redrawWhenFontsLoad(() => draw())
draw()
