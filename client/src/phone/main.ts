/**
 * The phone page (/<CODE>): join by link with no typing, then follow the game.
 *
 * The phone is the player's clock: a stream can be many seconds behind, so a viewer never needs
 * it to know when to play. Each round the phone gives its own start cue (a bright band and a short
 * vibration), its own countdown and its own confirmation (only after the server acknowledged the
 * submission). At the visible zero it stops taking one.
 *
 * While a round the player plays is open, the round's game takes the screen (its `mountInput`);
 * every other moment the phone draws the format's screen with the game's picture.
 *
 * The phone that opened a party from a TV is its host. The server recognizes it and says so; this page then
 * says hello again as the host and loads the host's part (host.ts), on that phone alone.
 */
import '../profile/style.ts'
import './phone.css'
import { C2S, type Snapshot } from '@duncederby/shared/protocol.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import { Connection, SubmitSender, deviceToken, sendAct } from '../common/net.ts'
import { hostState, savedName, saveName } from '../common/site.ts'
import type { Pen } from '../common/stage-draw.ts'
import type { GameClient, InputHandle, RoundPicture } from '../kit/contract.ts'
import { gameNow, loadGame } from '../kit/games.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette, initTheme } from '../profile/theme.ts'
import type { HostPhone } from './host.ts'
import { partyIntro } from './points-view.ts'
import { PHONE_H, PHONE_W, type PhoneDraw, phoneOverlay, renderPhone } from './render.ts'
import { type PhoneScreen, phoneScreen, roundIntro } from './view.ts'

initTheme()

/** How long the start cue shows. */
const CUE_MS = 1500

const host = document.getElementById('stage') as HTMLElement
const inputHost = document.getElementById('input') as HTMLElement
const live = document.getElementById('live') as HTMLElement
const $ = (id: string): HTMLElement | null => document.getElementById(id)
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
/** The round the phone last saw: its session (game id) and number. A new session restarts at round 0. */
let seen = ''
let cueUntil = 0
/** The game input mounted for the open round, and the round it is for. */
let input: { handle: InputHandle; key: string } | null = null

/** The round of a snapshot as "session|number", or '' without one. */
const keyOf = (s: Snapshot | null): string => (s?.game?.round ? `${s.game.id}|${s.game.round.played}` : '')

const conn = new Connection<Snapshot>(() => ({ role: 'viewer', token: deviceToken(), room }), {
  state(s) {
    snapshot = s
    const r = s.game?.round
    if (r && keyOf(s) !== seen) {
      seen = keyOf(s)
      // A round this phone plays has just reached it: the start cue.
      if (r.open && r.youPlay && !r.yours && conn.timeLeft(r) > 1000) {
        cueUntil = performance.now() + CUE_MS
        try {
          // Browsers only allow vibration after the page has had a tap; asking earlier logs an error.
          if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(120)
        } catch {
          // Not allowed or not supported: the band is the cue.
        }
      }
    }
    sender.sync(r, r?.yours ?? null, s.game?.id ?? '')
    if (!r || r.played !== lockedIn.played || s.game?.id !== lockedIn.game) lockedIn = { game: s.game?.id ?? '', played: r?.played ?? -1, count: 0 }
    lockedIn.count = Math.max(lockedIn.count, r?.lockedCount ?? 0)
    if (s.party) wordsOfParty(s.room)
    syncName()
    // Load the game's screens as soon as the room names it (in the lobby already).
    const id = r?.game ?? s.next
    if (!gameNow(id)) void loadGame(id).then(() => draw())
    draw()
  },
  progress(p) {
    if (p.played === lockedIn.played) lockedIn.count = Math.max(lockedIn.count, p.lockedCount)
    draw()
  },
  status(status, error) {
    if (status === 'failed' && error === 'host-phone') void becomeHost()
    // A restarted server wants a new token with the same grant: ask once. A grant that is gone stays gone.
    else if (status === 'failed' && error === 'not-trusted' && hostPhone && !asked) {
      asked = true
      void hostState().then(
        (s) => (s.trusted ? becomeHost() : undefined),
        () => undefined,
      )
    } else if (status === 'online') asked = false
    draw()
  },
  joined(reply) {
    // Rooms with names: ask for one first (the last name used on this device is offered).
    nameAsked = reply.needsName === true
    syncName()
  },
})
/** The live count of entries in the round on screen. */
let lockedIn = { game: '', played: -1, count: 0 }
const sender = new SubmitSender(conn as Connection<unknown>, () => draw())

/* ---------- The host's phone of a party ---------- */

let hostPhone: HostPhone | null = null
/** A new token was asked for since the last time this phone was let in. */
let asked = false

/** The server knows this phone as the party's host: say hello again as that, with the token for its grant. */
async function becomeHost(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    try {
      const [state, part] = await Promise.all([hostState(), import('./host.ts')])
      hostPhone ??= part.mountHost(conn, document.querySelector('.phone') as HTMLElement)
      // Not trusted any more (forgotten in another tab): the next hello makes it an ordinary phone.
      if (state.trusted) conn.setHello(() => ({ role: 'host', room, csrf: state.csrf ?? '' }))
      else conn.setHello(() => ({ role: 'viewer', token: deviceToken(), room }))
      conn.retry()
      return
    } catch {
      await new Promise((r) => setTimeout(r, 800))
    }
  }
  draw()
}

/* ---------- The name (rooms with names) ---------- */

const nameForm = document.getElementById('name-form') as HTMLFormElement
const nameInput = document.getElementById('name') as HTMLInputElement
const nameError = document.getElementById('name-error') as HTMLElement
/** The server asked for a name when it let this phone in (rooms with names). */
let nameAsked = false
/** The form is on the screen. */
let needsName = false

/**
 * Whether to ask for a name now. In a party opened from a TV a name takes a seat, so there the latest snapshot
 * alone decides: whoever has no seat is asked while there is room. The snapshot and the answer to the
 * hello can arrive in either order.
 */
function asksName(): boolean {
  const p = snapshot?.party
  return p ? !p.hosting && !p.seated && !p.full : nameAsked
}

function syncName(): void {
  const ask = asksName()
  if (ask === needsName) return
  needsName = ask
  nameForm.hidden = !ask
  if (!ask) {
    draw()
    return
  }
  host.hidden = true
  inputHost.hidden = true
  if (!nameInput.value) nameInput.value = savedName()
  nameInput.focus()
}

/** The form in a party's words. */
function wordsOfParty(code: string): void {
  if (!nameForm.classList.contains('phone__name--party')) {
    nameForm.classList.add('phone__name--party')
    nameInput.parentElement?.after($('name-hint') as HTMLElement)
  }
  ;($('name-title') as HTMLElement).textContent = `Join ${code}`
  ;($('name-label') as HTMLElement).hidden = false
  ;($('name-hint') as HTMLElement).textContent = 'Shown to everyone · Up to 12 characters'
  ;($('name-submit') as HTMLElement).textContent = 'Join party'
}

nameForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  nameError.hidden = true
  const reply = await conn.action<{ label: string }>(C2S.name, { name: nameInput.value })
  if (!reply?.ok) {
    const error = reply && !reply.ok ? reply.error : null
    nameError.textContent =
      error === 'bad-name'
        ? 'Type a name, up to 12 characters.'
        : error === 'room-full' && snapshot?.party
          ? 'This party is full.'
          : 'That did not work. Try again.'
    nameError.hidden = false
    return
  }
  saveName(nameInput.value)
  // In a party the snapshot with the seat follows at once and closes the form.
  nameAsked = false
  syncName()
})

function round() {
  return snapshot?.game?.round ?? null
}

function game(): GameClient | null {
  return gameNow(round()?.game ?? snapshot?.next)
}

function screen(): PhoneScreen {
  return phoneScreen(snapshot, { status: conn.status, error: conn.error, locked: sender.state === 'locked', lockedCount: lockedIn.count }, game())
}

/** The game's picture for the format's screen: the task while watching, the outcome after a reveal. */
function picture(s: PhoneScreen): RoundPicture | null {
  const g = snapshot?.game
  const sc = s.scene
  if (sc.kind === 'task' && g?.round) {
    return { task: g.round.task, show: null, marks: [], others: null, stopAt: null, locked: g.round.yours ?? null, winnerLabel: null }
  }
  if (sc.kind === 'result') {
    const src = g?.points ? g.points.reveal : sc.final ? g?.final : g?.reveal
    if (!src) return null
    return { task: src.task, show: src.show, marks: sc.marks, others: sc.others, stopAt: null, locked: null, winnerLabel: null }
  }
  return null
}

/** Mounts the game's input while the player's round is open; removes it otherwise. */
function syncInput(s: PhoneScreen): void {
  const r = round()
  const g = game()
  const want = s.scene.kind === 'input' && r && g ? keyOf(snapshot) : null
  if (input && input.key !== want) {
    input.handle.destroy()
    input = null
  }
  inputHost.hidden = want === null
  host.hidden = want !== null
  if (want === null || input || !r || !g) return
  const intro = snapshot?.format === 'points' ? partyIntro(r.number, snapshot.game?.points?.rounds) : roundIntro(r, g)
  const key = want
  input = {
    key,
    handle: g.mountInput(inputHost, {
      surface: 'phone',
      task: r.task,
      locked: () => sender.locked,
      lockState: () => sender.state,
      timeLeft: () => conn.timeLeft(round()),
      durationMs: r.durationMs,
      tv: snapshot?.format === 'points',
      cue: () => performance.now() < cueUntil,
      intro,
      mine: () => (keyOf(snapshot) === key ? (round()?.mine ?? null) : null),
      checkpointsMs: r.checkpointsMs,
      act: (action) => sendAct(conn as Connection<unknown>, r.played, action),
      notes: () => (conn.status === 'offline' ? ['Connection lost. Reconnecting.'] : []),
      lock: (submission) => {
        const now = round()
        if (now && keyOf(snapshot) === key && conn.timeLeft(now) > 0) sender.send(r.played, submission)
      },
      say: (t) => {
        if (live.textContent !== t) live.textContent = t
      },
    }),
  }
}

let lastLive = ''
function draw(): void {
  const s = screen()
  const over = conn.status === 'failed'
  if (needsName && !over) return
  nameForm.hidden = true
  // The host's lobby has the whole screen; the bar lies over the others.
  if (hostPhone?.update(over ? null : snapshot)) {
    host.hidden = true
    inputHost.hidden = true
    return
  }
  syncInput(s)
  if (input) {
    input.handle.update()
    return
  }
  const r = round()
  const d: PhoneDraw = { screen: s, game: game(), picture: picture(s), timeLeft: conn.timeLeft(r), duration: r?.durationMs ?? 1 }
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
