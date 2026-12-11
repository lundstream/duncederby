/**
 * The host screen page (/host and /host/<CODE>).
 *
 * The stage is 320 x 180, shown at the largest whole-number scale that fits above the control
 * bar, so it can be captured in a stream. The Host aims with the mouse and clicks to cut; the space
 * bar reveals a closed round, opens the next one and reveals the final. Nothing is revealed until
 * the Host presses it. The control bar repeats each action as a button.
 */
import '../profile/style.ts'
import './host.css'
import { C2S, type ErrorCode, type Progress, type Snapshot } from '@duncederby/shared/protocol.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import { boundaryAt, preparedCake } from '../common/cakes.ts'
import { Connection, CutSender, deviceToken } from '../common/net.ts'
import type { Pen } from '../common/stage-draw.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette, initTheme } from '../profile/theme.ts'
import { HOST_H, HOST_W, type HostView, ROUND_LAYOUT, hostOverlay, renderHost } from './render.ts'

initTheme()

const stageHost = document.getElementById('stage') as HTMLElement
const bar = document.getElementById('bar') as HTMLElement
const primary = document.getElementById('primary') as HTMLButtonElement
const hint = document.getElementById('hint') as HTMLElement
const live = document.getElementById('live') as HTMLElement
const notice = document.getElementById('notice') as HTMLElement

const stage = new PixelStage(stageHost, {
  width: HOST_W,
  height: HOST_H,
  maxHeight: () => window.innerHeight - bar.getBoundingClientRect().height - 8,
  className: 'host__canvas',
  onFit: () => draw(),
})
stage.canvas.setAttribute('role', 'img')

let roomCode = normalizeRoomCode(location.pathname.split('/')[2])
let snapshot: Snapshot | null = null
let progress: Progress | null = null
let aim: number | null = null

const conn = new Connection(() => ({ token: deviceToken(), role: 'host', ...(roomCode ? { room: roomCode } : {}) }), {
  state(s) {
    snapshot = s
    if (progress && s.game?.round && progress.played !== s.game.round.played) progress = null
    cut.sync(s)
    update()
  },
  progress(p) {
    progress = p
    draw()
  },
  joined(reply) {
    if (roomCode !== reply.room) {
      roomCode = reply.room
      history.replaceState(null, '', `/host/${reply.room}`)
    }
  },
  status(status, error) {
    showNotice(status === 'failed' ? errorText(error) : status === 'offline' ? 'Connection lost. Reconnecting.' : '')
  },
})
const cut = new CutSender(conn, () => update())

function errorText(error?: ErrorCode): string {
  if (error === 'no-room') return 'This room no longer exists. Open /host to start a new one.'
  if (error === 'not-host') return 'This room belongs to another browser.'
  if (error === 'replaced') return 'The host screen was opened in another tab.'
  if (error === 'too-many-rooms') return 'The server is full. Try again later.'
  return 'Something went wrong. Reload the page.'
}

function showNotice(msg: string): void {
  notice.textContent = msg
  notice.hidden = msg === ''
}

function view(): HostView | null {
  if (!snapshot) return null
  const r = snapshot.game?.round
  const total = r ? r.playerCount - 1 : 0
  const hostCut = cut.state === 'locked' ? 1 : 0
  const count = r ? (progress && progress.played === r.played ? Math.max(progress.cutCount, r.cutCount) : r.cutCount) : 0
  return {
    snap: snapshot,
    timeLeft: conn.timeLeft(),
    aim,
    cut,
    chatCut: Math.max(0, count - hostCut),
    chatTotal: total,
    joinAddress: `${location.host}/${snapshot.room}`,
  }
}

function pen(): Pen {
  return { ctx: stage.ctx, palette: currentPalette(), font: currentFont() }
}

function draw(): void {
  const v = view()
  if (!v) return
  const p = pen()
  stage.ctx.clearRect(0, 0, HOST_W, HOST_H)
  renderHost(p, v)
  stage.overlay = (ctx, choice) => hostOverlay(ctx, choice, v, p.palette)
  stage.present()
}

/** What the control bar offers in each phase, and what the screen reader hears. */
function update(): void {
  const s = snapshot
  draw()
  if (!s) return
  const r = s.game?.round
  let action: { text: string; key: string } | null = null
  let help = ''
  switch (s.phase) {
    case 'lobby':
      action = { text: 'Start', key: 'Enter' }
      help = s.viewersJoined > 0 ? `${s.viewersJoined} joined. Start when Chat is in.` : 'Waiting for Chat to join.'
      break
    case 'round-open':
    case 'final-open':
      help = cut.state === 'locked' ? 'Your cut is locked in.' : cut.state === 'sending' ? 'Sending your cut.' : 'Move to aim. Click to cut.'
      break
    case 'round-closed':
    case 'final-closed':
      action = { text: 'Reveal', key: 'Space' }
      help = 'The cuts are in. Reveal when you are ready.'
      break
    case 'revealed':
      action = { text: s.game?.reveal?.next === 'final' ? 'Final' : s.game?.reveal?.replay ? 'New cake' : 'Next round', key: 'Space' }
      help = ''
      break
    case 'finished':
      action = { text: 'Play again', key: 'Enter' }
      help = 'Everyone still here plays the next game.'
      break
  }
  primary.hidden = action === null
  if (action) primary.innerHTML = `${action.text} <kbd>(${action.key})</kbd>`
  hint.textContent = help
  live.textContent = `${s.phase === 'lobby' ? 'Lobby' : r ? (r.kind === 'final' ? 'Final' : `Round ${r.number}`) : ''}. ${help}`
}

async function act(): Promise<void> {
  const s = snapshot
  if (!s) return
  if (s.phase === 'lobby') {
    const r = await conn.action(C2S.start)
    if (r && !r.ok && r.error === 'no-viewers') hint.textContent = 'Nobody has joined yet.'
  } else if (s.phase === 'finished') {
    const r = await conn.action(C2S.playAgain)
    if (r && !r.ok && r.error === 'no-viewers') hint.textContent = 'Nobody is connected to play.'
  } else if (s.phase === 'round-closed' || s.phase === 'final-closed' || s.phase === 'revealed') {
    await conn.action(C2S.advance)
  }
}

primary.addEventListener('click', () => void act())
window.addEventListener('keydown', (e) => {
  if (e.repeat) return
  const s = snapshot
  if (!s) return
  if (e.code === 'Space' && (s.phase === 'round-closed' || s.phase === 'final-closed' || s.phase === 'revealed')) {
    e.preventDefault()
    void act()
  } else if (e.code === 'Enter' && (s.phase === 'lobby' || s.phase === 'finished') && document.activeElement !== primary) {
    e.preventDefault()
    void act()
  } else if (e.code === 'Space') {
    e.preventDefault()
  }
})

/* The Host's cut: move to aim, click to cut. */
function cakeUnderPointer(e: PointerEvent): number | null {
  const r = snapshot?.game?.round
  if (!r?.open || !(snapshot?.phase === 'round-open' || snapshot?.phase === 'final-open')) return null
  const p = preparedCake(r.cakeSeed, ROUND_LAYOUT)
  const v = stage.toVirtual(e.clientX, e.clientY)
  return boundaryAt(p, v.x)
}
stage.canvas.addEventListener('pointermove', (e) => {
  const next = cakeUnderPointer(e)
  if (next !== aim) {
    aim = next
    draw()
  }
})
stage.canvas.addEventListener('pointerleave', () => {
  aim = null
  draw()
})
stage.canvas.addEventListener('click', (e) => {
  const at = cakeUnderPointer(e)
  const r = snapshot?.game?.round
  if (at === null || !r || cut.state !== 'none') return
  cut.send(r.played, at)
})

// The clock: redraw while a round is open.
function tick(): void {
  const r = snapshot?.game?.round
  if (r?.open) draw()
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
redrawWhenFontsLoad(() => draw())
