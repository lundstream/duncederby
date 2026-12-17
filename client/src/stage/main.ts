/**
 * The stage page (/stage/<CODE>): add it as a browser source in streaming software (1280 x 720
 * shows it at 4x). It takes no input. The join address is built from PUBLIC_URL when the server
 * has one, otherwise from this page's own address.
 *
 * A reveal plays its sequence from the moment the server showed it (the snapshot says how long
 * ago), so a stage that reconnects during a reveal continues it instead of playing it again, and one
 * that loads later shows it settled. The painted Party stage shows a page that is loaded in the middle of a
 * reveal the settled result at once (studio/look.ts).
 *
 * On /tv the same page has no room yet: it waits to be set up from a phone (waiting.ts) and then becomes the
 * stage of the party, in place and on the same connection.
 */
import '../profile/style.ts'
import './stage.css'
import { showsCountdown } from '@duncederby/shared/game/contract.ts'
import { type HelloMessage, paths, type Progress, type StageSnapshot, roundTitle, viewersLine } from '@duncederby/shared/protocol.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import { Connection } from '../common/net.ts'
import type { QrMatrix } from '../common/qr.ts'
import { bare } from '../common/site.ts'
import type { Pen } from '../common/stage-draw.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette, fontReady, initTheme } from '../profile/theme.ts'
import { privilegeSequence, privilegeStep, privilegeWords } from './privilege.ts'
import { describeParty } from './party.ts'
import { describeWaiting, joinAddress } from './party-start.ts'
import { pixelQr, renderWaiting } from './party-start-pixel.ts'
import type { WaitingTv } from './waiting.ts'
import type { WaitingView } from './party-start.ts'
import { RevealClock } from './reveal-clock.ts'
import { STAGE_H, STAGE_W, type StageView, partyView, reasonText, renderLoading, renderStage, stageOverlay } from './render.ts'
import type { GameClient, StudioHook } from '../kit/contract.ts'
import { builtGames, gameNow, loadGame } from '../kit/games.ts'
import { prefersReducedMotion } from '../profile/motion.ts'
import { LOAD_WAIT_MS, type Look, LookLatch, pixelForced, SETTLED_MS, sceneEligible, sceneGames, sceneKey } from '../studio/look.ts'
import type { PartyStudio } from '../studio/party-studio.ts'

initTheme()

const host = document.getElementById('stage') as HTMLElement
const live = document.getElementById('live') as HTMLElement
const notice = document.getElementById('notice') as HTMLElement
const actions = document.getElementById('actions') as HTMLElement
const stage = new PixelStage(host, {
  width: STAGE_W,
  height: STAGE_H,
  maxHeight: () => window.innerHeight,
  className: 'stage__canvas',
  onFit: () => draw(),
})
stage.canvas.setAttribute('role', 'img')
stage.canvas.setAttribute('aria-describedby', 'live')

/** A TV that waits to be set up has no room yet. */
const isTv = /^\/tv\/?$/.test(location.pathname)
let room = isTv ? '' : (normalizeRoomCode(location.pathname.split('/')[2]) ?? '')
let snapshot: StageSnapshot | null = null
let progress: Progress | null = null
let publicUrl: string | null = null
/** How long the current reveal has been showing. */
const reveal = new RevealClock()

const waitingPart = isTv ? await import('./waiting.ts') : null
/** The waiting TV, until its party is opened; null on every room's stage. */
let tv: WaitingTv | null = null

const hello = (): HelloMessage => {
  if (!tv) return { role: 'stage', room }
  const display = tv.credential()
  return display ? { role: 'display', display } : { role: 'display' }
}

const conn = new Connection<StageSnapshot>(hello, {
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
  // The first snapshot can arrive before this answer: drawn again, now with the public address.
  joined(reply) {
    publicUrl = reply.publicUrl
    showNotice('')
    draw()
  },
  waiting(reply) {
    publicUrl = reply.publicUrl
    showNotice('')
    tv?.welcome(reply)
    draw()
  },
  status(status, error) {
    const refused = status === 'failed' ? tv?.refused(error) : null
    if (refused) {
      showNotice(refused)
      draw()
    } else if (status === 'failed' && error === 'ended') partyEnded()
    else if (status === 'failed')
      showNotice(error === 'no-room' ? `Room ${room || '?'} does not exist or has expired.` : 'The stage cannot connect. Reload the source.')
    else if (status === 'offline') showNotice('Reconnecting')
    else showNotice('')
  },
})

if (waitingPart) {
  tv = waitingPart.waitingTv({
    conn,
    actions,
    changed: () => draw(),
    paired(code) {
      // From here on this page is the room's stage; a reload comes back to it.
      room = code
      tv?.done()
      tv = null
      history.replaceState(null, '', `${paths.stage(code)}${location.search}`)
    },
    preload(games) {
      for (const id of games) {
        void loadGame(id).then(() => {
          if (!forcedPixel) askForGame(id)
          draw()
        })
      }
    },
  })
}

/** The host ended the party: the last picture stays, with the way to the next one. */
function partyEnded(): void {
  showNotice('This party has ended.')
  notice.classList.add('stage__notice--calm')
  const next = document.createElement('a')
  next.className = 'btn'
  next.href = paths.tv
  next.textContent = 'Start a party'
  actions.replaceChildren(next)
  actions.hidden = false
  next.focus()
}

/* ---------- The painted Party studio (studio/): optional, and never needed ---------- */

const forcedPixel = pixelForced(location.search)
const latch = new LookLatch()
/** The painted renderer once its code, its whole set of art and the font are ready; null: the pixel stage. */
let studio: PartyStudio | null = null
let studioAsked = false
/** The art, the code or the painting failed: there will be no painted stage on this page. */
let studioFailed = false
const hooks = new Map<string, StudioHook>()
const hooksAsked = new Set<string>()
const hooksFailed = new Set<string>()
const built = new Set(builtGames())

/** Whether a game opts in; null until its browser part is here to say so. */
const optsIn = (id: string): boolean | null => {
  const g = gameNow(id)
  return g ? g.studio !== undefined : built.has(id) ? null : false
}

/**
 * Asks for the painted studio on a Party TV whose playlist holds a game that opts in, and nowhere
 * else. The same files are asked for whatever happens in the room. If any of it fails, the match
 * goes on with the pixel stage.
 */
function askForStudio(s: StageSnapshot): void {
  if (forcedPixel || s.format !== 'points') return
  for (const id of new Set(s.playlist)) askForGame(id)
}

/** One game's painted part, and with the first of them the studio itself. */
function askForGame(id: string): void {
  const load = gameNow(id)?.studio
  if (!load || hooksAsked.has(id)) return
  hooksAsked.add(id)
  load().then(
    (hook) => {
      hooks.set(id, hook)
      draw()
    },
    () => {
      hooksFailed.add(id)
      draw()
    },
  )
  if (studioAsked) return
  studioAsked = true
  Promise.all([import('../studio/party-studio.ts'), import('../studio/art.ts').then((m) => m.loadStudioArt()), fontReady()]).then(
    ([m, art]) => {
      if (art) studio = new m.PartyStudio(art)
      else studioFailed = true
      draw()
    },
    () => {
      studioFailed = true
      draw()
    },
  )
}

/** The look of this moment's scene. */
function lookOf(s: StageSnapshot): Look {
  const games = sceneGames(s)
  return latch.next(
    {
      key: sceneKey(s),
      phase: s.phase,
      eligible: forcedPixel ? false : sceneEligible(s, optsIn),
      ready: studio !== null && games.every((id) => hooks.has(id)),
      failed: studioFailed || games.some((id) => hooksFailed.has(id)),
    },
    performance.now(),
  )
}

/** The reveal's age in the painted frame drawn last. */
let paintedAge = 0
/** The page's font is here (or never will be): the loading words can be written. */
let fontHere = false
void fontReady().then(() => {
  fontHere = true
  if (host.dataset.look === 'loading') draw()
})

/** Draws the painted picture; false when it could not be drawn and the pixel stage must. */
function drawPainted(v: StageView): boolean {
  const s = v.snap
  const own = s.phase === 'lobby' || s.phase === 'finished' ? null : (hooks.get(sceneGames(s)[0] ?? '') ?? null)
  const painter = studio
  if (!painter) return false
  // A page that came to a released round never plays it: it starts where the sequence ends.
  const age = s.phase === 'revealed' && latch.cameLate ? Math.max(v.revealAge, SETTLED_MS) : v.revealAge
  let words: string | null = null
  let failed = false
  stage.overlay = (ctx, choice) => {
    try {
      words = painter.draw(ctx, choice, { ...partyView(v), revealAge: age }, own, prefersReducedMotion())
    } catch {
      failed = true
    }
  }
  stage.present()
  if (failed) {
    // Never a blank or half-drawn stage: the pixel renderer takes over for good.
    studio = null
    studioFailed = true
    return false
  }
  paintedAge = age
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
    joinAddress: `${bare(base)}/${s.room}`,
    origin: bare(base),
    qr: joinQr(s, base),
    revealAge: reveal.age(performance.now()),
    titles: s.playlist.map((p) => gameNow(p)?.facts.title ?? p),
  }
}

let joinCode: { address: string; qr: QrMatrix | null } | null = null
/** The join code of a party opened from a TV, while there is a seat to join for. The encoder is fetched when it is first needed. */
function joinQr(s: StageSnapshot, base: string): QrMatrix | null {
  if (!s.party || s.phase !== 'lobby' || s.party.seated >= s.party.max) return null
  const address = joinAddress(base, s.room)
  if (joinCode?.address !== address) {
    const made: typeof joinCode = { address, qr: null }
    joinCode = made
    void import('../common/qr-encode.ts').then((m) => {
      made.qr = m.qrMatrix(address)
      draw()
    })
  }
  return joinCode.qr
}

/** When this page began to wait for the painted studio. */
const opened = performance.now()

/** A TV without a room: the setup code in the painted studio, or on the pixel stage if that fails or takes too long. */
function drawWaiting(w: WaitingView | null): void {
  stage.ctx.clearRect(0, 0, STAGE_W, STAGE_H)
  const painter = studio
  if (w && painter) {
    let failed = false
    stage.overlay = (ctx, choice) => {
      try {
        painter.drawWaiting(ctx, choice, w)
      } catch {
        failed = true
      }
    }
    stage.present()
    if (!failed) {
      host.dataset.look = 'painted'
      say(describeWaiting(w))
      return
    }
    studio = null
    studioFailed = true
    stage.ctx.clearRect(0, 0, STAGE_W, STAGE_H)
  }
  const pen: Pen = { ctx: stage.ctx, palette: currentPalette(), font: currentFont() }
  if (!w || (!forcedPixel && !studioFailed && performance.now() - opened < LOAD_WAIT_MS)) {
    host.dataset.look = 'loading'
    const refused = conn.status === 'failed'
    renderLoading(pen, fontHere && !refused)
    stage.overlay = null
    stage.present()
    if (!refused) say('Loading the stage.')
    return
  }
  host.dataset.look = 'pixel'
  renderWaiting(pen, w)
  stage.overlay = (ctx, choice) => pixelQr(ctx, choice, w.qr, 'setup')
  stage.present()
  say(describeWaiting(w))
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
      const state = r.open
        ? showsCountdown(v.game?.facts)
          ? `${Math.ceil(v.timeLeft / 1000)} s left`
          : 'Open'
        : `${entries.charAt(0).toUpperCase()}${entries.slice(1)} are in`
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
  if (!v) {
    if (tv) drawWaiting(tv.view())
    return
  }
  askForStudio(v.snap)
  stage.ctx.clearRect(0, 0, STAGE_W, STAGE_H)
  const look = lookOf(v.snap)
  host.dataset.look = look
  if (look === 'painted') {
    if (drawPainted(v)) return
    host.dataset.look = 'pixel'
  }
  const pen: Pen = { ctx: stage.ctx, palette: currentPalette(), font: currentFont() }
  if (look === 'loading') {
    renderLoading(pen, fontHere)
    stage.overlay = null
    stage.present()
    say('Loading the stage.')
    return
  }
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
// clock's digits, so it is drawn once a second (a snapshot or a lock draws it too). A painted reveal is
// drawn until the first frame after its last movement, and then left alone.
function tick(): void {
  const s = snapshot
  const r = s?.game?.round
  const look = host.dataset.look
  const out = s?.phase === 'revealed' || s?.phase === 'finished'
  if (look === 'loading') {
    if (tv ? tv.view() && performance.now() - opened >= LOAD_WAIT_MS : latch.expired(performance.now())) draw()
  } else if (out && look === 'painted') {
    if (paintedAge < (studio?.settledAtMs ?? 0)) draw()
  } else if (r?.open && look === 'painted') {
    const second = Math.ceil(conn.timeLeft(r) / 1000)
    if (second !== drawnSecond) {
      drawnSecond = second
      draw()
    }
  } else if (r?.open || (out && reveal.age(performance.now()) < 8000)) draw()
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
// A tab that comes back shows the present moment at once, before its next animation frame.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') draw()
})
redrawWhenFontsLoad(() => draw())
