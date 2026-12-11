/**
 * Solo play over HTTP: the step list of every solo game, opening (or resuming) a step, and locking
 * the step's submission. The game's server part does the work (`task`, `submission`, `resolve`,
 * `lockedView`, `entryView`, `show`) exactly as in a room; solo has no clock.
 *
 * The anonymous player id travels in the `X-Solo-Player` header, never in a URL or the log. The
 * dates are calendar dates in TIME_ZONE (shared/src/solo.ts decides which steps are open).
 */
import { type GameServer, PlayerError } from '@duncederby/shared/game/contract.ts'
import { localDate, type StepState, stepStates } from '@duncederby/shared/solo.ts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { ServerConfig } from './config.ts'
import type { LogEvent } from './event-log.ts'
import type { GameRegistry } from './games.ts'
import { TokenBucket } from './rate-limit.ts'
import { isPlayerId, newPlayerId, playerKey, type SoloAttempt, type SoloStore } from './solo-store.ts'

export const PLAYER_HEADER = 'x-solo-player'

export interface SoloStepView {
  label: string
  practice: boolean
  status: StepState['status']
  opensOn: string | null
}

export interface SoloGameView {
  id: string
  title: string
  instruction: string
  steps: SoloStepView[]
}

export interface SoloView {
  game: string
  title: string
  step: number
  label: string
  practice: boolean
  /** The game's public view of the step's task. */
  task: unknown
  /** The player's locked submission (the game's `lockedView`), once finished. */
  locked: unknown | null
  /** The game's private view of the player's state (games with actions): everything the player may see now. */
  mine: unknown | null
  /** The step is finished (its submission is locked). */
  finished: boolean
  /** The outcome and the game's picture of it, once finished and the game allows it. */
  result: { entry: unknown; show: unknown } | null
  /** The next step's state, or null after the last step. */
  next: SoloStepView | null
}

export interface SoloOptions {
  config: ServerConfig
  games: GameRegistry
  store: SoloStore
  log(e: LogEvent): void
  /** The solo clock (the server's clock, moved by the test clock when that is allowed). */
  now(): number
  /** Whether a game may be started by ordinary visitors right now (visibility). */
  visible(id: string): boolean
}

const soloGames = (o: SoloOptions): GameServer[] => o.games.list().filter((g) => g.facts.modes.includes('solo') && g.steps?.length && o.visible(g.facts.id))

/**
 * A finished solo attempt's result: the outcome's view and the game's picture, once the game allows
 * it (nothing derived from the answers before). Also used by the Try page.
 */
export function soloResult(g: GameServer, task: unknown, state: unknown, sub: unknown | null, finished: boolean, player: string): SoloView['result'] {
  if (sub === null || !finished || (g.resultReady ? !g.resultReady(task, state) : false)) return null
  const subs = new Map<string, unknown>([[player, sub]])
  const outcomes = g.resolve(task, subs)
  return { entry: g.entryView(task, sub, subs), show: g.show(task, subs, outcomes, { marked: new Set(), host: null }) }
}

export function registerSolo(app: FastifyInstance, o: SoloOptions): void {
  const newIds = new TokenBucket(60, 1, o.now)
  const buckets = new Map<string, TokenBucket>()
  const visits = new Set<string>()

  const today = (): string => localDate(new Date(o.now()), o.config.timeZone)

  /** The player of a request, registered on first sight; null when the header is missing or malformed. */
  const playerOf = (req: FastifyRequest): string | null => {
    const id = req.headers[PLAYER_HEADER]
    if (!isPlayerId(id)) return null
    let b = buckets.get(id)
    if (!b) {
      if (buckets.size > 10_000) buckets.clear()
      b = new TokenBucket(120, 2, o.now)
      buckets.set(id, b)
    }
    if (!b.take()) return 'rate-limited'
    o.store.addPlayer(id)
    const date = today()
    if (!visits.has(`${id}|${date}`)) {
      visits.add(`${id}|${date}`)
      o.log({ type: 'solo_visit', player: playerKey(id), date })
    }
    return id
  }

  const refuse = (reply: FastifyReply, code: number, error: string, message: string) =>
    reply.code(code).header('Cache-Control', 'no-store').send({ ok: false, error, message })

  const stepView = (s: { label: string; practice?: boolean }, st: StepState): SoloStepView => ({
    label: s.label,
    practice: s.practice === true,
    status: st.status,
    opensOn: st.opensOn,
  })

  const statesFor = (player: string, g: GameServer): StepState[] => {
    const steps = g.steps ?? []
    const attempts = o.store.forGame(player, g.facts.id, steps.length)
    return stepStates(steps, attempts, today())
  }

  const viewOf = (g: GameServer, a: SoloAttempt): SoloView => {
    const steps = g.steps ?? []
    const step = steps[a.step] as NonNullable<GameServer['steps']>[number]
    const task = g.task(a.seed)
    const result = soloResult(g, task, a.state, a.sub, a.finishedAt !== null, a.player)
    const states = statesFor(a.player, g)
    // A hidden game offers no next step (a step already started can still be finished).
    const nextStep = o.visible(g.facts.id) ? steps[a.step + 1] : undefined
    return {
      game: g.facts.id,
      title: g.facts.title,
      step: a.step,
      label: step.label,
      practice: step.practice === true,
      task: g.publicTask(task),
      finished: a.finishedAt !== null,
      locked: a.sub !== null ? g.lockedView(task, a.sub) : null,
      mine: g.privateView ? g.privateView(task, a.state, { solo: true }) : null,
      result,
      next: nextStep ? stepView(nextStep, states[a.step + 1] as StepState) : null,
    }
  }

  /**
   * The game and step of a request, checked: a solo game on this server, a step that exists. A hidden
   * game is found too, so a step already started can be finished; opening a new one checks visibility.
   */
  const target = (req: FastifyRequest<{ Params: { game: string; step: string } }>): { g: GameServer; step: number } | null => {
    const g = o.games.list().find((x) => x.facts.id === req.params.game && x.facts.modes.includes('solo') && x.steps?.length)
    const step = Number(req.params.step)
    if (!g || !Number.isInteger(step) || step < 0 || step >= (g.steps?.length ?? 0)) return null
    return { g, step }
  }

  app.post('/api/solo/player', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (!newIds.take()) return refuse(reply, 429, 'rate-limited', 'Too many new players right now. Try again in a minute.')
    const id = newPlayerId()
    o.store.addPlayer(id)
    return { ok: true, id }
  })

  app.get('/api/solo', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    const player = playerOf(req)
    if (player === null) return refuse(reply, 400, 'no-player', 'This browser has no player id yet.')
    if (player === 'rate-limited') return refuse(reply, 429, 'rate-limited', 'Slow down a little.')
    const games: SoloGameView[] = soloGames(o).map((g) => {
      const states = statesFor(player, g)
      return {
        id: g.facts.id,
        title: g.facts.title,
        instruction: g.facts.instruction,
        steps: (g.steps ?? []).map((s, i) => stepView(s, states[i] as StepState)),
      }
    })
    return { ok: true, today: today(), games }
  })

  app.post<{ Params: { game: string; step: string } }>('/api/solo/:game/:step', { bodyLimit: 1024 }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    const player = playerOf(req)
    if (player === null) return refuse(reply, 400, 'no-player', 'This browser has no player id yet.')
    if (player === 'rate-limited') return refuse(reply, 429, 'rate-limited', 'Slow down a little.')
    const t = target(req)
    if (!t) return refuse(reply, 404, 'no-step', 'That game or step does not exist.')
    let a = o.store.get(player, t.g.facts.id, t.step)
    if (!a) {
      // A hidden game starts nothing new.
      if (!o.visible(t.g.facts.id)) return refuse(reply, 404, 'no-step', 'That game or step does not exist.')
      const st = statesFor(player, t.g)[t.step] as StepState
      if (st.status === 'locked') return refuse(reply, 409, 'locked', st.opensOn ? `This step opens on ${st.opensOn}.` : 'Finish the step before first.')
      const step = (t.g.steps ?? [])[t.step] as NonNullable<GameServer['steps']>[number]
      const now = new Date(o.now())
      a = {
        player,
        game: t.g.facts.id,
        step: t.step,
        seed: step.seed,
        startedAt: now.toISOString(),
        startedDate: today(),
        finishedAt: null,
        finishedDate: null,
        state: t.g.start ? t.g.start(t.g.task(step.seed), { solo: true }) : null,
        sub: null,
      }
      o.store.put(a)
      o.log({ type: 'solo_started', player: playerKey(player), minigame: a.game, step: a.step, date: a.startedDate })
    }
    return { ok: true, view: viewOf(t.g, a) }
  })

  app.post<{ Params: { game: string; step: string } }>('/api/solo/:game/:step/submit', { bodyLimit: 4096 }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    const player = playerOf(req)
    if (player === null) return refuse(reply, 400, 'no-player', 'This browser has no player id yet.')
    if (player === 'rate-limited') return refuse(reply, 429, 'rate-limited', 'Slow down a little.')
    const t = target(req)
    if (!t) return refuse(reply, 404, 'no-step', 'That game or step does not exist.')
    const a = o.store.get(player, t.g.facts.id, t.step)
    if (!a) return refuse(reply, 409, 'not-started', 'Open the step first.')
    // A finished step is final: the stored result comes back.
    if (a.finishedAt) return { ok: true, view: viewOf(t.g, a) }
    const task = t.g.task(a.seed)
    let sub: unknown
    try {
      sub = t.g.submission(task, (req.body as { submission?: unknown } | null)?.submission, a.state, { solo: true })
    } catch (e) {
      if (e instanceof PlayerError) return refuse(reply, 400, 'invalid-entry', e.message)
      throw e
    }
    const now = new Date(o.now())
    const state = t.g.afterLock ? t.g.afterLock(task, a.state, sub, { solo: true }) : a.state
    const done: SoloAttempt = { ...a, sub, state, finishedAt: now.toISOString(), finishedDate: today() }
    o.store.put(done)
    o.log({
      type: 'solo_finished',
      player: playerKey(player),
      minigame: done.game,
      step: done.step,
      date: done.finishedDate,
      ms: now.getTime() - new Date(a.startedAt).getTime(),
      ...(t.g.logEntry?.(task, sub) ?? {}),
    })
    return { ok: true, view: viewOf(t.g, done) }
  })

  // One action (games with actions): before the submission, and after it when the game allows it
  // (a game may ask a question after the locked answers, or offer more feedback).
  app.post<{ Params: { game: string; step: string } }>('/api/solo/:game/:step/act', { bodyLimit: 4096 }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    const player = playerOf(req)
    if (player === null) return refuse(reply, 400, 'no-player', 'This browser has no player id yet.')
    if (player === 'rate-limited') return refuse(reply, 429, 'rate-limited', 'Slow down a little.')
    const t = target(req)
    if (!t) return refuse(reply, 404, 'no-step', 'That game or step does not exist.')
    const a = o.store.get(player, t.g.facts.id, t.step)
    if (!a) return refuse(reply, 409, 'not-started', 'Open the step first.')
    if (!t.g.act) return refuse(reply, 400, 'no-action', 'This game takes no actions.')
    const task = t.g.task(a.seed)
    let out: { state: unknown; reply?: unknown; log?: Record<string, unknown> }
    try {
      out = t.g.act(task, a.state, (req.body as { action?: unknown } | null)?.action, { solo: true })
    } catch (e) {
      if (e instanceof PlayerError) return refuse(reply, 400, 'invalid-entry', e.message)
      throw e
    }
    const next: SoloAttempt = { ...a, state: out.state }
    o.store.put(next)
    if (out.log) o.log({ type: 'solo_action', player: playerKey(player), minigame: next.game, step: next.step, date: today(), ...out.log })
    return { ok: true, view: viewOf(t.g, next), reply: out.reply ?? null }
  })
}
