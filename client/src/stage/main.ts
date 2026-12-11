/**
 * The stage page (/stage/<CODE>): add it as a browser source in streaming software (1280 x 720
 * shows it at 4x). It takes no input. The join address is built from PUBLIC_URL when the server
 * has one, otherwise from this page's own address.
 *
 * A reveal plays its sequence from the moment the server showed it (the snapshot says how long
 * ago), so a stage that reloads or reconnects during a reveal continues it instead of playing it
 * again, and one that loads later shows it settled.
 */
import '../profile/style.ts'
import './stage.css'
import { type Progress, type StageSnapshot, roundTitle, viewersLine } from '@duncederby/shared/protocol.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import { Connection } from '../common/net.ts'
import type { Pen } from '../common/stage-draw.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette, initTheme } from '../profile/theme.ts'
import { privilegeSequence, privilegeStep, privilegeWords } from './privilege.ts'
import { REASON_TEXT, STAGE_H, STAGE_W, type StageView, renderStage, stageOverlay } from './render.ts'

initTheme()

const host = document.getElementById('stage') as HTMLElement
const live = document.getElementById('live') as HTMLElement
const notice = document.getElementById('notice') as HTMLElement
const stage = new PixelStage(host, {
  width: STAGE_W,
  height: STAGE_H,
  maxHeight: () => window.innerHeight,
  className: 'stage__canvas',
  onFit: () => draw(),
})
stage.canvas.setAttribute('role', 'img')
stage.canvas.setAttribute('aria-describedby', 'live')

const room = normalizeRoomCode(location.pathname.split('/')[2]) ?? ''
let snapshot: StageSnapshot | null = null
let progress: Progress | null = null
let publicUrl: string | null = null
/** performance.now() at which the current reveal was shown. */
let revealStart = 0

const conn = new Connection<StageSnapshot>(() => ({ role: 'stage', room }), {
  state(s) {
    snapshot = s
    if (s.game?.revealAgeMs !== null && s.game?.revealAgeMs !== undefined) revealStart = performance.now() - s.game.revealAgeMs
    if (progress && s.game?.round && progress.played !== s.game.round.played) progress = null
    draw()
  },
  progress(p) {
    progress = p
    draw()
  },
  joined(reply) {
    publicUrl = reply.publicUrl
    showNotice('')
  },
  status(status, error) {
    if (status === 'failed')
      showNotice(error === 'no-room' ? `Room ${room || '?'} does not exist or has expired.` : 'The stage cannot connect. Reload the source.')
    else if (status === 'offline') showNotice('Reconnecting')
    else showNotice('')
  },
})

function showNotice(msg: string): void {
  notice.textContent = msg
  notice.hidden = msg === ''
}

function view(): StageView | null {
  const s = snapshot
  if (!s) return null
  const r = s.game?.round
  const p = progress && r && progress.played === r.played ? progress : null
  const base = publicUrl ?? location.origin
  return {
    snap: s,
    timeLeft: conn.timeLeft(r),
    cutCount: r ? Math.max(p?.cutCount ?? 0, r.cutCount) : 0,
    hostCut: !!(r?.hostCut || p?.hostCut),
    viewersJoined: p?.viewersJoined ?? s.viewersJoined,
    botsJoined: p?.botsJoined ?? s.botsJoined,
    joinAddress: `${base.replace(/^https?:\/\//, '')}/${s.room}`,
    revealAge: performance.now() - revealStart,
  }
}

/** What the stage shows, in words (the screen reader, and the browser checks). */
function describe(v: StageView): string {
  const s = v.snap
  const r = s.game?.round
  switch (s.phase) {
    case 'lobby':
      return `Lobby. Join at ${v.joinAddress}. Room ${s.room}. ${viewersLine(v.viewersJoined, v.botsJoined)}.`
    case 'round-open':
    case 'final-open':
    case 'round-closed':
    case 'final-closed': {
      if (!r) return ''
      const state = r.open ? `${Math.ceil(v.timeLeft / 1000)} s left` : 'Cuts are in'
      const bots = s.game && s.game.bots > 0 ? ` ${viewersLine(s.game.n, s.game.bots)}.` : ''
      return `${roundTitle(r)}. ${state}. ${v.cutCount} of ${r.playerCount} cut. Host: ${v.hostCut ? 'cut locked' : r.open ? 'cutting' : 'no cut'}.${bots}`
    }
    case 'revealed': {
      const rv = s.game?.reveal
      if (!rv) return ''
      const head = rv.replay ? 'Nobody cut · new cake' : rv.next === 'final' ? 'Challenger found' : `${rv.advancing} advance`
      const seq = privilegeSequence(rv)
      return [`Round ${rv.number}: ${head}.`, ...(seq ? privilegeWords(seq, privilegeStep(v.revealAge)) : [])].join(' ')
    }
    case 'finished': {
      const f = s.game?.final
      if (!f) return ''
      const who = f.winner === 'host' ? 'Host wins' : f.winner === 'challenger' ? 'Challenger wins' : 'Shared win'
      const cap = f.capOn === 'host' ? 'The Host wears the cap.' : f.capOn === 'challenger' ? 'The Challenger wears the cap.' : 'Nobody wears the cap.'
      return `Final: ${who}. ${REASON_TEXT[f.reason] ?? ''}. ${cap}`
    }
  }
}

let lastLive = ''
function draw(): void {
  const v = view()
  if (!v) return
  const pen: Pen = { ctx: stage.ctx, palette: currentPalette(), font: currentFont() }
  stage.ctx.clearRect(0, 0, STAGE_W, STAGE_H)
  renderStage(pen, v)
  stage.overlay = (ctx, choice) => stageOverlay(ctx, choice, v, pen.palette)
  stage.present()
  const said = describe(v)
  if (said !== lastLive) {
    lastLive = said
    live.textContent = said
  }
}

// Redraw while a clock runs or a reveal sequence plays.
function tick(): void {
  const s = snapshot
  if (s?.game?.round?.open || (s?.phase === 'revealed' && performance.now() - revealStart < 8000)) draw()
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
redrawWhenFontsLoad(() => draw())
