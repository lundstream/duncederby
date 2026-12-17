/**
 * The waiting TV (/tv): what its page adds to the stage. It asks the server for a code, shows its two buttons
 * and follows the code's fate. When a phone opens the party, the server makes this same connection the
 * stage of the new room, and the page goes on as that stage without loading anything again.
 *
 * The page keeps the TV's credential in memory alone. A reload before the set-up simply shows a new
 * code; after it, the address is the room's stage, which needs no credential.
 */
import { C2S, type DisplayState, type DisplayWelcome, type ErrorCode, S2C, type StageSnapshot } from '@duncederby/shared/protocol.ts'
import type { Connection } from '../common/net.ts'
import { bare } from '../common/site.ts'
import { qrMatrix } from '../common/qr-encode.ts'
import { setupAddress, WAITING, type WaitingView } from './party-start.ts'

export interface WaitingTv {
  /** What the TV shows now; null before the server has answered. */
  view(): WaitingView | null
  welcome(w: DisplayWelcome): void
  /** The server refused: the words for it, or null when it is not this page's matter. */
  refused(error: ErrorCode | undefined): string | null
  credential(): string | undefined
  /** The waiting is over: its buttons go away. */
  done(): void
}

export interface WaitingOptions {
  conn: Connection<StageSnapshot>
  actions: HTMLElement
  changed(): void
  paired(room: string): void
  /** Ids of the games a party plays: fetched meanwhile, so the lobby is there at once. */
  preload(games: readonly string[]): void
}

function button(text: string, cls: string, press: () => void): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = `btn ${cls}`
  b.textContent = text
  b.addEventListener('click', press)
  return b
}

export function waitingTv(o: WaitingOptions): WaitingTv {
  let credential: string | undefined
  let base = location.origin
  let view: WaitingView | null = null
  let expiry = 0
  let asking = false

  const home = (): void => location.assign('/')
  const again = button(WAITING.again, '', () => void renew())
  again.id = 'tv-new-code'
  const cancel = button(WAITING.cancel, 'btn--secondary', () => {
    // The code stops working before the page is left; a lost message only leaves it to run out.
    void o.conn.action(C2S.cancelDisplay).then(home, home)
  })
  cancel.id = 'tv-cancel'
  o.actions.replaceChildren(again, cancel)

  function set(state: DisplayState): void {
    window.clearTimeout(expiry)
    if (state.status === 'paired') {
      o.paired(state.room)
      return
    }
    const code = state.status === 'waiting' ? state.code : null
    view = { origin: bare(base), code, qr: code ? qrMatrix(setupAddress(base, code)) : null }
    again.hidden = code !== null
    o.actions.hidden = false
    if (!code) again.focus()
    // The server says when a code is over; a page that has lost the server says so by its own clock.
    if (state.status === 'waiting') expiry = window.setTimeout(() => set({ status: 'expired' }), state.expiresInMs + 1500)
    o.changed()
  }

  async function renew(): Promise<void> {
    if (asking) return
    asking = true
    again.disabled = true
    const reply = await o.conn.action<{ state: DisplayState }>(C2S.newCode)
    asking = false
    again.disabled = false
    if (reply?.ok) set(reply.state)
    // Forgotten by a restarted server, or too busy: a fresh page asks again from the start.
    else if (o.conn.status === 'online') location.reload()
  }

  o.conn.socket.on(S2C.display, set)
  return {
    view: () => view,
    credential: () => credential,
    welcome(w) {
      credential = w.display
      base = w.publicUrl ?? location.origin
      o.preload(w.games)
      set(w.state)
    },
    refused(error) {
      if (error !== 'busy' && error !== 'not-offered') return null
      const off = error === 'not-offered'
      again.textContent = 'Try again'
      again.hidden = off
      again.onclick = () => location.reload()
      o.actions.hidden = false
      return off ? 'Parties are turned off on this server.' : 'Too many screens are waiting. Try again in a minute.'
    },
    done() {
      window.clearTimeout(expiry)
      o.actions.hidden = true
      o.actions.replaceChildren()
    },
  }
}
