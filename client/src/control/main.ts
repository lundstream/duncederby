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

import { copyText } from '../common/copy.ts'
import { Connection, SubmitSender, deviceToken, sendAct } from '../common/net.ts'
import type { GameClient, InputHandle } from '../kit/contract.ts'
import { gameNow, loadGame } from '../kit/games.ts'
import type { Pen } from '../common/stage-draw.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette, initTheme } from '../profile/theme.ts'
import { STAGE_H, STAGE_W, type StageView, renderStage, stageOverlay } from '../stage/render.ts'

import { controlAction, controlCounts, controlError, controlStatus, inputOpen } from './view.ts'

initTheme()

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const roomEl = $('room')
/** The room type, shown on dev only: play has one kind of room. */
const modeEl = document.getElementById('mode')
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
      const id = r?.game ?? s.next
      for (const p of s.playlist) if (!gameNow(p)) void loadGame(p).then(() => update())
      if (!gameNow(id)) void loadGame(id).then(() => update())
      sender.sync(r, s.yours && r && s.yours.played === r.played ? s.yours.locked : null, s.game?.id ?? '')
      update()
    },
    progress(p) {
      progress = p
      update()
    },
    joined(reply) {
      publicUrl = reply.publicUrl
      if (modeEl) {
        modeEl.textContent = reply.mode === 'rehearsal' ? 'Rehearsal' : 'Measured'
        modeEl.className = `badge ${reply.mode === 'rehearsal' ? 'badge--accent' : 'badge--success'}`
      }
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
const sender = new SubmitSender(conn as Connection<unknown>, () => update())

function showNotice(msg: string): void {
  noticeEl.textContent = msg
  noticeEl.hidden = msg === ''
}

function base(): string {
  return publicUrl ?? location.origin
}

/* ---------- The Host's own entry: the round's game input, on the pad surface ---------- */

function round() {
  return snapshot?.game?.round ?? null
}

function game(): GameClient | null {
  return gameNow(round()?.game ?? snapshot?.next)
}

/** The game input mounted for the open round, and the round it is for ("session|number": a new session restarts at 0). */
let input: { handle: InputHandle; key: string } | null = null

const keyOf = (s: ControlSnapshot | null): string => (s?.game?.round ? `${s.game.id}|${s.game.round.played}` : '')

function drawPad(): void {
  const r = round()
  const g = game()
  const open = inputOpen(snapshot)
  const want = open && r && g ? keyOf(snapshot) : null
  if (input && input.key !== want) {
    input.handle.destroy()
    input = null
  }
  padHost.hidden = want === null
  if (want !== null && !input && r && g) {
    const key = want
    input = {
      key,
      handle: g.mountInput(padHost, {
        surface: 'pad',
        task: r.task,
        locked: () => sender.locked,
        lockState: () => sender.state,
        timeLeft: () => conn.timeLeft(round()),
        durationMs: r.durationMs,
        tv: snapshot?.format === 'points',
        cue: () => false,
        intro: '',
        mine: () => (keyOf(snapshot) === key ? (snapshot?.mine ?? null) : null),
        checkpointsMs: r.checkpointsMs,
        act: (action) => sendAct(conn as Connection<unknown>, r.played, action),
        notes: () => [],
        lock: (submission) => {
          const now = round()
          if (now && keyOf(snapshot) === key && conn.timeLeft(now) > 0) sender.send(r.played, submission)
        },
        say: () => undefined,
      }),
    }
  }
  input?.handle.update()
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
    lockedCount: r ? Math.max(p?.lockedCount ?? 0, r.lockedCount) : 0,
    hostLocked: !!(r?.hostLocked || p?.hostLocked),
    game: game(),
    viewersJoined: p?.viewersJoined ?? s.viewersJoined,
    botsJoined: p?.botsJoined ?? s.botsJoined,
    joinAddress: `${base().replace(/^https?:\/\//, '')}/${s.room}`,
    revealAge: performance.now() - revealStart,
    titles: s.playlist.map((p) => gameNow(p)?.facts.title ?? p),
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
  const action = conn.status === 'failed' ? null : controlAction(snapshot, game())
  primary.hidden = action === null
  if (action) primary.innerHTML = `${action.label} <kbd>(${action.key})</kbd>`
  primary.disabled = busy
  statusEl.textContent = conn.status === 'failed' ? 'Not connected' : controlStatus(snapshot, v?.timeLeft ?? 0, v?.lockedCount ?? 0, game())
  countsEl.textContent = v ? controlCounts(snapshot, v.viewersJoined, v.botsJoined) : ''
  updatePlayToo()
  updateRehearsal()
  drawPad()
  drawMini()
}

/* ---------- Dev only. Rehearsal rooms: test bots; Try rooms: the round again ---------- */

// Play's page does not have these (and its server refuses both actions).
const botsForm = document.getElementById('bots') as HTMLFormElement | null
const botCount = document.getElementById('bot-count') as HTMLInputElement | null
const botsState = document.getElementById('bots-state')
const tryAgainBtn = document.getElementById('try-again') as HTMLButtonElement | null

function updateRehearsal(): void {
  const s = snapshot
  if (botsForm) botsForm.hidden = s?.mode !== 'rehearsal' || conn.status === 'failed'
  if (!tryAgainBtn) return
  tryAgainBtn.hidden = !s?.trial || s.phase === 'lobby' || !s.game
  tryAgainBtn.disabled = busy
}

botsForm?.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (!botCount || !botsState) return
  const count = Number(botCount.value)
  const reply = await conn.action<{ added: number }>(C2S.addBots, { count })
  if (reply?.ok)
    botsState.textContent = `${reply.added} test ${reply.added === 1 ? 'bot' : 'bots'} joined.${snapshot?.phase === 'lobby' ? '' : ' They play from the next game.'}`
  else if (reply && !reply.ok && reply.error === 'room-full') botsState.textContent = 'The room is full.'
  else if (reply && !reply.ok && reply.error === 'bad-request') botsState.textContent = 'Choose 1 to 50 bots.'
  else botsState.textContent = 'That did not work.'
})

tryAgainBtn?.addEventListener('click', async () => {
  const g = snapshot?.game
  if (!g || busy) return
  busy = true
  update()
  const reply = await conn.action(C2S.tryAgain, { game: g.id })
  busy = false
  hintEl.textContent = reply?.ok ? 'The same round again: your moves are cleared, the bots choose as before.' : 'That did not work.'
  update()
})

/* ---------- Party: the organizer plays too ---------- */

const playTooForm = $<HTMLFormElement>('play-too')
const hostNameInput = $<HTMLInputElement>('host-name')
const playTooButton = $<HTMLButtonElement>('play-too-button')
const playTooState = $('play-too-state')
let playing = false

function updatePlayToo(): void {
  const s = snapshot
  playTooForm.hidden = s?.format !== 'points' || s.phase !== 'lobby'
  playTooButton.textContent = playing ? 'Stop playing' : 'Play too'
  hostNameInput.disabled = playing
}

playTooForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  const name = playing ? null : hostNameInput.value
  const reply = await conn.action<{ label: string }>(C2S.playToo, { name })
  if (!reply?.ok) {
    playTooState.textContent = reply && !reply.ok && reply.error === 'bad-name' ? 'Type a name, up to 12 characters.' : 'That did not work.'
    return
  }
  playing = name !== null
  playTooState.textContent = playing ? `You play as ${reply.label}.` : 'You only run the room.'
  update()
})

async function act(): Promise<void> {
  const s = snapshot
  const action = controlAction(s, game())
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
    else if (reply.error === 'game-hidden') hintEl.textContent = 'A game in this playlist is hidden now. Create a new room without it.'
    else if (reply.error === 'roster-too-small') hintEl.textContent = 'Too few players for a game in this playlist.'
    else if (reply.error === 'no-game') hintEl.textContent = controlError('no-game')
    else if (reply.error === 'revoked' || reply.error === 'not-host') showNotice(controlError(reply.error))
  } else if (!reply) hintEl.textContent = 'No answer from the server. Press again when the connection is back.'
  update()
}

primary.addEventListener('click', () => void act())
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.target instanceof HTMLInputElement) return
  const action = controlAction(snapshot, game())
  const inPad = e.target instanceof Node && padHost.contains(e.target)
  if (e.code === 'Space' && !inPad) {
    // The space bar never scrolls or presses a focused button here: it is the reveal key.
    e.preventDefault()
    if (action?.key === 'Space') void act()
  } else if (e.code === 'Enter' && action?.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !inPad) {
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
