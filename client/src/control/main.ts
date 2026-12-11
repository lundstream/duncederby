/**
 * The Host's private controls (/control/<CODE>#k=<secret>): start, the Host's own cut (with a
 * confirm step), reveal (a button, and the space bar on desktop), the next round, "Play again", and a
 * small copy of what the stage shows. Works on a phone at 360 x 800 and in a desktop window.
 *
 * The credential. The link carries the room's control secret in its fragment (never sent to the
 * server in a request). On first load the page exchanges it for a controller session, keeps the
 * session in browser storage and takes the secret out of the address bar. The link stays valid, so
 * the controls can be opened on another device. "Revoke this link and make a new one" ends every
 * other controller session of the room and makes a new link.
 *
 * Recovery. Everything is on the server: a control page that sleeps, reloads or reconnects gets
 * the room's state back, including a round that has closed and waits for its reveal. Actions name
 * the round they mean, so a press repeated after a reconnect never plays a reveal twice.
 */
import '../profile/style.ts'
import './control.css'
import { C2S, type ControlSnapshot, type Progress, type RevokeReply, paths } from '@duncederby/shared/protocol.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import { AimPad } from '../common/aim-pad.ts'
import { boundaryAt, preparedCake } from '../common/cakes.ts'
import { copyText } from '../common/copy.ts'
import { Connection, CutSender, deviceToken } from '../common/net.ts'
import type { Pen } from '../common/stage-draw.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette, initTheme } from '../profile/theme.ts'
import { STAGE_H, STAGE_W, type StageView, renderStage, stageOverlay } from '../stage/render.ts'
import { PAD_AIM_BOTTOM, PAD_H, PAD_LAYOUT, PAD_W, type PadDraw, insidePadConfirm, padOverlay, renderPad } from './pad.ts'
import { controlAction, controlCounts, controlError, controlStatus, padScreen } from './view.ts'

initTheme()

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const roomEl = $('room')
const modeEl = $('mode')
const noticeEl = $('notice')
const statusEl = $('status')
const countsEl = $('counts')
const padHost = $('pad')
const primary = $<HTMLButtonElement>('primary')
const hintEl = $('hint')
const revokeBtn = $<HTMLButtonElement>('revoke')
const newLinkBox = $('new-link')
const newLinkInput = $<HTMLInputElement>('new-link-text')

const room = normalizeRoomCode(location.pathname.split('/')[2]) ?? ''
const SESSION_KEY = `duncederby-control:${room}`
roomEl.textContent = room

// The secret is read once and taken out of the address bar at once; it stays in memory until the
// server has exchanged it for a session.
let secret: string | null = new URLSearchParams(location.hash.slice(1)).get('k')
if (location.hash) history.replaceState(null, '', location.pathname)

let session: string | null = null
try {
  session = localStorage.getItem(SESSION_KEY)
} catch {
  // Storage blocked: the session lives as long as the page.
}

let snapshot: ControlSnapshot | null = null
let progress: Progress | null = null
let publicUrl: string | null = null
let revealStart = 0
let busy = false

const conn = new Connection<ControlSnapshot>(
  () => ({ role: 'control', room, token: deviceToken(), ...(session ? { session } : {}), ...(secret ? { secret } : {}) }),
  {
    state(s) {
      snapshot = s
      if (s.game?.revealAgeMs !== null && s.game?.revealAgeMs !== undefined) revealStart = performance.now() - s.game.revealAgeMs
      if (progress && s.game?.round && progress.played !== s.game.round.played) progress = null
      const r = s.game?.round
      if (r && r.played !== cut.played) pad.reset()
      cut.sync(r, s.yourCut && r && s.yourCut.played === r.played ? s.yourCut : null)
      update()
    },
    progress(p) {
      progress = p
      update()
    },
    joined(reply) {
      publicUrl = reply.publicUrl
      modeEl.textContent = reply.mode === 'rehearsal' ? 'Rehearsal' : 'Measured'
      modeEl.className = `badge ${reply.mode === 'rehearsal' ? 'badge--accent' : 'badge--success'}`
      if (reply.session) {
        session = reply.session
        try {
          localStorage.setItem(SESSION_KEY, session)
        } catch {
          // See above.
        }
      }
      secret = null
      showNotice('')
    },
    status(status, error) {
      if (status === 'failed') {
        if (error === 'not-host' || error === 'revoked' || error === 'no-room') {
          try {
            localStorage.removeItem(SESSION_KEY)
          } catch {
            // See above.
          }
          session = null
        }
        showNotice(controlError(error))
      } else if (status === 'offline') showNotice('Connection lost. Reconnecting.')
      else showNotice('')
      update()
    },
  },
)
const cut = new CutSender(conn as Connection<unknown>, () => update())

function showNotice(msg: string): void {
  noticeEl.textContent = msg
  noticeEl.hidden = msg === ''
}

function base(): string {
  return publicUrl ?? location.origin
}

/* ---------- The cut pad ---------- */

const padStage = new PixelStage(padHost, {
  width: PAD_W,
  height: PAD_H,
  mode: { kind: 'fit', maxCssScale: 3 },
  className: 'control__pad-canvas',
  onFit: () => drawPad(),
})
padStage.canvas.tabIndex = 0
padStage.canvas.setAttribute('aria-label', 'Your cut: drag to aim, let go, then Confirm. Keyboard: arrows aim, Enter places, Enter again confirms.')

function round() {
  return snapshot?.game?.round ?? null
}

function timeUp(): boolean {
  const r = round()
  return !!r?.open && conn.timeLeft(r) <= 0
}

function padNow(): ReturnType<typeof padScreen> {
  return padScreen(snapshot, { cut: cut.state, aimed: pad.aimed, timeUp: timeUp() })
}

const pad = new AimPad(padStage, {
  boundary(vx) {
    const r = round()
    return r ? boundaryAt(preparedCake(r.cakeSeed, PAD_LAYOUT), vx) : null
  },
  cakeWidth() {
    const r = round()
    return r ? preparedCake(r.cakeSeed, PAD_LAYOUT).cake.width : null
  },
  canAim: () => !!padNow()?.interactive && cut.state === 'none',
  confirmShown: () => !!padNow()?.confirm,
  insideConfirm: insidePadConfirm,
  aimAreaBottom: PAD_AIM_BOTTOM,
  confirm(position) {
    const r = round()
    if (!r || timeUp()) return
    cut.send(r.played, position)
  },
  redraw: () => drawPad(),
})

function drawPad(): void {
  const screen = padNow()
  const r = round()
  padHost.hidden = !screen
  if (!screen || !r) return
  const knife = cut.state === 'locked' || cut.state === 'sending' ? cut.position : screen.interactive ? pad.aim : null
  const d: PadDraw = { screen, cakeSeed: r.cakeSeed, knife, touchY: pad.touchY, timeLeft: conn.timeLeft(r), duration: r.durationMs, pressing: pad.pressing }
  const pen: Pen = { ctx: padStage.ctx, palette: currentPalette(), font: currentFont() }
  padStage.ctx.clearRect(0, 0, PAD_W, PAD_H)
  renderPad(pen, d)
  padStage.overlay = (ctx, choice) => padOverlay(ctx, choice, d, pen.palette)
  padStage.present()
}

/* ---------- The small copy of the stage ---------- */

const mini = new PixelStage($('mini'), {
  width: STAGE_W,
  height: STAGE_H,
  mode: { kind: 'fit', maxCssScale: 2 },
  className: 'control__mini-canvas',
  onFit: () => drawMini(),
})
mini.canvas.setAttribute('role', 'img')
mini.canvas.setAttribute('aria-label', 'What the stage shows')

function stageView(): StageView | null {
  const s = snapshot
  if (!s) return null
  const r = s.game?.round
  const p = progress && r && progress.played === r.played ? progress : null
  return {
    snap: s,
    timeLeft: conn.timeLeft(r),
    cutCount: r ? Math.max(p?.cutCount ?? 0, r.cutCount) : 0,
    hostCut: !!(r?.hostCut || p?.hostCut),
    viewersJoined: p?.viewersJoined ?? s.viewersJoined,
    botsJoined: p?.botsJoined ?? s.botsJoined,
    joinAddress: `${base().replace(/^https?:\/\//, '')}/${s.room}`,
    revealAge: performance.now() - revealStart,
  }
}

function drawMini(): void {
  const v = stageView()
  if (!v) return
  const pen: Pen = { ctx: mini.ctx, palette: currentPalette(), font: currentFont() }
  mini.ctx.clearRect(0, 0, STAGE_W, STAGE_H)
  renderStage(pen, v)
  mini.overlay = (ctx, choice) => stageOverlay(ctx, choice, v, pen.palette)
  mini.present()
}

/* ---------- Text, the action button ---------- */

function update(): void {
  const v = stageView()
  const action = conn.status === 'failed' ? null : controlAction(snapshot)
  primary.hidden = action === null
  if (action) primary.innerHTML = `${action.label} <kbd>(${action.key})</kbd>`
  primary.disabled = busy
  statusEl.textContent = conn.status === 'failed' ? 'Not connected' : controlStatus(snapshot, v?.timeLeft ?? 0, v?.cutCount ?? 0)
  countsEl.textContent = v ? controlCounts(snapshot, v.viewersJoined, v.botsJoined) : ''
  drawPad()
  drawMini()
}

async function act(): Promise<void> {
  const s = snapshot
  const action = controlAction(s)
  const g = s?.game
  if (!s || !action || busy) return
  busy = true
  hintEl.textContent = ''
  update()
  let reply: Awaited<ReturnType<typeof conn.action>> = null
  if (action.kind === 'start') reply = await conn.action(C2S.start)
  else if (action.kind === 'play-again' && g) reply = await conn.action(C2S.playAgain, { game: g.id })
  else if ((action.kind === 'reveal' || action.kind === 'next') && g?.round) {
    reply = await conn.action(action.kind === 'reveal' ? C2S.reveal : C2S.next, { game: g.id, played: g.round.played })
  }
  busy = false
  if (reply && !reply.ok) {
    if (reply.error === 'no-viewers') hintEl.textContent = 'Nobody is connected to play yet.'
    else if (reply.error === 'too-soon') hintEl.textContent = 'One moment, then press again.'
    else if (reply.error === 'revoked' || reply.error === 'not-host') showNotice(controlError(reply.error))
  } else if (!reply) hintEl.textContent = 'No answer from the server. Press again when the connection is back.'
  update()
}

primary.addEventListener('click', () => void act())
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.target instanceof HTMLInputElement) return
  const action = controlAction(snapshot)
  if (e.code === 'Space' && e.target !== padStage.canvas) {
    // The space bar never scrolls or presses a focused button here: it is the reveal key.
    e.preventDefault()
    if (action?.key === 'Space') void act()
  } else if (e.code === 'Enter' && action?.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && e.target !== padStage.canvas) {
    e.preventDefault()
    void act()
  }
})

/* ---------- Links and revoking ---------- */

$('copy-player').addEventListener('click', (e) => void copyText(`${base()}${paths.player(room)}`, e.currentTarget as HTMLElement))
$('copy-stage').addEventListener('click', (e) => void copyText(`${base()}${paths.stage(room)}`, e.currentTarget as HTMLElement))

let revokeArmed = 0
revokeBtn.addEventListener('click', async () => {
  // Two steps: the first press asks, the second (within 5 s) revokes.
  if (Date.now() - revokeArmed > 5000) {
    revokeArmed = Date.now()
    revokeBtn.textContent = 'Press again to revoke'
    setTimeout(() => {
      if (Date.now() - revokeArmed >= 5000) revokeBtn.textContent = 'Revoke this link and make a new one'
    }, 5100)
    return
  }
  revokeArmed = 0
  revokeBtn.textContent = 'Revoke this link and make a new one'
  const reply = (await conn.action<{ secret: string }>(C2S.revoke)) as RevokeReply | null
  if (!reply?.ok) {
    showNotice(reply ? controlError(reply.error) : 'No answer from the server. Try again.')
    return
  }
  newLinkInput.value = `${base()}${paths.control(room)}#k=${reply.secret}`
  newLinkBox.hidden = false
})
$('copy-control').addEventListener('click', (e) => void copyText(newLinkInput.value, e.currentTarget as HTMLElement))

// The clocks: redraw while a round is open or a reveal sequence plays.
setInterval(() => {
  const s = snapshot
  if (s?.game?.round?.open || (s?.phase === 'revealed' && performance.now() - revealStart < 8000)) update()
}, 100)
redrawWhenFontsLoad(() => update())
update()
