/**
 * The connection to the game server, shared by the host screen and the phone.
 *
 * - The device token lives in localStorage, so a reload (or a dropped connection) comes back as the
 *   same player with the same confirmed cut.
 * - Every (re)connect says hello again; the server answers with a fresh snapshot.
 * - The round clock is local: the snapshot says how much time is left, and the client counts down
 *   from the moment it received it.
 */
import {
  C2S,
  type CutReply,
  type ErrorCode,
  type HelloMessage,
  type HelloReply,
  type Kicked,
  type Progress,
  type Reply,
  S2C,
  type Snapshot,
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

export interface ConnectionEvents {
  state(s: Snapshot): void
  progress?(p: Progress): void
  status?(status: ConnectionStatus, error?: ErrorCode): void
  joined?(reply: { room: string; you: string }): void
}

export class Connection {
  readonly socket: Socket
  snapshot: Snapshot | null = null
  /** performance.now() when the snapshot arrived (for the clock). */
  receivedAt = 0
  status: ConnectionStatus = 'connecting'
  /** Set when the server refused us for good (no room, replaced by another tab). */
  error: ErrorCode | null = null
  private hello: () => HelloMessage
  private readonly events: ConnectionEvents
  private readonly onlineHooks: Array<() => void> = []

  constructor(hello: () => HelloMessage, events: ConnectionEvents) {
    this.hello = hello
    this.events = events
    this.socket = io({ transports: ['websocket', 'polling'], reconnectionDelay: 500, reconnectionDelayMax: 3000 })
    this.socket.on('connect', () => void this.sayHello())
    this.socket.on('disconnect', () => this.setStatus('offline'))
    this.socket.on(S2C.state, (s: Snapshot) => {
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

  private async sayHello(): Promise<void> {
    const reply = (await this.socket
      .timeout(5000)
      .emitWithAck(C2S.hello, this.hello())
      .catch(() => null)) as HelloReply | null
    if (!reply) {
      this.socket.disconnect().connect()
      return
    }
    if (!reply.ok) {
      this.error = reply.error
      this.setStatus('failed', reply.error)
      if (reply.error !== 'rate-limited') this.socket.disconnect()
      return
    }
    this.error = null
    this.events.joined?.(reply)
    this.setStatus('online')
    for (const fn of this.onlineHooks) fn()
  }

  private setStatus(status: ConnectionStatus, error?: ErrorCode): void {
    this.status = status
    this.events.status?.(status, error)
  }

  /** Sends a host action; resolves with the server's reply, or null when it did not arrive. */
  async action(event: string, payload?: unknown): Promise<Reply | null> {
    if (!this.socket.connected) return null
    return (await this.socket
      .timeout(4000)
      .emitWithAck(event, payload)
      .catch(() => null)) as Reply | null
  }

  /** Milliseconds left on the current round's clock. */
  timeLeft(): number {
    const r = this.snapshot?.game?.round
    if (!r?.open) return 0
    return Math.max(0, r.endsInMs - (performance.now() - this.receivedAt))
  }
}

export type CutState = 'none' | 'sending' | 'locked' | 'failed'

/**
 * Sends one confirmed cut and keeps trying until the server acknowledges it. The cut counts as
 * locked only after the server's acknowledgement (or a snapshot that holds it), never on the tap.
 * After a reconnect the pending cut is sent again; the server returns the cut it already has, so a
 * resend can never change a confirmed cut.
 */
export class CutSender {
  state: CutState = 'none'
  played = -1
  position = -1
  failure: ErrorCode | null = null
  private readonly conn: Connection
  private readonly changed: () => void
  private timer: number | null = null

  constructor(conn: Connection, changed: () => void) {
    this.conn = conn
    this.changed = changed
    conn.onOnline(() => {
      if (this.state === 'sending') void this.attempt()
    })
  }

  /** Brings the sender in line with a snapshot (a new round resets it; a snapshot with our cut locks it). */
  sync(s: Snapshot): void {
    const r = s.game?.round
    if (!r) return
    if (r.played !== this.played) {
      this.played = r.played
      this.state = 'none'
      this.position = -1
      this.failure = null
    }
    if (r.yourCut) {
      this.state = 'locked'
      this.position = r.yourCut.position
    } else if (!r.open && this.state === 'sending') {
      this.state = 'failed'
      this.failure = 'too-late'
    }
  }

  send(played: number, position: number): void {
    if (this.state === 'sending' || this.state === 'locked') return
    this.played = played
    this.position = position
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
    const reply = (await this.conn.socket
      .timeout(4000)
      .emitWithAck(C2S.cut, { played: this.played, position: this.position })
      .catch(() => null)) as CutReply | null
    if (this.state !== 'sending') return
    if (reply?.ok) {
      if (reply.played === this.played) {
        this.state = 'locked'
        this.position = reply.position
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
