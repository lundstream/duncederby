/**
 * Where a browser's request comes from. Two rules, both read from headers a page cannot write itself:
 *
 * - `fromElsewhere`: the browser says the request was made by a page of another origin. Such a
 *   request never changes anything here and never opens a socket, whatever it asks for. A sibling
 *   subdomain is elsewhere too. Scripts and test clients send neither header; they have no
 *   visitor's cookies to misuse, so they are let through to the ordinary checks.
 * - `isOwnOrigin`: the Origin header is there and is exactly this server's public origin. Everything
 *   that starts, opens or controls a party needs it.
 *
 * The public origin is PUBLIC_URL. Without it (local use) it is the address the page was opened on.
 */
import type { IncomingHttpHeaders } from 'node:http'

/** The Origin header names the host the request was sent to. */
function matchesHost(origin: string, host: string | undefined): boolean {
  if (!host) return false
  try {
    return new URL(origin).host === host.toLowerCase()
  } catch {
    return false
  }
}

const single = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)

export function isOwnOrigin(headers: IncomingHttpHeaders, publicUrl: string | null): boolean {
  const origin = single(headers.origin)
  if (!origin) return false
  return publicUrl ? origin === publicUrl : matchesHost(origin, headers.host)
}

/**
 * `strict` is for sockets and fetch, which always name their origin. A plain form on one of our pages sends
 * "null" (Referrer-Policy: no-referrer), so for those only the browser's own Sec-Fetch-Site tells.
 */
export function fromElsewhere(headers: IncomingHttpHeaders, publicUrl: string | null, strict = false): boolean {
  const site = single(headers['sec-fetch-site'])
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return true
  const origin = single(headers.origin)
  if (origin === undefined) return false
  if (origin === 'null') return strict
  // The server's own port stays usable next to the public address (checks through the port, Stream, solo).
  return origin !== publicUrl && !matchesHost(origin, headers.host)
}

/** One cookie from a Cookie header. */
export function cookieOf(header: string | undefined, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return null
}
