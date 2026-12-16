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
import { currentFont, currentPalette, fontReady, initTheme } from '../profile/theme.ts'
import { privilegeSequence, privilegeStep, privilegeWords } from './privilege.ts'
import { describeParty } from './party.ts'
import { RevealClock } from './reveal-clock.ts'
import { STAGE_H, STAGE_W, type StageView, partyView, reasonText, renderStage, stageOverlay } from './render.ts'
import type { GameClient, StudioHook } from '../kit/contract.ts'
import { gameNow, loadGame } from '../kit/games.ts'
import { prefersReducedMotion } from '../profile/motion.ts'
import { LookLatch, pixelForced, SETTLED_MS, sceneEligible, sceneGames, sceneKey } from '../studio/look.ts'
import type { PartyStudio } from '../studio/party-studio.ts'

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
/** How long the current reveal has been showing. */
const reveal = new RevealClock()

const conn = new Connection<StageSnapshot>(() => ({ role: 'stage', room }), {
  state(s) {
    snapshot = s
    reveal.read(s, performance.now())
    if (progress && s.game?.round && progress.played !== s.game.round.played) progress = null
    const id = s.game?.round?.game ?? s.next
    for (const p of s.playlist) if (!gameNow(p)) void loadGame(p).then(() => draw())
    if (!gameNow(id)) void loadGame(id).then(() => draw())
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

/* ---------- The painted Party studio (studio/): optional, and never needed ---------- */

const forcedPixel = pixelForced(location.search)
const latch = new LookLatch()
/** The painted renderer once its code, its whole set of art and the font are ready; null: the pixel stage. */
let studio: PartyStudio | null = null
let studioAsked = false
const hooks = new Map<string, StudioHook>()
const hooksAsked = new Set<string>()

const optsIn = (id: string): boolean => gameNow(id)?.studio !== undefined

/**
 * Asks for the painted studio on a Party TV whose playlist holds a game that opts in, and nowhere
 * else. The same files are asked for whatever happens in the room. If any of it fails, the match
 * goes on with the pixel stage.
 */
function askForStudio(s: StageSnapshot): void {
  if (forcedPixel || s.format !== 'points') return
  for (const id of new Set(s.playlist)) {
    const load = gameNow(id)?.studio
    if (!load || hooksAsked.has(id)) continue
    hooksAsked.add(id)
    load().then(
      (hook) => {
        hooks.set(id, hook)
        draw()
      },
      () => undefined,
    )
    if (studioAsked) continue
    studioAsked = true
    Promise.all([import('../studio/party-studio.ts'), import('../studio/art.ts').then((m) => m.loadStudioArt()), fontReady()]).then(
      ([m, art]) => {
        if (!art) return
        studio = new m.PartyStudio(art)
        draw()
      },
      () => undefined,
    )
  }
}

/** Draws the painted picture if this scene is painted; false when the pixel stage must draw. */
function drawPainted(v: StageView): boolean {
  const s = v.snap
  const games = sceneGames(s)
  const own = s.phase === 'lobby' || s.phase === 'finished' ? null : (hooks.get(games[0] ?? '') ?? null)
  const ready = studio !== null && games.every((id) => hooks.has(id))
  const settled = (s.phase === 'revealed' || s.phase === 'finished') && v.revealAge >= SETTLED_MS
  const look = latch.next({ key: sceneKey(s), phase: s.phase, eligible: !forcedPixel && sceneEligible(s, optsIn), ready, settled })
  host.dataset.look = look
  const painter = studio
  if (look !== 'painted' || !painter) return false
  let words: string | null = null
  let failed = false
  stage.overlay = (ctx, choice) => {
    try {
      words = painter.draw(ctx, choice, partyView(v), own, prefersReducedMotion())
    } catch {
      failed = true
    }
  }
  stage.present()
  if (failed) {
    // Never a blank or half-drawn stage: the pixel renderer takes over for good.
    studio = null
    host.dataset.look = 'pixel'
    return false
  }
  say(words ?? describe(v))
  return true
}

function showNotice(msg: string): void {
  notice.textContent = msg
  notice.hidden = msg === ''
}

function game(): GameClient | null {
  const s = snapshot
  return gameNow(s?.game?.round?.game ?? s?.next)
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
    lockedCount: r ? Math.max(p?.lockedCount ?? 0, r.lockedCount) : 0,
    hostLocked: !!(r?.hostLocked || p?.hostLocked),
    game: game(),
    viewersJoined: p?.viewersJoined ?? s.viewersJoined,
    botsJoined: p?.botsJoined ?? s.botsJoined,
    joinAddress: `${base.replace(/^https?:\/\//, '')}/${s.room}`,
    revealAge: reveal.age(performance.now()),
    titles: s.playlist.map((p) => gameNow(p)?.facts.title ?? p),
  }
}

/** What the stage shows, in words (the screen reader, and the browser checks). */
function describe(v: StageView): string {
  if (v.snap.format === 'points') return describeParty(partyView(v))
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
      const w = v.game?.words
      const entries = w?.entries ?? 'entries'
      const state = r.open ? `${Math.ceil(v.timeLeft / 1000)} s left` : `${entries.charAt(0).toUpperCase()}${entries.slice(1)} are in`
      const bots = s.game && s.game.bots > 0 ? ` ${viewersLine(s.game.n, s.game.bots)}.` : ''
      const host = v.hostLocked ? (w?.locked ?? 'locked') : r.open ? (w?.playing ?? 'playing') : (w?.none ?? 'no entry')
      return `${roundTitle(r)}. ${state}. ${v.lockedCount} of ${r.playerCount} ${w?.entered ?? 'in'}. Host: ${host.toLowerCase()}.${bots}`
    }
    case 'revealed': {
      const rv = s.game?.reveal
      if (!rv) return ''
      const head = rv.replay ? (v.game?.words.replay ?? 'Not enough entries · new round') : rv.next === 'final' ? 'Challenger found' : `${rv.advancing} advance`
      const seq = privilegeSequence(rv, v.game)
      return [`Round ${rv.number}: ${head}.`, ...(seq ? privilegeWords(seq, privilegeStep(v.revealAge)) : [])].join(' ')
    }
    case 'finished': {
      const f = s.game?.final
      if (!f) return ''
      const who = f.winner === 'host' ? 'Host wins' : f.winner === 'challenger' ? 'Challenger wins' : 'Shared win'
      const cap = f.capOn === 'host' ? 'The Host wears the cap.' : f.capOn === 'challenger' ? 'The Challenger wears the cap.' : 'Nobody wears the cap.'
      return `Final: ${who}. ${reasonText(f.reason, v.game)}. ${cap}`
    }
  }
}

let lastLive = ''
function draw(): void {
  const v = view()
  if (!v) return
  askForStudio(v.snap)
  stage.ctx.clearRect(0, 0, STAGE_W, STAGE_H)
  if (drawPainted(v)) return
  const pen: Pen = { ctx: stage.ctx, palette: currentPalette(), font: currentFont() }
  renderStage(pen, v)
  stage.overlay = (ctx, choice) => stageOverlay(ctx, choice, v, pen.palette)
  stage.present()
  say(describe(v))
}

function say(words: string): void {
  if (words === lastLive) return
  lastLive = words
  live.textContent = words
}

/** The second the painted clock showed last. */
let drawnSecond = -1
// Redraw while a clock runs or a reveal sequence plays. The painted play moves nothing but the
// clock's digits, so it is drawn once a second (a snapshot or a lock draws it too).
function tick(): void {
  const s = snapshot
  const r = s?.game?.round
  if (r?.open && host.dataset.look === 'painted') {
    const second = Math.ceil(conn.timeLeft(r) / 1000)
    if (second !== drawnSecond) {
      drawnSecond = second
      draw()
    }
  } else if (r?.open || ((s?.phase === 'revealed' || s?.phase === 'finished') && reveal.age(performance.now()) < 8000)) draw()
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
// A tab that comes back shows the present moment at once, before its next animation frame.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') draw()
})
redrawWhenFontsLoad(() => draw())
