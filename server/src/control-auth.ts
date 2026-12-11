/**
 * The Host's credential for one room.
 *
 * The control link carries a room-scoped secret (32 random bytes, base64url) in its fragment. A
 * control page exchanges the secret for a controller session (also 32 random bytes) and keeps the
 * session in browser storage; every privileged socket action is checked against the room's
 * sessions at the moment it arrives. The link stays valid, so the Host can open the controls on
 * another device. Revoking makes a new secret and ends every session but the caller's.
 *
 * Only SHA-256 digests are kept, compared in constant time. Secrets and sessions are never logged.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { isSecret } from '@duncederby/shared/protocol.ts'

const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest()

export function newSecret(): string {
  return randomBytes(32).toString('base64url')
}

/** Constant-time comparison of a given string with an expected one (both hashed first). */
export function sameSecret(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || given.length === 0 || given.length > 512) return false
  return timingSafeEqual(digest(given), digest(expected))
}

export class ControlAuth {
  private secretDigest: Buffer
  /** Session digest (hex) -> when it was made. Oldest first. */
  private readonly sessions = new Map<string, number>()
  private readonly maxSessions: number
  private readonly now: () => number

  constructor(secret: string, now: () => number, maxSessions = 16) {
    this.secretDigest = digest(secret)
    this.now = now
    this.maxSessions = maxSessions
  }

  checkSecret(secret: unknown): boolean {
    if (!isSecret(secret)) return false
    return timingSafeEqual(digest(secret), this.secretDigest)
  }

  /** A new controller session; the oldest is dropped when there are too many. */
  createSession(): string {
    const session = newSecret()
    this.sessions.set(digest(session).toString('hex'), this.now())
    while (this.sessions.size > this.maxSessions) {
      const oldest = this.sessions.keys().next().value as string
      this.sessions.delete(oldest)
    }
    return session
  }

  hasSession(session: unknown): boolean {
    if (!isSecret(session)) return false
    return this.sessions.has(digest(session).toString('hex'))
  }

  get sessionCount(): number {
    return this.sessions.size
  }

  /** A new secret (the old link stops working); every session but `keep` ends. Returns the secret. */
  revoke(keep: string): string {
    const secret = newSecret()
    this.secretDigest = digest(secret)
    const kept = digest(keep).toString('hex')
    for (const key of [...this.sessions.keys()]) if (key !== kept) this.sessions.delete(key)
    return secret
  }
}
