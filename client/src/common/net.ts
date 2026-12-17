/**
 * The connection to the game server, shared by the phone, the stage and the Host's controls.
 *
 * - Socket.io starts with long polling and upgrades to WebSocket (its default order), so a proxy
 *   that does not pass the upgrade still leaves a working connection.
 * - Every (re)connect says hello again; the server answers with a fresh snapshot.
 * - The round clock is the phone's own: a snapshot says how much time was left when the server
 *   sent it, and the client counts down from its arrival, minus half the measured round trip, so
 *   the visible zero falls on the server's deadline.
 */
import {
  C2S,
  type DisplayWelcome,
  type SubmitReply,
  type ErrorCode,
  type HelloMessage,
  type HelloReply,
  type Kicked,
  type Progress,
  type Reply,
  S2C,
  SOCKET_PATH,
  isToken,
} from '@duncederby/shared/protocol.ts'
import { io, type Socket } from 'socket.io-client'

const TOKEN_KEY = 'duncederby-device'

/** This browser's device token, created on first use. */
export function deviceToken(): string {
  let t: string | null = null
  try {
    t = localStorage.getItem(TOKEN_KEY)
  } catch {
    // Storage blocked: the token lives as long as the page.
  }
  if (!isToken(t)) {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    t = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
    try {
      localStorage.setItem(TOKEN_KEY, t)
    } catch {
      // See above.
    }
  }
  return t
}

export type ConnectionStatus = 'connecting' | 'online' | 'offline' | 'failed'
export type Joined = Extract<HelloReply, { ok: true }>

export interface ConnectionEvents<S> {
  state(s: S): void
  progress?(p: Progress): void
  status?(status: ConnectionStatus, error?: ErrorCode): void
  joined?(reply: Joined): void
  /** A waiting TV's hello was accepted: it is in no room yet. */
  waiting?(reply: DisplayWelcome): void
}

/** The part of a round the clock needs. */
export interface Clocked {
  open: boolean
  endsInMs: number
}

/** Half the round trip is taken off the clock, but never more than this. */
const MAX_LATENCY_SHIFT_MS = 400

export class Connection<S> {
  readonly socket: Socket
  snapshot: S | null = null
  /** performance.now() when the snapshot arrived (for the clock). */
  receivedAt = 0
  status: ConnectionStatus = 'connecting'
  /** Set when the server refused us for good (no room, replaced by another tab, revoked). */
  error: ErrorCode | null = null
  /** The last measured round trip of a message and its answer, in ms. */
  rtt = 0
  private hello: () => HelloMessage
  private readonly events: ConnectionEvents<S>
  private readonly onlineHooks: Array<() => void> = []

  constructor(hello: () => HelloMessage, events: ConnectionEvents<S>) {
    this.hello = hello
    this.events = events
    this.socket = io({ path: SOCKET_PATH, reconnectionDelay: 500, reconnectionDelayMax: 3000 })
    this.socket.on('connect', () => void this.sayHello())
    this.socket.on('disconnect', () => {
      if (this.status !== 'failed') this.setStatus('offline')
    })
    this.socket.on(S2C.state, (s: S) => {
      this.snapshot = s
      this.receivedAt = performance.now()
      this.events.state(s)
    })
    this.socket.on(S2C.progress, (p: Progress) => this.events.progress?.(p))
    this.socket.on(S2C.kicked, (k: Kicked) => {
      this.error = k.error
      this.socket.io.opts.reconnection = false
      this.setStatus('failed', k.error)
    })
  }

  /** Runs `fn` every time the server has accepted our hello (first connect and every reconnect). */
  onOnline(fn: () => void): void {
    this.onlineHooks.push(fn)
  }

  setHello(hello: () => HelloMessage): void {
    this.hello = hello
  }

  /** Connects again after the server refused the last hello, with the one set since. */
  retry(): void {
    this.error = null
    this.socket.io.opts.reconnection = true
    this.setStatus('connecting')
    this.socket.disconnect().connect()
  }

  private async sayHello(): Promise<void> {
    const t0 = performance.now()
    const reply = (await this.socket
      .timeout(5000)
      .emitWithAck(C2S.hello, this.hello())
      .catch(() => null)) as HelloReply | DisplayWelcome | null
    if (!reply) {
      this.socket.disconnect().connect()
      return
    }
    this.rtt = performance.now() - t0
    if (!reply.ok) {
      this.error = reply.error
      this.setStatus('failed', reply.error)
      if (reply.error !== 'rate-limited') this.socket.disconnect()
      return
    }
    this.error = null
    if ('state' in reply) this.events.waiting?.(reply)
    else this.events.joined?.(reply)
    this.setStatus('online')
    for (const fn of this.onlineHooks) fn()
  }

  private setStatus(status: ConnectionStatus, error?: ErrorCode): void {
    this.status = status
    this.events.status?.(status, error)
  }

  /** Sends an action; resolves with the server's reply, or null when it did not arrive. */
  async action<T = Record<never, never>>(event: string, payload?: unknown): Promise<Reply<T> | null> {
    if (!this.socket.connected) return null
    return (await this.socket
      .timeout(4000)
      .emitWithAck(event, payload)
      .catch(() => null)) as Reply<T> | null
  }

  /** Milliseconds left on a round's clock (the round from the current snapshot). */
  timeLeft(round: Clocked | null | undefined): number {
    if (!round?.open) return 0
    const shift = Math.min(MAX_LATENCY_SHIFT_MS, this.rtt / 2)
    return Math.max(0, round.endsInMs - shift - (performance.now() - this.receivedAt))
  }
}

/** Why an action was refused, in a sentence for the player (the game's own message when it gave one). */
export function refusalText(error: ErrorCode, message?: string): string {
  if (message) return message
  switch (error) {
    case 'too-late':
      return 'Time is up.'
    case 'already-locked':
      return 'Your answers are locked.'
    case 'wrong-phase':
    case 'wrong-round':
      return 'This round is over.'
    case 'rate-limited':
      return 'Slow down a little.'
    default:
      return 'That did not work. Try again.'
  }
}

/** One action for the open round (games with actions); resolves with the game's private reply. */
export async function sendAct(conn: Connection<unknown>, played: number, action: unknown): Promise<unknown> {
  const reply = await conn.action<{ played: number; reply: unknown }>(C2S.act, { played, action })
  if (!reply) throw new Error('No answer from the server. Try again.')
  if (!reply.ok) throw new Error(refusalText(reply.error, reply.message))
  return reply.reply
}

export type LockState = 'none' | 'sending' | 'locked' | 'failed'

/**
 * Sends one final submission and keeps trying until the server acknowledges it. It counts as
 * locked only after the server's acknowledgement (or a snapshot that holds it), never on the tap.
 * After a reconnect the pending submission is sent again; the server returns the one it already
 * has, so a resend can never change a locked submission.
 */
export class SubmitSender {
  state: LockState = 'none'
  played = -1
  submission: unknown = null
  /** The server's locked view of it (the game's `lockedView`), once acknowledged. */
  locked: unknown | null = null
  failure: ErrorCode | null = null
  private readonly conn: Connection<unknown>
  private readonly changed: () => void
  private timer: number | null = null
  /** The session (game id) of the round: a new session restarts at round 0, so the number alone is not enough. */
  private session = ''

  constructor(conn: Connection<unknown>, changed: () => void) {
    this.conn = conn
    this.changed = changed
    conn.onOnline(() => {
      if (this.state === 'sending') void this.attempt()
    })
  }

  /**
   * Brings the sender in line with a snapshot: a new round (another number, or the same number in a
   * new session: a rematch, a Try room's round again) resets it; a snapshot with our submission locks it.
   */
  sync(round: { played: number; open: boolean } | null | undefined, yours: unknown | null, session = ''): void {
    if (!round) return
    if (round.played !== this.played || session !== this.session) {
      this.played = round.played
      this.session = session
      this.state = 'none'
      this.submission = null
      this.locked = null
      this.failure = null
    }
    if (yours) {
      this.state = 'locked'
      this.locked = yours
    } else if (!round.open && this.state === 'sending') {
      this.state = 'failed'
      this.failure = 'too-late'
    }
  }

  send(played: number, submission: unknown): void {
    if (this.state === 'sending' || this.state === 'locked') return
    this.played = played
    this.submission = submission
    this.state = 'sending'
    this.failure = null
    this.changed()
    void this.attempt()
  }

  private async attempt(): Promise<void> {
    if (this.state !== 'sending') return
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (!this.conn.socket.connected) return // resent from onOnline
    const t0 = performance.now()
    const reply = (await this.conn.socket
      .timeout(4000)
      .emitWithAck(C2S.submit, { played: this.played, submission: this.submission })
      .catch(() => null)) as SubmitReply | null
    if (reply) this.conn.rtt = performance.now() - t0
    if (this.state !== 'sending') return
    if (reply?.ok) {
      if (reply.played === this.played) {
        this.state = 'locked'
        this.locked = reply.locked
        this.changed()
      }
      return
    }
    if (reply && reply.error !== 'rate-limited') {
      this.state = 'failed'
      this.failure = reply.error
      this.changed()
      return
    }
    // No reply (lost on the way) or rate-limited: try again shortly.
    this.timer = window.setTimeout(() => void this.attempt(), 1500)
  }
}
