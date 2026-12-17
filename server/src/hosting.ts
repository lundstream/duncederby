/**
 * "Start a party": the HTTP side. A TV that waits to be set up talks over its socket (io.ts); a phone
 * talks here, in three steps:
 *
 * 1. Unlock hosting: the hosting key (ORGANIZER_TOKEN) is sent once, in a request body, and exchanged for
 *    a grant (host-grants.ts) in a cookie no script can read. Wrong keys are counted for all clients
 *    together, in the same bucket as wrong organizer and admin tokens.
 * 2. Look up the code on the TV. That never uses it up, whoever asks and however often.
 * 3. Open the lobby: creates one Party room on that TV, with this phone as its only controller.
 *
 * Whatever changes something needs the exact Origin of this server, a header only our own pages can
 * send, and, once there is a grant, the token that belongs to it.
 */
import { PARTY_SEATS } from '@duncederby/shared/protocol.ts'
import { cleanName } from '@duncederby/shared/names.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { hasDevTools } from './app-env.ts'
import type { ServerConfig } from './config.ts'
import { sameSecret } from './control-auth.ts'
import type { Displays } from './displays.ts'
import type { GameRegistry } from './games.ts'
import type { Grant, HostGrants } from './host-grants.ts'
import { cookieOf, isOwnOrigin } from './origin.ts'
import { type Pack, packView } from './packs.ts'
import { TokenBucket } from './rate-limit.ts'
import type { RoomRegistry } from './rooms.ts'

/** A header our pages send along: a page of another origin cannot, without a permission this server never gives. */
export const PAGE_HEADER = 'x-dunce-derby'
const CSRF_HEADER = 'x-csrf-token'

/** Party codes looked up that do not exist, per minute, all clients together. */
const PARTY_MISSES_PER_MINUTE = 120
/** Lobbies one grant may open per minute. */
const OPENS_PER_MINUTE = 12

/**
 * The grant's cookie. Over https it has the `__Host-` prefix: only this exact host can set or read it, never a
 * sibling subdomain. Without PUBLIC_URL, which only a local dev server may lack here, there is no https to bind it to.
 */
export function hostCookieName(config: Pick<ServerConfig, 'publicUrl'>): string {
  return config.publicUrl ? '__Host-dd_host' : 'dd_host'
}

/** Why parties cannot be opened on this server, or null when they can. */
export function hostingProblem(config: ServerConfig, pack: Pack | null): 'no-key' | 'no-address' | 'no-pack' | null {
  if (!config.organizerToken) return 'no-key'
  // Play never hands out a credential over an address it cannot name, so never over plain http.
  if (!config.publicUrl && !hasDevTools(config)) return 'no-address'
  return pack ? null : 'no-pack'
}

export interface HostingOptions {
  config: ServerConfig
  registry: RoomRegistry
  games: GameRegistry
  grants: HostGrants
  displays: Displays
  /** The pack a party plays, or null when the server has none it can play. */
  pack: Pack | null
  visible(id: string): boolean
  /** Wrong keys and tokens, shared with the organizer's and the admin's routes. */
  failures: TokenBucket
  now(): number
  /** Told when a grant ends, so its sockets can be closed. */
  onRevoked(grant: string): void
}

const WRONG_KEY = "Couldn't unlock hosting. Check the key and try again."

/** "Test a game" (dev only): the numbers of rounds a test party may have. */
export const TEST_ROUNDS: readonly number[] = [1, 3, 10]

/** The games a dev test party may play: every game here that plays in rooms for points, hidden ones too (as on the Try page). */
export function testGames(games: GameRegistry, visible: (id: string) => boolean): Array<{ id: string; title: string; hidden: boolean }> {
  return games
    .list()
    .filter((g) => g.facts.modes.includes('room') && g.facts.formats.includes('points'))
    .map((g) => ({ id: g.facts.id, title: g.facts.title, hidden: !visible(g.facts.id) }))
    .sort((a, b) => a.title.localeCompare(b.title))
}

export function registerHosting(app: FastifyInstance, o: HostingOptions): void {
  const { config, grants, displays } = o
  const cookieName = hostCookieName(config)
  const problem = hostingProblem(config, o.pack)
  const partyMisses = new TokenBucket(PARTY_MISSES_PER_MINUTE, PARTY_MISSES_PER_MINUTE / 60, o.now)
  const opens = new Map<string, TokenBucket>()

  const refuse = (reply: FastifyReply, code: number, error: string, message: string) => reply.code(code).send({ ok: false, error, message })
  const grantOf = (req: FastifyRequest): Grant | null => grants.check(cookieOf(req.headers.cookie, cookieName))

  /** The cookie, or its removal (a null credential). Strict: the pages ask for it themselves, so no link needs it. */
  const setCookie = (reply: FastifyReply, credential: string | null, maxAgeS: number | null): void => {
    const age = credential === null ? '; Max-Age=0' : maxAgeS === null ? '' : `; Max-Age=${maxAgeS}`
    reply.header('Set-Cookie', `${cookieName}=${credential ?? ''}; Path=/; HttpOnly; SameSite=Strict${age}${config.publicUrl ? '; Secure' : ''}`)
  }

  /** Every request that changes something starts here; false when it was refused. */
  const fromOurPage = (req: FastifyRequest, reply: FastifyReply): boolean => {
    const json = req.headers['content-type']?.startsWith('application/json') === true
    if (isOwnOrigin(req.headers, config.publicUrl) && req.headers[PAGE_HEADER] === '1' && json) return true
    refuse(reply, 403, 'not-our-page', 'Open this page on the party address and try again.')
    return false
  }

  app.addHook('onRequest', async (req, reply) => {
    if (/^\/api\/(host|pair|party|site)\b/.test(req.url)) reply.header('Cache-Control', 'no-store')
  })

  /** What any page may know: the address to show, and whether parties can be started here. */
  app.get('/api/site', async () => ({ publicUrl: config.publicUrl, parties: problem === null }))

  /** Whether this phone may host, and the token its requests need. */
  app.get('/api/host', async (req) => {
    const grant = grantOf(req)
    return { ok: true, trusted: grant !== null, csrf: grant ? grants.csrf(grant.id) : null }
  })

  app.post('/api/host/unlock', { bodyLimit: 1024 }, async (req, reply) => {
    if (!fromOurPage(req, reply)) return reply
    if (problem) return refuse(reply, 403, 'hosting-off', 'Hosting is turned off on this server.')
    if (!o.failures.peek()) return refuse(reply, 429, 'rate-limited', 'Too many wrong keys. Wait a minute and try again.')
    const body = (req.body ?? {}) as { key?: unknown; remember?: unknown }
    // A phone's keyboard likes to add a space at the end of what it pastes.
    const typed = typeof body.key === 'string' ? body.key : ''
    if (!sameSecret(typed, config.organizerToken as string) && !sameSecret(typed.trim(), config.organizerToken as string)) {
      o.failures.take()
      return refuse(reply, 401, 'bad-key', WRONG_KEY)
    }
    // One grant per browser: the one it had ends here.
    const old = grantOf(req)
    if (old) {
      grants.revoke(old.id)
      o.onRevoked(old.id)
    }
    const { credential, grant, maxAgeS } = grants.issue(body.remember === true)
    setCookie(reply, credential, maxAgeS)
    return { ok: true, csrf: grants.csrf(grant.id) }
  })

  /** "Forget this phone": the grant ends on the server, whatever happens to the cookie. */
  app.post('/api/host/forget', { bodyLimit: 256 }, async (req, reply) => {
    if (!fromOurPage(req, reply)) return reply
    const grant = grantOf(req)
    if (grant) {
      if (!grants.checkCsrf(grant.id, req.headers[CSRF_HEADER])) return refuse(reply, 403, 'csrf', 'Reload the page and try again.')
      grants.revoke(grant.id)
      opens.delete(grant.id)
      o.onRevoked(grant.id)
    }
    setCookie(reply, null, null)
    return { ok: true }
  })

  const packInfo = o.pack ? packView(o.pack, o.games) : null

  /** What became of a TV's code. Reading it changes nothing: no scan, preview or guess uses a code up. */
  app.get<{ Params: { code: string } }>('/api/pair/:code', async (req, reply) => {
    const grant = grantOf(req)
    const status = displays.status(req.params.code, grant !== null)
    if (status === null) return refuse(reply, 429, 'rate-limited', 'Too many wrong codes. Wait a minute and try again.')
    return {
      ok: true,
      status,
      expiresInMs: displays.expiresInMs(req.params.code),
      pack: packInfo,
      // The phone that opened this party, back on the same page: it is told where the party is.
      room: grant ? displays.openedBy(req.params.code, grant.id) : null,
      // Dev only: the games a test party may play instead of the pack. Play never says there are any.
      ...(hasDevTools(config) ? { tests: testGames(o.games, o.visible), testRounds: TEST_ROUNDS } : {}),
    }
  })

  /** "Open lobby": the one request that uses a code up. Asking again after a lost answer gives the same room. */
  app.post<{ Params: { code: string } }>('/api/pair/:code/open', { bodyLimit: 1024 }, async (req, reply) => {
    if (!fromOurPage(req, reply)) return reply
    const grant = grantOf(req)
    if (!grant) return refuse(reply, 401, 'not-trusted', 'Unlock hosting on this phone first.')
    if (!grants.checkCsrf(grant.id, req.headers[CSRF_HEADER])) return refuse(reply, 403, 'csrf', 'Reload the page and try again.')
    const bucket = opens.get(grant.id) ?? new TokenBucket(OPENS_PER_MINUTE, OPENS_PER_MINUTE / 60, o.now)
    opens.set(grant.id, bucket)
    if (!bucket.take()) return refuse(reply, 429, 'rate-limited', 'One moment, then try again.')
    const pack = o.pack
    if (problem || !pack) return refuse(reply, 403, 'hosting-off', 'Hosting is turned off on this server.')

    const body = (req.body ?? {}) as { playing?: unknown; name?: unknown; test?: unknown }
    if (typeof body.playing !== 'boolean') return refuse(reply, 400, 'bad-request', 'Say whether the host plays.')
    const name = body.playing ? cleanName(body.name) : null
    if (body.playing && !name) return refuse(reply, 400, 'bad-name', 'Type a name, up to 12 characters.')

    // "Test a game" (dev only): one game for 1, 3 or 10 rounds in place of the pack. Play plays the pack and nothing else.
    let playlist = pack.playlist
    let title = pack.title
    let testing = false
    if (body.test !== undefined && body.test !== null) {
      if (!hasDevTools(config)) return refuse(reply, 403, 'dev-only', 'Parties here play the pack.')
      const t = body.test as { game?: unknown; rounds?: unknown }
      const game = typeof t.game === 'string' ? testGames(o.games, o.visible).find((g) => g.id === t.game) : undefined
      if (!game) return refuse(reply, 400, 'bad-request', 'Pick a game to test.')
      if (typeof t.rounds !== 'number' || !TEST_ROUNDS.includes(t.rounds)) return refuse(reply, 400, 'bad-request', 'Pick 1, 3 or 10 rounds.')
      playlist = Array.from({ length: t.rounds }, () => game.id)
      title = game.title
      testing = true
    }

    const claim = displays.claim(req.params.code, grant.id, () => {
      if (!testing && !playlist.every((id) => o.visible(id))) return { ok: false, error: 'game-hidden' }
      // On dev a party takes test bots, so it is a room that may have them; its results stay out of the statistics.
      const created = o.registry.create(hasDevTools(config) ? 'rehearsal' : 'measured', {
        preset: 'party',
        playlist,
        names: true,
        party: { pack: title, grant: grant.id, ...PARTY_SEATS },
        ...(testing ? { testing: true } : {}),
      })
      if (!created) return { ok: false, error: 'too-many-rooms' }
      if (name) created.room.setHostPlays(name)
      return { ok: true, room: created.room.code }
    })
    if (claim.ok) return reply.code(claim.already ? 200 : 201).send({ ok: true, room: claim.room, already: claim.already })
    switch (claim.error) {
      case 'already-connected':
        return refuse(reply, 409, claim.error, 'This TV is already connected. Scan the join code to play.')
      case 'expired':
        return refuse(reply, 410, claim.error, 'This code expired.')
      case 'screen-gone':
        return refuse(reply, 409, claim.error, 'That TV is not connected right now. Check its screen and try again.')
      case 'unknown-code':
        return refuse(reply, 404, claim.error, 'No screen shows that code. Check the TV.')
      case 'game-hidden':
        return refuse(reply, 503, claim.error, `${pack.title} is not available right now.`)
      default:
        return refuse(reply, 503, claim.error, 'The server is full. Try again later.')
    }
  })

  /** "Join a party" with a typed code: only whether there is such a room. */
  app.get<{ Params: { code: string } }>('/api/party/:code', async (req, reply) => {
    const code = normalizeRoomCode(req.params.code)
    if (code && o.registry.get(code)) return { ok: true, room: code }
    if (!partyMisses.take()) return refuse(reply, 429, 'rate-limited', 'Too many wrong codes. Wait a minute and try again.')
    return refuse(reply, 404, 'no-room', "We couldn't find that party. Check the code.")
  })
}
