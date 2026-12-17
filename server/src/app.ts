/**
 * The HTTP server: Fastify for the pages, the health check, room creation and the statistics,
 * socket.io for the game. One process, one port. `createGameServer` is used by main.ts, the tests
 * and the simulation.
 *
 * Addresses shown to anyone are built from PUBLIC_URL when it is set (sent to the clients in the
 * hello reply and the room creation reply), never from forwarded host headers: `trustProxy` is off,
 * and no IP address is read or stored.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import fastifyStatic from '@fastify/static'
import { PING_INTERVAL_MS, PING_TIMEOUT_MS, SOCKET_PATH } from '@duncederby/shared/protocol.ts'
import { isRoomCode } from '@duncederby/shared/room-code.ts'
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify'
import { Server } from 'socket.io'
import { registerAdmin } from './admin.ts'
import { hasDevTools, markDevPage, NOINDEX, playPage } from './app-env.ts'
import { buildCommit } from './build-info.ts'
import type { ServerConfig } from './config.ts'
import { type DisplayDeps, Displays } from './displays.ts'
import { type EventSink, FileEventLog, MemoryEventLog, TeeEventLog, logFilePath } from './event-log.ts'
import { type GameRegistry, loadGames } from './games.ts'
import { HostGrants } from './host-grants.ts'
import { hostingProblem, registerHosting } from './hosting.ts'
import { attachGame, type SocketLayer } from './io.ts'
import { fromElsewhere } from './origin.ts'
import { loadPacks } from './packs.ts'
import { TokenBucket } from './rate-limit.ts'
import type { RoomDeps } from './room.ts'
import { RoomRegistry } from './rooms.ts'
import { registerSolo } from './solo.ts'
import { SoloStore } from './solo-store.ts'
import { registerTry } from './try.ts'
import { Visibility } from './visibility.ts'

export interface GameServer {
  url: string
  port: number
  app: FastifyInstance
  io: Server
  registry: RoomRegistry
  games: GameRegistry
  /** In-memory copy of every event (tests and the simulation read it). */
  memory: MemoryEventLog
  close(): Promise<void>
}

export interface GameServerOptions {
  quiet?: boolean
  /** Replaces parts of the room's dependencies (tests: a fake clock, seeded randomness). */
  deps?: Partial<RoomDeps>
  /** The games (tests); otherwise read from the games folder. */
  games?: GameRegistry
  /** A waiting TV's six digits (tests and captures). */
  randomCode?: DisplayDeps['randomCode']
}

/** The repository (or the image's /app): where build.json or .git tells the commit. */
const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..')

/** Public pages; the room pages (/<CODE>, /stage/<CODE>, /control/<CODE>) are routed below. */
const PAGES: Record<string, string> = {
  '/': 'index.html',
  // A TV waiting to be set up is the stage page before it has a room.
  '/tv': 'stage.html',
  '/pair': 'pair.html',
  '/pair/:code': 'pair.html',
  '/join': 'join.html',
  '/stream': 'stream.html',
}

const HTML_FILE = /\.html?$/i

/** Content-Security-Policy: everything from this origin, nothing inline, nothing from elsewhere. */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ')

export async function createGameServer(config: ServerConfig, options: GameServerOptions = {}): Promise<GameServer> {
  const dev = hasDevTools(config)
  const memory = new MemoryEventLog(options.deps?.now)
  const sinks: EventSink[] = [memory]
  const file = config.logDir ? new FileEventLog(config.logDir) : null
  if (file) sinks.push(file)
  const log = new TeeEventLog(sinks)

  const games = options.games ?? (await loadGames(config.gamesDir ?? undefined, { quiet: options.quiet }))
  // The games ordinary visitors see (visibility.ts): kept next to the log, so it survives a redeploy.
  const visibility = new Visibility(
    config.logDir,
    games.list().map((g) => g.facts.id),
  )
  const visible = (id: string): boolean => visibility.isVisible(id)
  const timers = new Set<NodeJS.Timeout>()
  const deps: RoomDeps = {
    now: () => Date.now(),
    schedule(fn, ms) {
      const t = setTimeout(() => {
        timers.delete(t)
        fn()
      }, ms)
      timers.add(t)
      return () => {
        clearTimeout(t)
        timers.delete(t)
      }
    },
    random32: () => randomBytes(4).readUInt32LE(0),
    log: (e) => log.write(e),
    roundMs: config.roundMs,
    graceMs: config.graceMs,
    ...options.deps,
    games: options.deps?.games ?? games,
    visible,
    devTools: dev,
  }
  const registry = new RoomRegistry(deps, config.maxRooms, config.maxControlSessions)

  const app = Fastify({ logger: false, trustProxy: false })
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'no-referrer')
    reply.header('Content-Security-Policy', CSP)
    if (dev) reply.header(NOINDEX.name, NOINDEX.value)
    return payload
  })
  // Nothing here is changed by a page of another origin, whatever cookies the browser has.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || !fromElsewhere(req.headers, config.publicUrl)) return
    return reply.code(403).header('Cache-Control', 'no-store').send({ ok: false, error: 'wrong-origin' })
  })

  // The commit the server was built from (build-info.ts), read once at start, and the environment it
  // is. `rooms` counts the rooms that exist now (a deploy asks); nothing here says who is in them. Play
  // says no more than a deploy needs.
  const commit = buildCommit(REPO_ROOT)
  app.get('/health', async () => ({
    status: 'ok',
    commit,
    environment: dev ? 'dev' : 'play',
    rooms: registry.count,
    ...(dev ? { uptimeS: Math.round(process.uptime()), players: registry.players() } : {}),
  }))

  // The visible games: their facts only (titles, modes, formats), for the pages that list them.
  app.get('/api/games', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store')
    return {
      games: games
        .list()
        .filter((g) => visible(g.facts.id))
        .map((g) => ({ ...g.facts, steps: g.steps?.map((s) => ({ label: s.label, practice: s.practice === true })) ?? [] })),
    }
  })

  const clientDir = config.clientDir && existsSync(join(config.clientDir, 'index.html')) ? config.clientDir : null
  // Every page is sent here and nowhere else, so on dev every page carries the marker and on play none
  // has a developer's part.
  const pageCache = new Map<string, string>()
  const pageHtml = (dir: string, page: string): string => {
    const html = pageCache.get(page) ?? (dev ? markDevPage : playPage)(readFileSync(join(dir, page), 'utf8'))
    pageCache.set(page, html)
    return html
  }
  const sendPage = clientDir
    ? (reply: FastifyReply, page: string, status = 200): FastifyReply =>
        reply.header('Cache-Control', 'no-store').code(status).type('text/html; charset=utf-8').send(pageHtml(clientDir, page))
    : null

  if (clientDir) {
    await app.register(fastifyStatic, {
      root: clientDir,
      index: false,
      // Pages are only served through their routes (/stats checks the admin session), never by file
      // name, however the path to the file is written.
      wildcard: true,
      allowedPath: (path) => !HTML_FILE.test(path),
      setHeaders(res, path) {
        // Vite puts hashed file names under assets/: cache them for good; everything else revalidates.
        res.header('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
  }

  // Solo play: its own store next to the log; the test clock moves solo dates (only with ALLOW_TEST_CLOCK=1).
  let clockOffsetMs = 0
  const soloNow = (): number => deps.now() + clockOffsetMs
  const solo = new SoloStore(config.logDir)
  registerSolo(app, { config, games, store: solo, log: deps.log, now: soloNow, visible })

  // Wrong tokens and keys, for every route that takes one and for all clients together.
  const failures = new TokenBucket(config.authFailuresPerMinute, config.authFailuresPerMinute / 60, deps.now)
  const access = registerAdmin(app, {
    config,
    failures,
    registry,
    games,
    visible,
    logPath: () => (config.logDir ? logFilePath(config.logDir) : null),
    memory,
    sendPage,
    now: deps.now,
    moveClock:
      dev && config.allowTestClock
        ? (ms) => {
            clockOffsetMs = ms
          }
        : null,
  })
  if (dev) registerTry(app, { config, games, registry, visibility, access, log: deps.log, now: deps.now })

  // "Start a party": the phones that may host, the TVs that wait, and the pack they play.
  const pack = loadPacks(games, { quiet: options.quiet })[0] ?? null
  const grants = new HostGrants({ dir: config.logDir, key: config.organizerToken, appEnv: dev ? 'dev' : 'play', now: deps.now })
  const displays = new Displays({ now: deps.now, schedule: deps.schedule, ...(options.randomCode ? { randomCode: options.randomCode } : {}) })
  let sockets: SocketLayer | null = null
  registerHosting(app, { config, registry, games, grants, displays, pack, visible, failures, now: deps.now, onRevoked: (id) => sockets?.revoked(id) })
  const noParties = hostingProblem(config, pack)

  if (sendPage) {
    const page = (file: string) => async (_req: unknown, reply: FastifyReply) => sendPage(reply, file)
    for (const [path, file] of Object.entries(PAGES)) app.get(path, page(file))
    // The raw room setup is a developer's tool; on play /host is the Stream setup alone.
    app.get('/host', page(dev ? 'host.html' : 'stream.html'))
    // The two private pages are never listed or shown to anyone but their owner.
    app.get('/stage/:code', page('stage.html'))
    app.get('/control/:code', page('control.html'))
    app.get('/solo/:game/:step', page('solo.html'))
    app.get<{ Params: { segment: string } }>('/:segment', async (req, reply) => {
      const segment = req.params.segment
      if (isRoomCode(segment)) return sendPage(reply, 'play.html')
      if (HTML_FILE.test(segment)) return reply.code(404).type('text/plain').send('Not found')
      return reply.sendFile(segment)
    })
  } else {
    const missing = async (_req: unknown, reply: FastifyReply) => reply.code(503).type('text/plain').send('The client is not built. Run npm run build.')
    for (const path of [...Object.keys(PAGES), '/host']) app.get(path, missing)
  }

  await app.listen({ port: config.port, host: config.host })
  const address = app.server.address()
  const port = typeof address === 'object' && address ? address.port : config.port

  // WebSocket first through an upgrade from long polling (the client's default order), so a proxy
  // that blocks the upgrade still leaves a working connection.
  const io = new Server(app.server, {
    path: SOCKET_PATH,
    maxHttpBufferSize: config.maxMessageBytes,
    pingInterval: PING_INTERVAL_MS,
    pingTimeout: PING_TIMEOUT_MS,
    serveClient: false,
    transports: ['polling', 'websocket'],
  })
  sockets = attachGame(io, registry, config, { grants, displays, games: pack && !noParties ? [...new Set(pack.playlist)] : null })

  const sweeper = setInterval(() => registry.sweep(config.idleRoomMs), 60_000)
  sweeper.unref()

  if (!options.quiet) {
    const notes = [
      `environment ${dev ? 'dev' : 'play'}`,
      file ? `log ${file.path}` : 'log in memory',
      clientDir ? null : 'client not built',
      config.organizerToken ? null : 'room creation off (ORGANIZER_TOKEN unset)',
      config.adminToken ? null : 'statistics locked (ADMIN_TOKEN unset)',
      config.publicUrl ? 'addresses from PUBLIC_URL' : 'addresses from the page (PUBLIC_URL unset)',
      noParties === 'no-address' ? 'parties off (play needs PUBLIC_URL)' : noParties === 'no-pack' ? 'parties off (no pack it can play)' : null,
    ].filter(Boolean)
    console.log(`Dunce Derby server on port ${port}: ${notes.join(', ')}`)
  }

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    app,
    io,
    registry,
    games,
    memory,
    async close() {
      clearInterval(sweeper)
      displays.dispose()
      for (const t of timers) clearTimeout(t)
      registry.disposeAll()
      await new Promise<void>((resolve) => io.close(() => resolve()))
      await app.close().catch(() => undefined)
      await log.close()
    },
  }
}
