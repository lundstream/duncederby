/**
 * The host's phone in a party opened from a TV: the lobby with the roster and "Start game", and during a
 * match one action at the bottom at the right moment, over the same screens every player has. Loaded
 * on the host's phone only.
 *
 * Every action names the round or the game it means, so the server ignores one that comes twice or too
 * late. A new action also waits a moment before it can be pressed: it can appear where the finger
 * already is, and a double tap must not skip a screen.
 */
import '../common/entry.css'
import './host.css'
import { C2S, type ErrorCode, type PartyHosting, type Snapshot } from '@duncederby/shared/protocol.ts'
import type { Connection } from '../common/net.ts'
import { type HostAction, hostAction, shortfall } from './host-view.ts'

/** A new action cannot be pressed for this long (the server's own pause between two steps is shorter). */
const GUARD_MS = 900
/** After a press nothing on the page takes a touch for this long: the round it opens puts the cake under the same finger. */
const SHIELD_MS = 500

export interface HostPhone {
  /** Brings the lobby or the bar in line with a snapshot; null hides both. Returns whether the lobby has the screen. */
  update(s: Snapshot | null): boolean
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

const WHY: Partial<Record<ErrorCode, string>> = {
  'too-few-players': 'A party needs at least three players.',
  'game-hidden': 'This game is not available right now.',
  'room-full': 'All seats are taken.',
  'not-trusted': 'Hosting is locked on this phone.',
  'too-soon': 'One moment, then press again.',
  'rate-limited': 'One moment, then press again.',
}

export function mountHost(conn: Connection<Snapshot>, root: HTMLElement): HostPhone {
  const lobby = el('section', 'entry host-lobby panel stack')
  lobby.id = 'host-lobby'
  lobby.hidden = true
  const bar = el('div', 'host-bar')
  bar.id = 'host-bar'
  bar.hidden = true

  /* ---------- The lobby ---------- */

  const where = el('p', '')
  const count = el('h2', '')
  count.id = 'host-count'
  const roster = el('ol', 'host-lobby__roster')
  roster.id = 'host-roster'
  const start = el('button', 'btn entry__main', 'Start game')
  start.type = 'button'
  start.id = 'host-start'
  const why = el('p', 'entry__hint')
  why.id = 'host-why'
  why.setAttribute('aria-live', 'polite')
  const tools = el('section', 'host-lobby__tools stack')
  tools.id = 'host-tools'
  const endLobby = el('button', 'entry__quiet', 'End party')
  endLobby.type = 'button'
  lobby.append(el('h1', '', "You're hosting"), where, count, roster, start, why, tools, endLobby)

  /* ---------- The bar ---------- */

  const primary = el('button', 'btn host-bar__main')
  primary.type = 'button'
  primary.id = 'host-action'
  const endBar = el('button', 'btn btn--secondary host-bar__end', 'End party')
  endBar.type = 'button'
  endBar.id = 'host-end'
  const note = el('p', 'host-bar__note')
  note.setAttribute('role', 'alert')
  note.hidden = true
  const missing = el('p', 'host-bar__note')
  missing.id = 'host-missing'
  missing.hidden = true
  bar.append(note, missing, primary, endBar)

  /* ---------- End party, in two steps ---------- */

  const dialog = el('dialog', 'host-dialog panel stack')
  dialog.id = 'host-dialog'
  dialog.setAttribute('aria-labelledby', 'host-dialog-title')
  const title = el('h2', '', 'End this party for everyone?')
  title.id = 'host-dialog-title'
  const yes = el('button', 'btn btn--accent entry__main', 'End party')
  yes.type = 'button'
  yes.id = 'host-end-yes'
  const no = el('button', 'btn btn--secondary entry__main', 'Keep playing')
  no.type = 'button'
  no.id = 'host-end-no'
  dialog.append(title, yes, no)
  const shield = el('div', 'host-shield')
  shield.id = 'host-shield'
  shield.hidden = true
  root.append(lobby, bar, dialog, shield)

  let snapshot: Snapshot | null = null
  let busy = false
  /** The action on the button, and when it may be pressed. */
  let shown = ''
  let readyAt = 0

  let fade = 0
  /** Says why a press did nothing; gone after a while, so that it never outlives its reason. */
  const say = (text: string): void => {
    window.clearTimeout(fade)
    note.textContent = text
    note.hidden = text === ''
    if (!lobby.hidden) why.textContent = text
    if (text)
      fade = window.setTimeout(() => {
        say('')
        paint()
      }, 4000)
  }

  async function send(event: string, payload?: unknown): Promise<boolean> {
    if (busy) return false
    busy = true
    say('')
    paint()
    const reply = await conn.action(event, payload)
    busy = false
    if (!reply) say('No answer. Press again when the connection is back.')
    // "Wrong phase" is a press for something that has already happened: nothing to say.
    else if (!reply.ok && reply.error !== 'wrong-phase') say(WHY[reply.error] ?? 'That did not work. Try again.')
    paint()
    return reply?.ok === true
  }

  function run(a: HostAction | null): void {
    const g = snapshot?.game
    if (!a || performance.now() < readyAt) return
    shield.hidden = false
    window.setTimeout(() => {
      shield.hidden = true
    }, SHIELD_MS)
    if (a.kind === 'start') void send(C2S.start)
    else if (!g) return
    else if (a.kind === 'again') void send(C2S.playAgain, { game: g.id })
    else if (g.round) void send(a.kind === 'results' ? C2S.reveal : C2S.next, { game: g.id, played: g.round.played })
  }

  start.addEventListener('click', () => run(hostAction(snapshot)))
  primary.addEventListener('click', () => run(hostAction(snapshot)))
  const ask = (): void => dialog.showModal()
  endLobby.addEventListener('click', ask)
  endBar.addEventListener('click', ask)
  no.addEventListener('click', () => dialog.close())
  yes.addEventListener('click', () => {
    dialog.close()
    void send(C2S.endParty)
  })

  /** Dev only (the server says so): test bots on free seats, to try a party alone. */
  function paintTools(h: PartyHosting): void {
    if (h.testBots === null) {
      tools.replaceChildren()
      tools.hidden = true
      return
    }
    tools.hidden = false
    const free = h.testBots
    if (!tools.firstChild) {
      const one = el('button', 'btn btn--secondary', 'Add a test bot')
      const all = el('button', 'btn btn--secondary', 'Fill all seats')
      one.type = all.type = 'button'
      one.id = 'host-bot-one'
      all.id = 'host-bot-all'
      one.addEventListener('click', () => void send(C2S.addBots, { count: 1 }))
      all.addEventListener('click', () => void send(C2S.addBots, { count: snapshot?.party?.hosting?.testBots ?? 1 }))
      const row = el('p', 'cluster')
      row.append(one, all)
      tools.append(el('h2', '', 'Test tools'), row, el('p', 'entry__hint'))
    }
    for (const b of tools.querySelectorAll('button')) b.disabled = busy || free < 1
    const hint = tools.querySelector('.entry__hint')
    if (hint) hint.textContent = free ? `${free} free ${free === 1 ? 'seat' : 'seats'}. Test bots play every round.` : 'Every seat is taken.'
  }

  function paintLobby(s: Snapshot, h: PartyHosting): void {
    where.textContent = `Room ${s.room} · ${h.pack}`
    count.textContent = `${h.seated} of ${h.max} players`
    roster.replaceChildren(
      ...h.seats.flatMap((seat) => {
        if (!seat) return []
        const li = el('li', '', seat.label)
        if (seat.host) li.append(' ', el('span', 'badge badge--primary', 'Host'))
        return [li]
      }),
    )
    start.disabled = busy || h.missing > 0 || conn.status !== 'online'
    if (conn.status !== 'online') why.textContent = 'Connection lost. Reconnecting.'
    else if (!busy && note.hidden) why.textContent = h.missing > 0 ? shortfall(h.missing) : 'Everyone here? Start when you are ready.'
    paintTools(h)
  }

  function paint(): void {
    const s = snapshot
    const h = s?.party?.hosting
    const inLobby = !!s && !!h && s.phase === 'lobby'
    lobby.hidden = !inLobby
    const a = hostAction(s)
    bar.hidden = !h || inLobby || !a
    if (!s || !h) return
    if (inLobby) {
      paintLobby(s, h)
      return
    }
    if (!a) return
    const key = `${a.kind}|${s.game?.id ?? ''}|${s.game?.round?.played ?? ''}`
    if (key !== shown) {
      shown = key
      readyAt = performance.now() + GUARD_MS
      say('')
      window.setTimeout(paint, GUARD_MS + 20)
    }
    primary.textContent = a.label
    primary.disabled = busy || performance.now() < readyAt || conn.status !== 'online' || (a.kind === 'again' && h.missing > 0)
    endBar.hidden = a.kind !== 'again'
    const lacking = a.kind === 'again' && h.missing > 0
    missing.textContent = lacking ? shortfall(h.missing) : ''
    missing.hidden = !lacking
  }

  return {
    update(s) {
      snapshot = s
      if (!s && dialog.open) dialog.close()
      paint()
      return !lobby.hidden
    },
  }
}
