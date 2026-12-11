/**
 * The HTTP server: Fastify for the pages, the health check and the statistics, socket.io for the
 * game. One process, one port. `createGameServer` is used by main.ts, the tests and the simulation.
 */
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import fastifyStatic from '@fastify/static'
import { isRoomCode } from '@duncederby/shared/room-code.ts'
import Fastify, { type FastifyInstance } from 'fastify'
import { Server } from 'socket.io'
import type { ServerConfig } from './config.ts'
import { type EventSink, FileEventLog, MemoryEventLog, TeeEventLog, logFilePath } from './event-log.ts'
import { attachGame } from './io.ts'
import type { RoomDeps } from './room.ts'
import { RoomRegistry } from './rooms.ts'
import { registerStats } from './stats-route.ts'

export interface GameServer {
  url: string
  port: number
  app: FastifyInstance
  io: Server
  registry: RoomRegistry
  /** In-memory copy of every event (tests and the simulation read it). */
  memory: MemoryEventLog
  close(): Promise<void>
}

const PAGES: Record<string, string> = {
  '/': 'index.html',
  '/host': 'host.html',
  '/stats': 'stats.html',
  '/specimen': 'specimen.html',
}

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
  "object-src 'none'",
].join('; ')

export async function createGameServer(config: ServerConfig, options: { quiet?: boolean } = {}): Promise<GameServer> {
  const memory = new MemoryEventLog()
  const sinks: EventSink[] = [memory]
  const file = config.logDir ? new FileEventLog(config.logDir) : null
  if (file) sinks.push(file)
  const log = new TeeEventLog(sinks)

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
  }
  const registry = new RoomRegistry(deps, config.maxRooms)

  const app = Fastify({ logger: false, trustProxy: true })
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'no-referrer')
    reply.header('Content-Security-Policy', CSP)
    return payload
  })

  app.get('/health', async () => ({ status: 'ok', uptimeS: Math.round(process.uptime()), rooms: registry.count, players: registry.players() }))
  registerStats(app, () => (config.logDir ? logFilePath(config.logDir) : null), memory)

  const clientDir = config.clientDir && existsSync(join(config.clientDir, 'index.html')) ? config.clientDir : null
  if (clientDir) {
    await app.register(fastifyStatic, {
      root: clientDir,
      index: false,
      wildcard: true,
      setHeaders(res, path) {
        // Vite puts hashed file names under assets/: cache them for good; everything else revalidates.
        res.header('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
    const page = (file: string) => async (_req: unknown, reply: import('fastify').FastifyReply) => {
      reply.header('Cache-Control', 'no-cache')
      return reply.sendFile(file)
    }
    for (const [path, file] of Object.entries(PAGES)) app.get(path, page(file))
    app.get('/host/:code', page('host.html'))
    app.get<{ Params: { segment: string } }>('/:segment', async (req, reply) => {
      if (isRoomCode(req.params.segment)) {
        reply.header('Cache-Control', 'no-cache')
        return reply.sendFile('play.html')
      }
      return reply.sendFile(req.params.segment)
    })
  } else {
    const missing = async (_req: unknown, reply: import('fastify').FastifyReply) =>
      reply.code(503).type('text/plain').send('The client is not built. Run npm run build.')
    for (const path of Object.keys(PAGES)) app.get(path, missing)
  }

  await app.listen({ port: config.port, host: config.host })
  const address = app.server.address()
  const port = typeof address === 'object' && address ? address.port : config.port

  const io = new Server(app.server, {
    maxHttpBufferSize: config.maxMessageBytes,
    pingInterval: 10_000,
    pingTimeout: 10_000,
    serveClient: false,
  })
  attachGame(io, registry, config)

  const sweeper = setInterval(() => registry.sweep(config.idleRoomMs), 60_000)
  sweeper.unref()

  if (!options.quiet) console.log(`Dunce Derby server on port ${port}${file ? `, log ${file.path}` : ''}${clientDir ? '' : ' (client not built)'}`)

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    app,
    io,
    registry,
    memory,
    async close() {
      clearInterval(sweeper)
      for (const t of timers) clearTimeout(t)
      registry.disposeAll()
      await new Promise<void>((resolve) => io.close(() => resolve()))
      await app.close().catch(() => undefined)
      await log.close()
    },
  }
}
