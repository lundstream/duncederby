/**
 * The Try page's routes, behind the admin token: every game (hidden ones too) with its visibility
 * switch; a game tried solo on this device from a step or a typed seed; a game tried in a private
 * Rehearsal room with server-run bots.
 *
 * A Try uses the game's own task, submission, resolution and views, exactly as real play. Solo Try
 * runs are kept in memory only (never in the solo store) and logged as `try_started` and
 * `try_finished`; Try rooms are Rehearsal rooms marked `try`. The statistics leave both out.
 */
import { randomBytes } from 'node:crypto'
import { type GameServer, PlayerError } from '@duncederby/shared/game/contract.ts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { AdminAccess } from './admin.ts'
import type { ServerConfig } from './config.ts'
import type { LogEvent } from './event-log.ts'
import type { GameRegistry } from './games.ts'
import { MAX_BOTS_PER_ADD } from './room.ts'
import type { RoomRegistry } from './rooms.ts'
import { type SoloView, soloResult } from './solo.ts'
import type { Visibility } from './visibility.ts'

export interface TryOptions {
  config: ServerConfig
  games: GameRegistry
  registry: RoomRegistry
  visibility: Visibility
  access: AdminAccess
  log(e: LogEvent): void
  now(): number
}

/** A solo Try: one attempt at one task, in memory. */
interface TryRun {
  id: string
  game: string
  seed: number
  step: number | null
  label: string
  practice: boolean
  state: unknown
  sub: unknown | null
  startedAt: number
  finished: boolean
}

/** What the Try page shows of a solo Try: the solo page's view, plus the seed. */
export interface TryView extends SoloView {
  seed: number
}

/** Solo Try runs kept at once (the oldest goes first). */
const MAX_RUNS = 200

/** The game list for the Try page: facts, step labels and visibility. */
export interface TryGame {
  id: string
  title: string
  instruction: string
  modes: string[]
  formats: string[]
  minEntries: number
  roundMs: number
  steps: Array<{ label: string; practice: boolean }>
  visible: boolean
}

export function registerTry(app: FastifyInstance, o: TryOptions): void {
  const runs = new Map<string, TryRun>()
  const { isAdmin, deny } = o.access

  const refuse = (reply: FastifyReply, code: number, error: string, message: string) =>
    reply.code(code).header('Cache-Control', 'no-store').send({ ok: false, error, message })

  const games = (): TryGame[] =>
    o.games.list().map((g) => ({
      id: g.facts.id,
      title: g.facts.title,
      instruction: g.facts.instruction,
      modes: [...g.facts.modes],
      formats: [...g.facts.formats],
      minEntries: g.facts.minEntries,
      roundMs: g.facts.roundMs,
      steps: (g.steps ?? []).map((s) => ({ label: s.label, practice: s.practice === true })),
      visible: o.visibility.isVisible(g.facts.id),
    }))

  /** The task of a Try: a step's seed, a typed seed (0 to 4294967295), or a new one. */
  const chosen = (
    g: GameServer,
    body: { step?: unknown; seed?: unknown },
  ): { seed: number; step: number | null; label: string; practice: boolean } | string => {
    if (body.step !== undefined && body.step !== null && body.step !== '') {
      const i = Number(body.step)
      const s = Number.isInteger(i) ? g.steps?.[i] : undefined
      if (!s) return 'That step does not exist.'
      return { seed: s.seed >>> 0, step: i, label: s.label, practice: s.practice === true }
    }
    let seed: number
    if (body.seed === undefined || body.seed === null || body.seed === '') seed = randomBytes(4).readUInt32LE(0)
    else {
      seed = Number(body.seed)
      if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return 'A seed is a whole number from 0 to 4294967295.'
    }
    return { seed, step: null, label: `Seed ${seed}`, practice: false }
  }

  const viewOf = (g: GameServer, run: TryRun): TryView => {
    const task = g.task(run.seed)
    return {
      game: run.game,
      title: g.facts.title,
      step: run.step ?? -1,
      label: run.label,
      practice: run.practice,
      task: g.publicTask(task),
      finished: run.finished,
      locked: run.sub !== null ? g.lockedView(task, run.sub) : null,
      mine: g.privateView ? g.privateView(task, run.state, { solo: true }) : null,
      result: soloResult(g, task, run.state, run.sub, run.finished, 'you'),
      next: null,
      seed: run.seed,
    }
  }

  const runOf = (req: FastifyRequest<{ Params: { run: string } }>): { run: TryRun; g: GameServer } | null => {
    const run = runs.get(req.params.run)
    const g = run ? o.games.get(run.game) : undefined
    return run && g ? { run, g } : null
  }

  app.get('/api/admin/games', async (req, reply) => {
    if (!isAdmin(req)) return deny(reply)
    reply.header('Cache-Control', 'no-store')
    return { ok: true, games: games() }
  })

  app.post('/api/admin/visibility', { bodyLimit: 1024 }, async (req, reply) => {
    if (!isAdmin(req)) return deny(reply)
    reply.header('Cache-Control', 'no-store')
    const body = (req.body ?? {}) as { game?: unknown; visible?: unknown }
    if (typeof body.game !== 'string' || !o.games.get(body.game) || typeof body.visible !== 'boolean') {
      return refuse(reply, 400, 'bad-request', 'Name a game on this server and whether it is visible.')
    }
    o.visibility.set(body.game, body.visible)
    o.log({ type: 'visibility', minigame: body.game, visible: body.visible })
    return { ok: true, games: games() }
  })

  /* ---------- Solo ---------- */

  app.post('/api/admin/try/solo', { bodyLimit: 1024 }, async (req, reply) => {
    if (!isAdmin(req)) return deny(reply)
    reply.header('Cache-Control', 'no-store')
    const body = (req.body ?? {}) as { game?: unknown; step?: unknown; seed?: unknown }
    const g = typeof body.game === 'string' ? o.games.get(body.game) : undefined
    if (!g) return refuse(reply, 404, 'no-game', 'There is no such game on this server.')
    if (!g.facts.modes.includes('solo')) return refuse(reply, 400, 'no-solo', `${g.facts.title} is played in rooms only. Try it in a room.`)
    const c = chosen(g, body)
    if (typeof c === 'string') return refuse(reply, 400, 'bad-request', c)
    const run: TryRun = {
      id: randomBytes(12).toString('hex'),
      game: g.facts.id,
      ...c,
      state: g.start ? g.start(g.task(c.seed), { solo: true }) : null,
      sub: null,
      startedAt: o.now(),
      finished: false,
    }
    runs.set(run.id, run)
    for (const id of runs.keys()) {
      if (runs.size <= MAX_RUNS) break
      runs.delete(id)
    }
    o.log({ type: 'try_started', minigame: run.game, solo: true, seed: run.seed, step: run.step })
    return { ok: true, run: run.id, view: viewOf(g, run) }
  })

  app.post<{ Params: { run: string } }>('/api/admin/try/solo/:run/act', { bodyLimit: 4096 }, async (req, reply) => {
    if (!isAdmin(req)) return deny(reply)
    reply.header('Cache-Control', 'no-store')
    const t = runOf(req)
    if (!t) return refuse(reply, 404, 'no-run', 'That Try has ended. Start it again.')
    if (!t.g.act) return refuse(reply, 400, 'no-action', 'This game takes no actions.')
    let out: { state: unknown; reply?: unknown }
    try {
      out = t.g.act(t.g.task(t.run.seed), t.run.state, (req.body as { action?: unknown } | null)?.action, { solo: true })
    } catch (e) {
      if (e instanceof PlayerError) return refuse(reply, 400, 'invalid-entry', e.message)
      throw e
    }
    t.run.state = out.state
    return { ok: true, view: viewOf(t.g, t.run), reply: out.reply ?? null }
  })

  app.post<{ Params: { run: string } }>('/api/admin/try/solo/:run/submit', { bodyLimit: 4096 }, async (req, reply) => {
    if (!isAdmin(req)) return deny(reply)
    reply.header('Cache-Control', 'no-store')
    const t = runOf(req)
    if (!t) return refuse(reply, 404, 'no-run', 'That Try has ended. Start it again.')
    // Locked is final, as in real play.
    if (t.run.finished) return { ok: true, view: viewOf(t.g, t.run) }
    const task = t.g.task(t.run.seed)
    let sub: unknown
    try {
      sub = t.g.submission(task, (req.body as { submission?: unknown } | null)?.submission, t.run.state, { solo: true })
    } catch (e) {
      if (e instanceof PlayerError) return refuse(reply, 400, 'invalid-entry', e.message)
      throw e
    }
    t.run.state = t.g.afterLock ? t.g.afterLock(task, t.run.state, sub, { solo: true }) : t.run.state
    t.run.sub = sub
    t.run.finished = true
    o.log({ type: 'try_finished', minigame: t.run.game, solo: true, ms: o.now() - t.run.startedAt })
    return { ok: true, view: viewOf(t.g, t.run) }
  })

  /* ---------- Rooms ---------- */

  // A private Rehearsal room playing one game from the chosen seed, with server-run bots. The
  // Points format when the game allows it (one round per session), otherwise Elimination.
  app.post('/api/admin/try/room', { bodyLimit: 1024 }, async (req, reply) => {
    if (!isAdmin(req)) return deny(reply)
    reply.header('Cache-Control', 'no-store')
    const body = (req.body ?? {}) as { game?: unknown; step?: unknown; seed?: unknown; bots?: unknown }
    const g = typeof body.game === 'string' ? o.games.get(body.game) : undefined
    if (!g) return refuse(reply, 404, 'no-game', 'There is no such game on this server.')
    if (!g.facts.modes.includes('room')) return refuse(reply, 400, 'no-room-mode', `${g.facts.title} is a solo game. Try it solo.`)
    const c = chosen(g, body)
    if (typeof c === 'string') return refuse(reply, 400, 'bad-request', c)
    // Enough bots for a counted round with you in it; three by default.
    const least = Math.max(1, g.facts.minEntries - 1)
    const bots = body.bots === undefined || body.bots === '' ? Math.max(3, least) : Number(body.bots)
    if (!Number.isInteger(bots) || bots < least || bots > MAX_BOTS_PER_ADD) {
      return refuse(reply, 400, 'bad-request', `Choose ${least} to ${MAX_BOTS_PER_ADD} test bots for ${g.facts.title}.`)
    }
    const preset = g.facts.formats.includes('points') ? 'party' : 'stream'
    const created = o.registry.create('rehearsal', { preset, playlist: [g.facts.id], names: false, trial: { seed: c.seed } })
    if (!created) return refuse(reply, 503, 'too-many-rooms', 'The server is full. Try again later.')
    const added = created.room.addServerBots(bots, o.config.maxRoomPlayers)
    if (!added.ok) return refuse(reply, 400, added.error, 'The bots could not join.')
    o.log({ type: 'try_started', minigame: g.facts.id, solo: false, seed: c.seed, step: c.step, room: created.room.code, bots })
    return reply.code(201).send({
      ok: true,
      room: created.room.code,
      secret: created.secret,
      preset,
      seed: c.seed,
      label: c.label,
      bots,
      publicUrl: o.config.publicUrl,
    })
  })
}
