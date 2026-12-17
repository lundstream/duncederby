/**
 * Screens waiting to be set up. "Start a party" on a TV makes a pending display here: not a room, and
 * nothing the TV can do anything with. It shows a six-digit code for two minutes. The code only
 * says which screen is meant and proves nothing; a phone with a hosting grant turns it into a
 * party, once (`claim`). Looking a code up changes nothing.
 *
 * Everything lives in memory. The TV's own credential (for a lost connection) is kept as a digest.
 * Limits are for all clients together: how many screens may wait at once, how fast new codes are
 * made, and how many wrong codes may be tried. No address or device is remembered.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { DISPLAY_CODE_MS, type DisplayState, type ErrorCode, isDisplayCode, isSecret } from '@duncederby/shared/protocol.ts'
import { TokenBucket } from './rate-limit.ts'

/** An old code is remembered this long: it says what became of it, and its digits are not given out again. */
const REMEMBER_MS = 10 * 60_000
/** Screens waiting at once. */
export const MAX_WAITING = 40
/** New codes per minute, and wrong codes looked up per minute, all clients together. */
const CODES_PER_MINUTE = 60
export const MISSES_PER_MINUTE = 30

export interface DisplayDeps {
  now(): number
  schedule(fn: () => void, ms: number): () => void
  /** Six digits; replaced in tests. */
  randomCode?(): string
}

type Notify = (s: DisplayState) => void

/** One TV page: its credential's digest, its socket and the code it shows now. */
export interface Display {
  readonly key: string
  notify: Notify | null
  code: string
}

interface Challenge {
  display: Display
  state: 'waiting' | 'expired' | 'connected'
  expiresAt: number
  /** Who opened it and the party that came of it. */
  grant: string | null
  room: string | null
  cancel: () => void
}

/** What a phone is told about a code. `offline`: its TV is not connected right now. */
export type CodeStatus = 'waiting' | 'offline' | 'expired' | 'connected' | 'unknown'

export type Claim = { ok: true; room: string; already: boolean } | { ok: false; error: ErrorCode }

const digest = (v: string): string => createHash('sha256').update(v, 'utf8').digest('hex')

export class Displays {
  private readonly displays = new Map<string, Display>()
  private readonly codes = new Map<string, Challenge>()
  private readonly deps: DisplayDeps
  private readonly making: TokenBucket
  private readonly misses: TokenBucket

  constructor(deps: DisplayDeps) {
    this.deps = deps
    this.making = new TokenBucket(CODES_PER_MINUTE, CODES_PER_MINUTE / 60, deps.now)
    this.misses = new TokenBucket(MISSES_PER_MINUTE, MISSES_PER_MINUTE / 60, deps.now)
  }

  get waiting(): number {
    let n = 0
    for (const c of this.codes.values()) if (c.state === 'waiting') n++
    return n
  }

  /** A TV starts waiting; the credential lets the same page come back after a lost connection. */
  open(notify: Notify): { display: Display; credential: string } | null {
    const code = this.newCode()
    if (!code) return null
    const credential = randomBytes(32).toString('base64url')
    const display: Display = { key: digest(credential), notify, code }
    this.displays.set(display.key, display)
    this.challenge(display)
    return { display, credential }
  }

  /** The same page again, after a lost connection. */
  resume(credential: unknown, notify: Notify): Display | null {
    if (!isSecret(credential)) return null
    const d = this.displays.get(digest(credential))
    if (!d) return null
    d.notify = notify
    return d
  }

  stateOf(d: Display): DisplayState {
    const c = this.codes.get(d.code)
    if (c?.state === 'connected' && c.room) return { status: 'paired', room: c.room }
    if (c?.state === 'waiting') return { status: 'waiting', code: d.code, expiresInMs: Math.max(0, c.expiresAt - this.deps.now()) }
    return { status: 'expired' }
  }

  /** "Get a new code": only once the old one is over, so a second press changes nothing. False: too many for now. */
  renew(d: Display): boolean {
    if (this.stateOf(d).status !== 'expired') return true
    const code = this.newCode()
    if (!code) return false
    d.code = code
    this.challenge(d)
    return true
  }

  /** The TV's connection is gone; its code stays, but nothing can be opened on a screen that is not there. */
  leave(d: Display, notify: Notify): void {
    if (d.notify === notify) d.notify = null
  }

  /** Cancel on the TV: the code stops at once. */
  cancel(d: Display): void {
    const c = this.codes.get(d.code)
    if (c?.state === 'waiting') this.end(c, 'expired')
    this.displays.delete(d.key)
  }

  /** What became of a code. A wrong one counts against the limit for everyone; `null` when the limit is reached. */
  status(code: string, trusted = false): CodeStatus | null {
    const c = isDisplayCode(code) ? this.codes.get(code) : undefined
    if (!c) {
      // A phone with a grant is not held up by guesses that others make.
      if (!trusted && !this.misses.take()) return null
      return 'unknown'
    }
    if (c.state === 'waiting') return c.display.notify ? 'waiting' : 'offline'
    return c.state
  }

  expiresInMs(code: string): number {
    const c = this.codes.get(code)
    return c?.state === 'waiting' ? Math.max(0, c.expiresAt - this.deps.now()) : 0
  }

  /** The party a grant has already opened from this code, or null. */
  openedBy(code: string, grant: string): string | null {
    const c = this.codes.get(code)
    return c?.state === 'connected' && c.grant === grant ? c.room : null
  }

  /**
   * Opens the party on the screen that shows `code`, once. `make` creates the room; nothing else can
   * happen in between, so two phones that press at the same moment get one room and one refusal.
   * The same phone asking again (its answer was lost) gets the same room.
   */
  claim(code: string, grant: string, make: () => { ok: true; room: string } | { ok: false; error: ErrorCode }): Claim {
    const c = isDisplayCode(code) ? this.codes.get(code) : undefined
    if (!c) return { ok: false, error: 'unknown-code' }
    if (c.state === 'connected') {
      return c.grant === grant && c.room ? { ok: true, room: c.room, already: true } : { ok: false, error: 'already-connected' }
    }
    if (c.state !== 'waiting' || c.expiresAt <= this.deps.now()) return { ok: false, error: 'expired' }
    if (!c.display.notify) return { ok: false, error: 'screen-gone' }
    const made = make()
    if (!made.ok) return made
    c.grant = grant
    c.room = made.room
    this.end(c, 'connected')
    return { ok: true, room: made.room, already: false }
  }

  dispose(): void {
    for (const c of this.codes.values()) c.cancel()
    this.codes.clear()
    this.displays.clear()
  }

  /* ---------- Codes ---------- */

  private newCode(): string | null {
    // Screens that went away give up their place first.
    if (this.waiting >= MAX_WAITING) for (const c of this.codes.values()) if (c.state === 'waiting' && !c.display.notify) this.end(c, 'expired')
    if (this.waiting >= MAX_WAITING || !this.making.take()) return null
    for (let i = 0; i < 100; i++) {
      const code = this.deps.randomCode?.() ?? String(randomInt(0, 1_000_000)).padStart(6, '0')
      if (!this.codes.has(code)) return code
    }
    return null
  }

  private challenge(display: Display): void {
    const c: Challenge = {
      display,
      state: 'waiting',
      expiresAt: this.deps.now() + DISPLAY_CODE_MS,
      grant: null,
      room: null,
      cancel: () => undefined,
    }
    c.cancel = this.deps.schedule(() => this.end(c, 'expired'), DISPLAY_CODE_MS)
    this.codes.set(display.code, c)
  }

  private end(c: Challenge, state: 'expired' | 'connected'): void {
    c.cancel()
    c.state = state
    const { code } = c.display
    c.cancel = this.deps.schedule(() => {
      this.codes.delete(code)
      // A TV page that left, and has nothing to come back to.
      if (c.display.code === code && !c.display.notify) this.displays.delete(c.display.key)
    }, REMEMBER_MS)
    c.display.notify?.(this.stateOf(c.display))
  }
}
