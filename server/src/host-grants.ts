/**
 * Hosting grants: what a phone gets in exchange for the hosting key (ORGANIZER_TOKEN). A grant lets
 * that browser open Party rooms and control the ones it opened, and nothing else: it is no admin
 * session, and room creation for a stream still asks for the key itself.
 *
 * The phone holds 32 random bytes in a cookie no script can read. The server keeps a verifier and an
 * expiry, and nothing about the phone: no name, no address, no browser. The verifier is an
 * HMAC-SHA-256 of the credential under the hosting key, with the environment in the message, so a
 * grant means nothing on the other environment, not even with a copy of this file, and a new
 * hosting key ends every grant. The file lies next to the event log and survives a redeploy.
 */
import { createHmac, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isSecret } from '@duncederby/shared/protocol.ts'
import type { AppEnv } from './app-env.ts'
import { sameSecret } from './control-auth.ts'

export const GRANTS_FILE_NAME = 'host-grants.json'
/** "Remember this phone for 30 days". */
export const REMEMBERED_MS = 30 * 24 * 60 * 60_000
/** Without it the cookie ends with the browser's session, and the grant after this long whatever the browser does. */
export const SESSION_MS = 12 * 60 * 60_000
/** Grants kept at once; the one that ends first goes first. */
const MAX_GRANTS = 200

export interface HostGrantsOptions {
  /** The data folder, or null to keep the grants in memory (tests). */
  dir: string | null
  /** The hosting key; null turns hosting off. */
  key: string | null
  appEnv: AppEnv
  now(): number
}

/** A valid grant, by its verifier. The credential itself is never kept or passed on. */
export interface Grant {
  id: string
  expiresAt: number
}

export class HostGrants {
  /** Verifier -> expiry (ms). */
  private readonly grants: Map<string, number>
  private readonly file: string | null
  private readonly o: HostGrantsOptions
  /** Signs the CSRF tokens of this run of the server; a page fetches a new one after a restart. */
  private readonly csrfKey = randomBytes(32)

  constructor(o: HostGrantsOptions) {
    this.o = o
    this.file = o.dir ? join(o.dir, GRANTS_FILE_NAME) : null
    this.grants = this.file ? read(this.file) : new Map()
    this.prune()
  }

  private verifier(credential: string): string {
    return createHmac('sha256', this.o.key ?? '')
      .update(`host-grant|${this.o.appEnv}|${credential}`, 'utf8')
      .digest('base64url')
  }

  /** A new grant; returns the credential for the cookie, once. */
  issue(remember: boolean): { credential: string; grant: Grant; maxAgeS: number | null } {
    if (!this.o.key) throw new Error('Hosting is off')
    const credential = randomBytes(32).toString('base64url')
    const ms = remember ? REMEMBERED_MS : SESSION_MS
    const grant = { id: this.verifier(credential), expiresAt: this.o.now() + ms }
    this.prune()
    this.grants.set(grant.id, grant.expiresAt)
    while (this.grants.size > MAX_GRANTS) {
      const [first] = [...this.grants].reduce((a, b) => (b[1] < a[1] ? b : a))
      this.grants.delete(first)
    }
    this.save()
    return { credential, grant, maxAgeS: remember ? Math.floor(ms / 1000) : null }
  }

  /** The grant a cookie stands for, or null: unknown, revoked, expired, or from somewhere else. */
  check(credential: string | null): Grant | null {
    if (!this.o.key || !isSecret(credential)) return null
    const id = this.verifier(credential)
    const expiresAt = this.grants.get(id)
    return expiresAt !== undefined && expiresAt > this.o.now() ? { id, expiresAt } : null
  }

  /** Whether a grant still stands right now; asked again for every socket message. */
  stands(id: string): boolean {
    const expiresAt = this.grants.get(id)
    return expiresAt !== undefined && expiresAt > this.o.now()
  }

  revoke(id: string): void {
    if (this.grants.delete(id)) this.save()
  }

  /** The token a page must send along with the cookie. It is bound to the grant and to this run of the server. */
  csrf(id: string): string {
    return createHmac('sha256', this.csrfKey).update(`csrf|${id}`, 'utf8').digest('base64url')
  }

  checkCsrf(id: string, token: unknown): boolean {
    return sameSecret(token, this.csrf(id))
  }

  get count(): number {
    return this.grants.size
  }

  private prune(): void {
    const now = this.o.now()
    for (const [id, until] of this.grants) if (until <= now) this.grants.delete(id)
  }

  private save(): void {
    if (!this.file) return
    const dir = join(this.file, '..')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const tmp = `${this.file}.tmp`
    const grants = [...this.grants].map(([verifier, expiresAt]) => ({ verifier, expiresAt }))
    writeFileSync(tmp, `${JSON.stringify({ grants }, null, 2)}\n`, { mode: 0o600 })
    renameSync(tmp, this.file)
  }
}

function read(file: string): Map<string, number> {
  const out = new Map<string, number>()
  if (!existsSync(file)) return out
  try {
    const v = JSON.parse(readFileSync(file, 'utf8')) as { grants?: unknown }
    if (!Array.isArray(v.grants)) throw new Error('no list')
    for (const g of v.grants as Array<{ verifier?: unknown; expiresAt?: unknown }>) {
      if (typeof g.verifier === 'string' && typeof g.expiresAt === 'number') out.set(g.verifier, g.expiresAt)
    }
  } catch {
    // Nobody is trusted on the strength of a broken file: every phone unlocks again.
    console.warn(`[hosting] ${GRANTS_FILE_NAME} is not readable: every phone has to unlock hosting again.`)
    return new Map()
  }
  return out
}
