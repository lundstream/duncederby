/**
 * The organizer's and the admin's HTTP routes.
 *
 * Room creation (POST /api/rooms) needs ORGANIZER_TOKEN in the request body, typed into a form,
 * never in a URL. Unset, creation is refused. Play creates ordinary Stream rooms this way and nothing
 * else: no room type, no playlist, no Party room (those are opened from a TV, hosting.ts).
 *
 * The statistics need ADMIN_TOKEN: the /stats page, its data (GET /api/stats), and the log
 * download (GET /api/log). The token is sent in a form (POST /stats/login, which sets an HttpOnly
 * session cookie) or in an `Authorization: Bearer` header (scripts), never in a URL. Unset,
 * everything is denied. There is no live feed. Dev has more pages behind the same token: /try and
 * /specimen.
 *
 * Wrong tokens are counted for all clients together (no IP addresses are kept): past
 * `authFailuresPerMinute`, every attempt is refused until the bucket refills.
 */
import { randomBytes, createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { type LogLine, summarizeGames, summarizeRoundsByGame, summarizeSolo } from '@duncederby/shared/stats.ts'
import type { RoomMode } from '@duncederby/shared/protocol.ts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { hasDevTools } from './app-env.ts'
import type { ServerConfig } from './config.ts'
import { sameSecret } from './control-auth.ts'
import type { MemoryEventLog } from './event-log.ts'
import { cookieOf } from './origin.ts'
import type { TokenBucket } from './rate-limit.ts'
import type { GameRegistry } from './games.ts'
import type { RoomRegistry } from './rooms.ts'

/** Over https with the prefix that keeps it to this exact host: no sibling subdomain can read or plant it. */
export const adminCookieName = (config: Pick<ServerConfig, 'publicUrl'>): string => (config.publicUrl ? '__Host-dd_admin' : 'dd_admin')
const ADMIN_SESSION_MS = 12 * 60 * 60_000

export function readLogLines(path: string | null, memory: MemoryEventLog): LogLine[] {
  if (path && existsSync(path)) {
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .flatMap((l) => {
        try {
          const v = JSON.parse(l) as unknown
          return typeof v === 'object' && v !== null && typeof (v as LogLine).type === 'string' ? [v as LogLine] : []
        } catch {
          return []
        }
      })
  }
  return memory.events
}

function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization
  return typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7) : null
}

export interface AdminOptions {
  config: ServerConfig
  registry: RoomRegistry
  games: GameRegistry
  /** Whether a game may be started by ordinary visitors and organizers (the visibility setting). */
  visible(id: string): boolean
  logPath: () => string | null
  memory: MemoryEventLog
  /** Serves a page of the built client, or null when the client is not built. */
  sendPage: ((reply: FastifyReply, file: string, status?: number) => FastifyReply) | null
  now?: () => number
  /** Wrong organizer, hosting and admin tokens, all clients together. */
  failures: TokenBucket
  /** Moves the solo clock by this many ms (ALLOW_TEST_CLOCK=1 only), or null when not allowed. */
  moveClock?: ((ms: number) => void) | null
}

export interface AdminAccess {
  /** The request carries the admin token (a header) or a valid admin session (the cookie). */
  isAdmin(req: FastifyRequest): boolean
  /** The 401 reply for a request without it. */
  deny(reply: FastifyReply): FastifyReply
}

/** The pages behind the admin token; the sign-in form returns to the one it was shown on. */
const ADMIN_PAGES: Record<string, string> = { '/stats': 'stats.html' }
const DEV_ADMIN_PAGES: Record<string, string> = { '/try': 'try.html', '/specimen': 'specimen.html' }

export function registerAdmin(app: FastifyInstance, o: AdminOptions): AdminAccess {
  const { config } = o
  const now = o.now ?? Date.now
  const { failures } = o
  const dev = hasDevTools(config)
  const pages = dev ? { ...ADMIN_PAGES, ...DEV_ADMIN_PAGES } : ADMIN_PAGES
  const adminCookie = adminCookieName(config)
  /** Admin session digest (hex) -> expiry. */
  const sessions = new Map<string, number>()
  const digest = (v: string): string => createHash('sha256').update(v, 'utf8').digest('hex')
  const secure = config.publicUrl !== null

  // Forms post as application/x-www-form-urlencoded; small bodies only.
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 2048 }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)))
  })

  const isAdmin = (req: FastifyRequest): boolean => {
    if (!config.adminToken) return false
    const b = bearer(req)
    if (b !== null) return sameSecret(b, config.adminToken)
    const c = cookieOf(req.headers.cookie, adminCookie)
    if (!c) return false
    const key = digest(c)
    const until = sessions.get(key)
    if (until === undefined) return false
    if (until < now()) {
      sessions.delete(key)
      return false
    }
    return true
  }

  const deny = (reply: FastifyReply) =>
    reply.code(401).header('Cache-Control', 'no-store').send({ ok: false, error: 'unauthorized', message: 'The admin token is missing or not right.' })

  /* ---------- Rooms ---------- */

  app.post('/api/rooms', { bodyLimit: 1024 }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (!config.organizerToken) {
      return reply.code(403).send({ ok: false, error: 'creation-off', message: 'Room creation is turned off on this server: ORGANIZER_TOKEN is not set.' })
    }
    if (!failures.peek()) return reply.code(429).send({ ok: false, error: 'rate-limited', message: 'Too many wrong tokens. Wait a minute and try again.' })
    const body = (req.body ?? {}) as { organizerToken?: unknown; mode?: unknown; game?: unknown; preset?: unknown; playlist?: unknown; names?: unknown }
    if (!sameSecret(body.organizerToken, config.organizerToken)) {
      failures.take()
      return reply.code(401).send({ ok: false, error: 'bad-token', message: 'That organizer token is not right.' })
    }
    // Play creates one kind of room here: a Stream room with the server's own game. Everything else is a developer's tool.
    if (
      !dev &&
      ((body.mode !== undefined && body.mode !== 'measured') || (body.preset !== undefined && body.preset !== 'stream') || 'playlist' in body || 'game' in body)
    )
      return reply.code(403).send({ ok: false, error: 'not-offered', message: 'This server does not offer that.' })
    const mode = body.mode ?? 'measured'
    if (mode !== 'rehearsal' && mode !== 'measured') return reply.code(400).send({ ok: false, error: 'bad-request', message: 'Choose Rehearsal or Measured.' })
    const preset = body.preset === undefined ? 'stream' : body.preset
    if (preset !== 'stream' && preset !== 'party') return reply.code(400).send({ ok: false, error: 'bad-request', message: 'Choose Stream or Party.' })
    if (body.names !== undefined && typeof body.names !== 'boolean')
      return reply.code(400).send({ ok: false, error: 'bad-request', message: 'Names are on or off.' })
    const format = preset === 'party' ? 'points' : 'elimination'
    // The playlist: as asked, a single game, or the first game that can be played in this format.
    const playable = o.games.list().filter((g) => g.facts.modes.includes('room') && g.facts.formats.includes(format) && o.visible(g.facts.id))
    const asked = Array.isArray(body.playlist) ? body.playlist : body.game !== undefined ? [body.game] : [playable[0]?.facts.id]
    if (asked.length === 0 || asked.length > 20) return reply.code(400).send({ ok: false, error: 'bad-playlist', message: 'A playlist has 1 to 20 games.' })
    const playlist: string[] = []
    for (const id of asked) {
      const g = playable.find((x) => x.facts.id === id)
      if (!g) {
        const title = typeof id === 'string' ? (o.games.get(id)?.facts.title ?? id) : 'That game'
        return reply
          .code(400)
          .send({ ok: false, error: 'bad-game', message: `${title} cannot be played in a ${preset === 'party' ? 'Party' : 'Stream'} room.` })
      }
      playlist.push(g.facts.id)
    }
    const created = o.registry.create(mode as RoomMode, { preset, playlist, ...(body.names === undefined ? {} : { names: body.names as boolean }) })
    if (!created) return reply.code(503).send({ ok: false, error: 'too-many-rooms', message: 'The server is full. Try again later.' })
    return reply.code(201).send({ ok: true, room: created.room.code, mode, preset, playlist, secret: created.secret, publicUrl: config.publicUrl })
  })

  /* ---------- Statistics ---------- */

  for (const [path, page] of Object.entries(pages)) {
    app.get(path, async (req, reply) => {
      reply.header('Cache-Control', 'no-store')
      if (!o.sendPage) return reply.code(503).type('text/plain').send('The client is not built. Run npm run build.')
      return isAdmin(req) ? o.sendPage(reply, page) : o.sendPage(reply, 'admin.html', 401)
    })
  }

  app.post('/stats/login', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    const body = (req.body ?? {}) as { token?: unknown; next?: unknown }
    // Back to the page the form was on: only one of the admin pages, never an address from the request.
    const back = typeof body.next === 'string' && Object.hasOwn(pages, body.next) ? body.next : '/stats'
    if (!config.adminToken) return reply.redirect(`${back}?off=1`, 303)
    if (!failures.peek()) return reply.redirect(`${back}?wait=1`, 303)
    if (!sameSecret(body.token, config.adminToken)) {
      failures.take()
      return reply.redirect(`${back}?denied=1`, 303)
    }
    const session = randomBytes(32).toString('base64url')
    sessions.set(digest(session), now() + ADMIN_SESSION_MS)
    for (const [k, until] of sessions) if (until < now()) sessions.delete(k)
    reply.header('Set-Cookie', `${adminCookie}=${session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${ADMIN_SESSION_MS / 1000}${secure ? '; Secure' : ''}`)
    return reply.redirect(back, 303)
  })

  app.post('/stats/logout', async (req, reply) => {
    const c = cookieOf(req.headers.cookie, adminCookie)
    if (c) sessions.delete(digest(c))
    reply.header('Set-Cookie', `${adminCookie}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`)
    return reply.redirect('/stats', 303)
  })

  app.get<{ Querystring: { rehearsal?: string } }>('/api/stats', async (req, reply) => {
    if (!isAdmin(req)) return deny(reply)
    reply.header('Cache-Control', 'no-store')
    const events = readLogLines(o.logPath(), o.memory)
    const includeRehearsal = req.query.rehearsal === '1'
    // Sessions; Rehearsal rooms (Try rooms and every test bot with them) only when asked for.
    const all = summarizeGames(events)
    const games = all.filter((g) => includeRehearsal || g.mode !== 'rehearsal')
    const kept = new Set(games.map((g) => g.game))
    // Titles and step counts of the games still on the server; a removed game shows its id.
    const titles: Record<string, string> = {}
    const steps: Record<string, number> = {}
    for (const g of o.games.list()) {
      titles[g.facts.id] = g.facts.title
      steps[g.facts.id] = g.steps?.length ?? 0
    }
    return {
      generatedAt: new Date(now()).toISOString(),
      events: events.length,
      includeRehearsal,
      rehearsalGames: all.filter((g) => g.mode === 'rehearsal').length,
      // Newest session first on the page.
      games: games.reverse(),
      rounds: summarizeRoundsByGame(events, (session) => kept.has(session)),
      solo: summarizeSolo(events),
      titles,
      steps,
    }
  })

  // Verification only: move the solo clock by whole days (dev, ALLOW_TEST_CLOCK=1 and the admin token).
  const { moveClock } = o
  if (moveClock)
    app.post('/api/admin/clock', { bodyLimit: 256 }, async (req, reply) => {
      reply.header('Cache-Control', 'no-store')
      if (!isAdmin(req)) return deny(reply)
      const days = (req.body as { days?: unknown } | null)?.days
      if (!Number.isInteger(days) || (days as number) < 0 || (days as number) > 400)
        return reply.code(400).send({ ok: false, error: 'bad-request', message: 'days must be a whole number from 0 to 400.' })
      moveClock((days as number) * 86_400_000)
      return { ok: true, days }
    })

  app.get('/api/log', async (req, reply) => {
    if (!isAdmin(req)) return deny(reply)
    reply.header('Cache-Control', 'no-store')
    reply.header('Content-Disposition', 'attachment; filename="events.jsonl"')
    reply.type('application/x-ndjson; charset=utf-8')
    const path = o.logPath()
    if (path && existsSync(path)) return reply.send(readFileSync(path))
    return reply.send(o.memory.events.map((e) => JSON.stringify(e)).join('\n') + (o.memory.events.length ? '\n' : ''))
  })

  return { isAdmin, deny }
}
