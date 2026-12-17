/**
 * Which environment this server is: APP_ENV, `dev` or `play`. It is the stack's setting and the only
 * thing that tells the two apart: the host name, the address, the build, the page and whatever a
 * client says are never asked. Unset and anything that is not understood mean play, so a server
 * nobody configured, or one with a typing error, never opens a developer tool.
 *
 * `dev` has the developer tools, for whoever holds the token each of them already asked for: Rehearsal
 * rooms and their room types, test bots, the raw game picker and playlists, the Try page with its
 * seeds and replays, the specimen page, the test clock and the visibility editor. On play none of
 * them exist: not as a page, a file name, an API or a socket action. Both have the statistics.
 */

export type AppEnv = 'dev' | 'play'

/** APP_ENV's value; a missing or an unknown one is play. */
export function parseAppEnv(value: string | undefined): AppEnv {
  return (value ?? '').trim() === 'dev' ? 'dev' : 'play'
}

/** The value is set, but is neither dev nor play: the server runs as play and says so once at start. */
export function appEnvIsUnknown(value: string | undefined): boolean {
  const v = (value ?? '').trim()
  return v !== '' && v !== 'dev' && v !== 'play'
}

/** Whether the developer tools exist on this server. Every guard asks this and nothing else. */
export function hasDevTools(config: { appEnv: AppEnv }): boolean {
  return config.appEnv === 'dev'
}

/** The answer header that keeps dev out of search results. */
export const NOINDEX = { name: 'X-Robots-Tag', value: 'noindex, nofollow' } as const

/**
 * A page as dev serves it: the same file with `data-env="dev"` on <html>, from which the shared
 * stylesheet draws the marker (client/src/profile/css/base.css).
 */
export function markDevPage(html: string): string {
  const marked = html.replace(/<html\b/i, '<html data-env="dev"')
  if (marked === html) throw new Error('The page has no <html> element to mark.')
  return marked
}

const DEV_BLOCK = /[ \t]*<!-- dev:start -->[\s\S]*?<!-- dev:end -->[ \t]*\r?\n?/g

/** A page as play serves it: without the parts between `<!-- dev:start -->` and `<!-- dev:end -->`. */
export function playPage(html: string): string {
  const out = html.replace(DEV_BLOCK, '')
  if (/<!-- dev:(start|end) -->/.test(out)) throw new Error('The page has a dev block without its other end.')
  return out
}
