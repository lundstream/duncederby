/**
 * Which environment this server is: APP_ENV, `dev` or `play`. Unset means play, so a server nobody
 * configured never calls itself a test server. It is the stack's setting and the only thing that
 * tells the two apart: the host name, the address and the room are never asked.
 *
 * Today it changes three things: /health names it, dev pages carry a "DEV" marker, and dev answers
 * ask search engines to stay away. No feature depends on it yet.
 */

export type AppEnv = 'dev' | 'play'

/** APP_ENV's value; anything but dev and play stops the server at start. */
export function parseAppEnv(value: string | undefined): AppEnv {
  const v = (value ?? '').trim()
  if (v === '') return 'play'
  if (v !== 'dev' && v !== 'play') throw new Error('APP_ENV must be dev or play (unset means play).')
  return v
}

/** The answer header that keeps dev out of search results. */
export const NOINDEX = { name: 'X-Robots-Tag', value: 'noindex, nofollow' } as const

/**
 * A page as dev serves it: the same file with `data-env="dev"` on <html>, from which the shared
 * stylesheet draws the marker (client/src/profile/css/base.css). Play serves the file untouched.
 */
export function markDevPage(html: string): string {
  const marked = html.replace(/<html\b/i, '<html data-env="dev"')
  if (marked === html) throw new Error('The page has no <html> element to mark.')
  return marked
}
