/**
 * The party pages' small HTTP calls: the address to show, whether this phone may host, and everything that
 * changes something. No credential passes through here: the hosting grant is a cookie no script can
 * read, and the token that goes with it stays in memory for as long as the page is open.
 */

interface Site {
  publicUrl: string | null
  parties: boolean
}

let site: Promise<Site> | null = null

/** PUBLIC_URL as the server has it, asked once per page. */
export function siteInfo(): Promise<Site> {
  site ??= fetch('/api/site', { cache: 'no-store' })
    .then((r) => r.json() as Promise<Site>)
    .catch(() => ({ publicUrl: null, parties: true }))
  return site
}

/** An address as people type it: without its scheme. */
export const bare = (origin: string): string => origin.replace(/^https?:\/\//, '')

/** The public address to type on another device, for example "play.example.com". */
export async function shownOrigin(): Promise<string> {
  return bare((await siteInfo()).publicUrl ?? location.origin)
}

export interface HostState {
  trusted: boolean
  /** Goes along with every request of a trusted phone; new after a server restart. */
  csrf: string | null
}

export async function hostState(): Promise<HostState> {
  const r = await fetch('/api/host', { cache: 'no-store', credentials: 'same-origin' })
  if (!r.ok) throw new Error('No answer')
  return (await r.json()) as HostState
}

export type Answer<T> = ({ ok: true } & T) | { ok: false; error: string; message: string }

/** Gives up on a request after a while, where the browser can do that. */
const limit = (): { signal?: AbortSignal } => ('timeout' in AbortSignal ? { signal: AbortSignal.timeout(8000) } : {})

const NO_ANSWER = { ok: false, error: 'no-answer', message: 'No answer from the server. Check the connection and try again.' } as const

async function read<T>(request: Promise<Response>): Promise<Answer<T>> {
  try {
    const r = await request
    const b = (await r.json()) as Answer<T>
    if (b.ok) return b
    return { ok: false, error: b.error ?? 'failed', message: b.message ?? 'That did not work. Try again.' }
  } catch {
    return NO_ANSWER
  }
}

export function getJson<T>(path: string): Promise<Answer<T>> {
  return read<T>(fetch(path, { cache: 'no-store', credentials: 'same-origin', ...limit() }))
}

/** A request that changes something: with the header only our own pages can send, and the grant's token when there is one. */
export function postJson<T>(path: string, body: unknown, csrf: string | null = null): Promise<Answer<T>> {
  return read<T>(
    fetch(path, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Dunce-Derby': '1', ...(csrf ? { 'X-Csrf-Token': csrf } : {}) },
      body: JSON.stringify(body),
      ...limit(),
    }),
  )
}

const NAME_KEY = 'duncederby-name'

/** The name last used on this device, offered next time. */
export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name.trim())
  } catch {
    // Storage blocked: type it next time.
  }
}
