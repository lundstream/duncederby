/**
 * One room: the Host, the viewers, the phases and the clock. The server is authoritative: it owns
 * the seed, the tasks, the deadlines and every outcome. Clients send their game's submission; the
 * round's game (games/<id>/server.ts, through the registry) checks it, keeps it and resolves the
 * round. This file never names a game.
 *
 * Phases: lobby -> round-open -> round-closed -> revealed -> (next round ...) -> final-open ->
 * final-closed -> finished -> (play again) -> round-open ...
 *
 * Hidden information. When a round closes the rules engine moves the game on at once, but every
 * snapshot is built from the state as of the last reveal (`shown`), so nobody (the Host included)
 * learns an outcome, the game's picture of the round, the privilege outcome or who is out before
 * the Host reveals it. A participant's locked submission goes to that participant only (the Host's
 * to the Host's control); the stage and the viewers learn whether the Host has locked, never what.
 *
 * The room has no sockets and no real timers: time, scheduling, randomness and the event log are
 * injected, and it tells its listener whose snapshots must be sent. The socket layer (io.ts) does
 * the sending.
 */
import { type GameServer, type Outcome, PlayerError } from '@duncederby/shared/game/contract.ts'
import {
  ABSENT_DROP_MS,
  ADVANCE_COOLDOWN_MS,
  type ControlSnapshot,
  type ErrorCode,
  type FinalView,
  type GameView,
  type LastResult,
  type Phase,
  type PlayerStatus,
  type Progress,
  type PublicGame,
  type PublicReveal,
  type PublicRound,
  type RevealView,
  type RoomMode,
  type RoundProgress,
  type RoundView,
  type Snapshot,
  type StageSnapshot,
} from '@duncederby/shared/protocol.ts'
import type { Entry } from '@duncederby/shared/rules/entry.ts'
import {
  advanceGame,
  currentRound,
  newGame,
  type FinalResult,
  type GameState,
  type QualifyingResult,
  type RoundResult,
  type RoundSpec,
} from '@duncederby/shared/rules/game.ts'
import { ControlAuth } from './control-auth.ts'
import type { LogEvent } from './event-log.ts'
import type { GameRegistry } from './games.ts'

export interface RoomDeps {
  now(): number
  /** Runs `fn` after `ms`; returns a function that cancels it. */
  schedule(fn: () => void, ms: number): () => void
  /** An unsigned 32-bit random number (seeds and ids). */
  random32(): number
  log(event: LogEvent): void
  /** Overrides the length of every round (ROUND_MS, the simulation, tests); null keeps each game's own. */
  roundMs: number | null
  graceMs: number
  games: GameRegistry
}

export interface RoomListener {
  /** Every snapshot may have changed. */
  all(): void
  /** These viewers' snapshots changed. */
  players(ids: readonly string[]): void
  /** The stage's and the control's snapshots changed (counts, connections). */
  public(): void
  /** A submission arrived: the live counter on the stage and the control. */
  progress(): void
}

export interface Player {
  readonly id: string
  /** The device token (viewers); empty for the Host, who is identified by controller sessions. */
  readonly token: string
  readonly role: 'host' | 'viewer'
  /** A test bot (npm run rehearse). */
  readonly bot: boolean
  connected: boolean
  /** When the player was last connected (now, if connected). */
  lastSeen: number
  lastResult: LastResult | null
  /** What the stage and the others see: "Host", or a generated label ("Lurker #4"); never logged. */
  readonly label: string
}

export interface RoomOptions {
  mode: RoomMode
  /** The control link's secret (see control-auth.ts). */
  controlSecret: string
  /** The mini-game the room plays (a game id from the registry). */
  game: string
  maxControlSessions?: number
}

interface StoredEntry {
  sub: unknown
  /** What the owner sees while the round is open (never the outcome). */
  locked: unknown
  /** The game's view of it at the reveal, outcome included. */
  view: unknown
  timeMs: number
}

interface OpenRound {
  played: number
  spec: RoundSpec
  gameId: string
  def: GameServer
  task: unknown
  publicTask: unknown
  openedAt: number
  deadline: number
  durationMs: number
  /** Viewer ids in the round (the Host always plays as well). */
  viewers: Set<string>
  entries: Map<string, StoredEntry>
  connectedAtOpen: Set<string>
  cancel: (() => void) | null
  closed: boolean
  /** Each participant's private state in the game (games with actions), by id. */
  states: Map<string, unknown>
  /** Cancels the checkpoint timers. */
  cancelCheckpoints: Array<() => void>
  /** Outcomes and the game's picture, from the close. */
  outcomes: Map<string, Outcome> | null
}

interface GameRecord {
  id: string
  /** The rules engine's state: moves on when a round closes. */
  state: GameState
  /** The state as of the last reveal: what snapshots are built from. */
  shown: GameState
  rematchOf: string | null
  viewers: Set<string>
  bots: number
  /** Result of the last closed round, waiting for or shown in the reveal. */
  result: RoundResult | null
  revealCache: PublicReveal | null
  finalCache: FinalView | null
  you: Map<string, RevealView['you']>
  /** When the current reveal was shown (null before it). */
  revealedAt: number | null
  /** Enrolled viewers who were connected at some moment during the game. */
  everConnected: Set<string>
  /** When each eliminated viewer was told: the reveal of the round that put them out. */
  eliminatedAt: Map<string, number>
}

export type ActionResult<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; error: ErrorCode; message?: string }

const hex = (n: number, digits: number): string => (n >>> 0).toString(16).padStart(8, '0').slice(-digits)

/** The stage lists this many participants by label with their progress; the rest are counted. */
const PROGRESS_LIST = 24

const RUNNING: ReadonlySet<Phase> = new Set(['round-open', 'round-closed', 'revealed', 'final-open', 'final-closed'])

interface Context {
  viewersJoined: number
  botsJoined: number
  lateViewers: number
  remaining: Set<string>
}

export class Room {
  readonly code: string
  readonly mode: RoomMode
  readonly host: Player
  readonly createdAt: number
  readonly control: ControlAuth
  /** The mini-game every round of this room plays. */
  readonly gameIdToPlay: string
  phase: Phase = 'lobby'
  /** Last time anything happened in the room (a message, a connection); rooms expire on it. */
  lastActivity: number
  private readonly players = new Map<string, Player>()
  private readonly byToken = new Map<string, Player>()
  /** Viewers who ever joined: numbers the generated labels. */
  private viewerCount = 0
  /** Device tokens that opened the controls: they cannot also join as viewers. */
  private readonly hostDevices = new Set<string>()
  private game: GameRecord | null = null
  private round: OpenRound | null = null
  private lastPhaseChange: number
  private readonly deps: RoomDeps
  listener: RoomListener | null = null

  constructor(code: string, deps: RoomDeps, options: RoomOptions) {
    if (!deps.games.get(options.game)) throw new Error(`No game ${options.game}`)
    this.code = code
    this.deps = deps
    this.mode = options.mode
    this.gameIdToPlay = options.game
    this.createdAt = deps.now()
    this.lastActivity = this.createdAt
    this.lastPhaseChange = this.createdAt
    this.control = new ControlAuth(options.controlSecret, deps.now, options.maxControlSessions)
    this.host = this.addPlayer('', 'host', false)
    deps.log({ type: 'room_created', room: code, mode: this.mode, minigame: options.game })
  }

  touch(): void {
    this.lastActivity = this.deps.now()
  }

  /* ---------- Players ---------- */

  get size(): number {
    return this.players.size
  }

  get gameId(): string | null {
    return this.game?.id ?? null
  }

  playerByToken(token: string): Player | undefined {
    return this.byToken.get(token)
  }

  player(id: string): Player | undefined {
    return this.players.get(id)
  }

  allPlayers(): IterableIterator<Player> {
    return this.players.values()
  }

  connectedCount(): number {
    let n = 0
    for (const p of this.players.values()) if (p.connected) n++
    return n
  }

  private addPlayer(token: string, role: 'host' | 'viewer', bot: boolean): Player {
    let id = ''
    do id = `${role === 'host' ? 'h' : 'p'}${hex(this.deps.random32(), 8)}`
    while (this.players.has(id))
    // Labels are generated (Stream rooms show no free-text names): "Lurker #N" in join order.
    if (role === 'viewer') this.viewerCount++
    const label = role === 'host' ? 'Host' : `Lurker #${this.viewerCount}`
    const p: Player = { id, token, role, bot, label, connected: false, lastSeen: this.deps.now(), lastResult: null }
    this.players.set(id, p)
    if (token) this.byToken.set(token, p)
    return p
  }

  /** A device that opened the Host's controls. */
  registerHostDevice(token: string): void {
    this.hostDevices.add(token)
  }

  /** A viewer opens the join link. Returns the player (existing for a known device). */
  join(token: string, maxPlayers: number, options: { bot?: boolean } = {}): ActionResult<{ player: Player }> {
    if (this.hostDevices.has(token)) return { ok: false, error: 'host-device' }
    const bot = options.bot === true
    if (bot && this.mode !== 'rehearsal') return { ok: false, error: 'measured-room' }
    const known = this.byToken.get(token)
    if (known) return { ok: true, player: known }
    if (this.players.size >= maxPlayers) return { ok: false, error: 'room-full' }
    const p = this.addPlayer(token, 'viewer', bot)
    const late = this.game !== null && this.phase !== 'lobby'
    this.touch()
    this.deps.log({ type: 'viewer_joined', room: this.code, player: p.id, late, bot, game: late ? (this.game?.id ?? null) : null })
    return { ok: true, player: p }
  }

  setConnected(player: Player, connected: boolean): void {
    if (player.connected === connected) return
    player.connected = connected
    player.lastSeen = this.deps.now()
    this.touch()
    const g = this.game
    const running = RUNNING.has(this.phase)
    this.deps.log({
      type: 'connection',
      room: this.code,
      player: player.id,
      role: player.role,
      connected,
      phase: this.phase,
      game: g?.id ?? null,
    })
    if (connected && running && g?.viewers.has(player.id)) g.everConnected.add(player.id)
    this.listener?.public()
    // A disconnected player never keeps a round open.
    if (!connected && player.role === 'viewer') this.closeIfEveryoneLocked()
  }

  /** Viewers who would play if a game started now: connected, or gone for less than ABSENT_DROP_MS. */
  eligibleViewers(): Player[] {
    const now = this.deps.now()
    return [...this.players.values()].filter((p) => p.role === 'viewer' && (p.connected || now - p.lastSeen < ABSENT_DROP_MS))
  }

  statusOf(p: Player, remaining?: ReadonlySet<string>): PlayerStatus {
    const g = this.game
    if (!g || this.phase === 'lobby') return 'waiting'
    if (!g.viewers.has(p.id)) return 'late'
    const shown = g.shown
    if (shown.challenger === p.id && (shown.phase === 'final' || shown.phase === 'finished')) return 'challenger'
    const stillIn = remaining ? remaining.has(p.id) : shown.remaining.includes(p.id)
    return stillIn ? 'playing' : 'out'
  }

  /* ---------- Host actions ---------- */

  start(): ActionResult {
    if (this.phase !== 'lobby') return { ok: false, error: 'wrong-phase' }
    return this.beginGame(null)
  }

  /** Play again after `gameId`. A repeated press (the rematch already started) does nothing. */
  playAgain(gameId?: string): ActionResult<{ already?: boolean }> {
    const g = this.game
    if (!g) return { ok: false, error: 'wrong-phase' }
    if (gameId !== undefined && g.rematchOf === gameId) return { ok: true, already: true }
    if (this.phase !== 'finished' || (gameId !== undefined && g.id !== gameId)) return { ok: false, error: 'wrong-phase' }
    return this.beginGame(g.id)
  }

  private beginGame(rematchOf: string | null): ActionResult {
    if (!this.deps.games.get(this.gameIdToPlay)) return { ok: false, error: 'no-game' }
    const viewers = this.eligibleViewers()
    if (viewers.length === 0) return { ok: false, error: 'no-viewers' }
    const id = `g${hex(this.deps.random32(), 8)}`
    const seed = this.deps.random32()
    const state = newGame(
      seed,
      viewers.map((v) => v.id),
    )
    for (const p of this.players.values()) p.lastResult = null
    if (rematchOf) this.deps.log({ type: 'play_again', room: this.code, previousGame: rematchOf, game: id })
    const connected = viewers.filter((v) => v.connected).map((v) => v.id)
    const bots = viewers.filter((v) => v.bot).map((v) => v.id)
    this.game = {
      id,
      state,
      shown: state,
      rematchOf,
      viewers: new Set(state.viewers),
      bots: bots.length,
      result: null,
      revealCache: null,
      finalCache: null,
      you: new Map(),
      revealedAt: null,
      everConnected: new Set(connected),
      eliminatedAt: new Map(),
    }
    this.touch()
    this.deps.log({
      type: 'game_started',
      room: this.code,
      mode: this.mode,
      game: id,
      format: 'elimination',
      playlist: [this.gameIdToPlay],
      n: state.viewers.length,
      plan: [...state.plan],
      rematchOf,
      players: [...state.viewers],
      connected,
      bots,
      seed,
    })
    this.openRound()
    return { ok: true }
  }

  /** Reveals the closed round `played` of game `gameId`. Revealing it again does nothing. */
  reveal(gameId: string, played: number): ActionResult<{ already?: boolean }> {
    const g = this.game
    const round = this.round
    if (!g || !round || g.id !== gameId) return { ok: false, error: 'wrong-phase' }
    if (played < round.played) return { ok: true, already: true }
    if (played > round.played) return { ok: false, error: 'wrong-round' }
    if (this.phase === 'revealed' || this.phase === 'finished') return { ok: true, already: true }
    if (this.phase !== 'round-closed' && this.phase !== 'final-closed') return { ok: false, error: 'wrong-phase' }
    if (this.deps.now() - this.lastPhaseChange < ADVANCE_COOLDOWN_MS) return { ok: false, error: 'too-soon' }
    this.showResult()
    return { ok: true }
  }

  /** Opens the round after the revealed round `played`. Opening it again does nothing. */
  next(gameId: string, played: number): ActionResult<{ already?: boolean }> {
    const g = this.game
    const round = this.round
    if (!g || !round || g.id !== gameId) return { ok: false, error: 'wrong-phase' }
    if (round.played > played) return { ok: true, already: true }
    if (round.played < played || this.phase !== 'revealed') return { ok: false, error: 'wrong-phase' }
    if (this.deps.now() - this.lastPhaseChange < ADVANCE_COOLDOWN_MS) return { ok: false, error: 'too-soon' }
    this.openRound()
    return { ok: true }
  }

  /** The one action of the moment (tests and the simulation): reveal, or open the next round. */
  advance(): ActionResult<{ already?: boolean }> {
    const g = this.game
    const round = this.round
    if (!g || !round) return { ok: false, error: 'wrong-phase' }
    if (this.phase === 'revealed') return this.next(g.id, round.played)
    if (this.phase === 'round-closed' || this.phase === 'final-closed') return this.reveal(g.id, round.played)
    return { ok: false, error: 'wrong-phase' }
  }

  /* ---------- Rounds ---------- */

  private setPhase(phase: Phase): void {
    this.phase = phase
    this.lastPhaseChange = this.deps.now()
    this.touch()
  }

  /** The game of the round about to open. */
  private gameFor(_spec: RoundSpec): { id: string; def: GameServer } {
    const id = this.gameIdToPlay
    return { id, def: this.deps.games.get(id) as GameServer }
  }

  private openRound(): void {
    const g = this.game as GameRecord
    const spec = currentRound(g.state)
    const now = this.deps.now()
    const viewers = new Set(spec.viewers)
    const connectedAtOpen = new Set<string>()
    for (const id of viewers) if (this.players.get(id)?.connected) connectedAtOpen.add(id)
    const { id: gameId, def } = this.gameFor(spec)
    const task = def.task(spec.seed)
    const durationMs = this.deps.roundMs ?? def.facts.roundMs
    const round: OpenRound = {
      played: g.state.played,
      spec,
      gameId,
      def,
      task,
      publicTask: def.publicTask(task),
      openedAt: now,
      deadline: now + durationMs,
      durationMs,
      viewers,
      entries: new Map(),
      connectedAtOpen,
      cancel: null,
      closed: false,
      states: new Map(),
      cancelCheckpoints: [],
      outcomes: null,
    }
    this.round = round
    g.result = null
    g.revealCache = null
    g.finalCache = null
    g.revealedAt = null
    g.you = new Map()
    this.setPhase(spec.kind === 'final' ? 'final-open' : 'round-open')
    if (round.played > 0 || spec.kind === 'final') this.logConnections(spec.kind === 'final' ? 'final' : 'round')
    if (spec.kind === 'final') this.logWaits(now)
    this.deps.log({
      type: 'round_opened',
      room: this.code,
      game: g.id,
      minigame: gameId,
      played: round.played,
      kind: spec.kind,
      number: spec.number,
      replay: spec.replay,
      seed: spec.seed,
      players: viewers.size,
      places: spec.places,
      connected: connectedAtOpen.size,
    })
    // A confirmation counts if it arrives within graceMs after the clock's zero; the round closes
    // one millisecond after that.
    round.cancel = this.deps.schedule(() => this.closeRound(), durationMs + this.deps.graceMs + 1)
    // The game's checkpoints (scaled with the round when ROUND_MS overrides its length).
    for (const cp of def.checkpoints ?? []) {
      const at = Math.round((cp.atMs * durationMs) / def.facts.roundMs)
      round.cancelCheckpoints.push(this.deps.schedule(() => this.checkpoint(round, cp), at))
    }
    this.listener?.all()
  }

  /** A participant's own private view of their state (sent to them only), or null. */
  private mineOf(round: OpenRound, id: string): unknown | null {
    if (!round.def.privateView) return null
    return round.def.privateView(round.task, this.stateOf(round, id), { solo: false })
  }

  /** Public progress words for the stage: the game's word, or "locked" once a participant has locked. */
  private progressOf(round: OpenRound): RoundProgress | null {
    const def = round.def
    if (!def.progress) return null
    const counts: Record<string, number> = {}
    const players: RoundProgress['players'] = []
    let more = 0
    for (const id of this.participants(round)) {
      const word = round.entries.has(id) ? 'locked' : def.progress(round.task, this.stateOf(round, id))
      counts[word] = (counts[word] ?? 0) + 1
      if (players.length < PROGRESS_LIST) players.push({ label: this.players.get(id)?.label ?? '', word })
      else more++
    }
    return { counts, players, more }
  }

  /** The round's moments in ms after the opening, as every clock shows them. */
  private checkpointsOf(round: OpenRound): number[] {
    return (round.def.checkpoints ?? []).map((cp) => Math.round((cp.atMs * round.durationMs) / round.def.facts.roundMs))
  }

  /** Everyone in the round, the Host first: the ids that may have a state. */
  private participants(round: OpenRound): string[] {
    return [this.host.id, ...round.viewers]
  }

  /** A participant's state, started on first use. */
  private stateOf(round: OpenRound, id: string): unknown {
    if (!round.states.has(id)) round.states.set(id, round.def.start ? round.def.start(round.task, { solo: false }) : null)
    return round.states.get(id)
  }

  /** A checkpoint: the game changes every participant's state who has not locked (the call at 60 s). */
  private checkpoint(round: OpenRound, cp: { apply(task: unknown, state: unknown): unknown }): void {
    if (round.closed || this.round !== round) return
    for (const id of this.participants(round)) {
      if (round.entries.has(id)) continue
      round.states.set(id, cp.apply(round.task, this.stateOf(round, id)))
    }
    this.listener?.all()
  }

  /** A participant's action before the final submission; the reply goes to the sender only. */
  act(playerId: string, played: number, action: unknown): ActionResult<{ played: number; reply: unknown }> {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed || (this.phase !== 'round-open' && this.phase !== 'final-open')) return { ok: false, error: 'wrong-phase' }
    if (played !== round.played) return { ok: false, error: 'wrong-round' }
    const isHost = playerId === this.host.id
    if (!isHost && !round.viewers.has(playerId)) return { ok: false, error: 'not-playing' }
    if (!round.def.act) return { ok: false, error: 'no-action' }
    if (round.entries.has(playerId)) return { ok: false, error: 'already-locked' }
    if (this.deps.now() > round.deadline + this.deps.graceMs) return { ok: false, error: 'too-late' }
    let out: { state: unknown; reply?: unknown; log?: Record<string, unknown> }
    try {
      out = round.def.act(round.task, this.stateOf(round, playerId), action, { solo: false })
    } catch (e) {
      if (e instanceof PlayerError) return { ok: false, error: 'invalid-entry', message: e.message }
      throw e
    }
    round.states.set(playerId, out.state)
    this.touch()
    if (out.log) {
      this.deps.log({
        type: 'action',
        room: this.code,
        game: g.id,
        minigame: round.gameId,
        played,
        player: playerId,
        role: isHost ? 'host' : 'viewer',
        ...out.log,
        timeMs: this.deps.now() - round.openedAt,
      })
    }
    if (isHost) this.listener?.public()
    else this.listener?.players([playerId])
    // The stage's progress words may have changed.
    if (round.def.progress) this.listener?.public()
    return { ok: true, played, reply: out.reply ?? null }
  }

  private logConnections(at: 'round' | 'final'): void {
    const g = this.game as GameRecord
    const count = (ids: Iterable<string>): { connected: number; total: number } => {
      let connected = 0
      let total = 0
      for (const id of ids) {
        total++
        if (this.players.get(id)?.connected) connected++
      }
      return { connected, total }
    }
    const remaining = new Set(g.state.remaining)
    const eliminated = [...g.viewers].filter((id) => !remaining.has(id))
    const late = [...this.players.values()].filter((p) => p.role === 'viewer' && !g.viewers.has(p.id)).map((p) => p.id)
    this.deps.log({
      type: 'connections',
      room: this.code,
      game: g.id,
      played: g.state.played,
      at,
      remaining: count(remaining),
      eliminated: count(eliminated),
      late: count(late),
      host: this.host.connected,
      // At the final, who exactly: the statistics leave out absent viewers.
      ...(at === 'final' ? { eliminatedIds: eliminated, eliminatedConnected: eliminated.filter((id) => this.players.get(id)?.connected) } : {}),
    })
  }

  /** At the final's opening: for each eliminated viewer, the time since they were told they were out. */
  private logWaits(now: number): void {
    const g = this.game as GameRecord
    const waits: Record<string, number> = {}
    for (const [id, at] of g.eliminatedAt) waits[id] = now - at
    this.deps.log({ type: 'elimination_to_final', room: this.code, game: g.id, waits })
  }

  /** A player's final submission. Submissions are final: a second one for the same round returns the first. */
  submit(playerId: string, played: number, input: unknown): ActionResult<{ played: number; locked: unknown }> {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed || (this.phase !== 'round-open' && this.phase !== 'final-open')) return { ok: false, error: 'wrong-phase' }
    if (played !== round.played) return { ok: false, error: 'wrong-round' }
    const isHost = playerId === this.host.id
    if (!isHost && !round.viewers.has(playerId)) return { ok: false, error: 'not-playing' }
    const existing = round.entries.get(playerId)
    if (existing) return { ok: true, played, locked: existing.locked }
    const now = this.deps.now()
    if (now > round.deadline + this.deps.graceMs) return { ok: false, error: 'too-late' }
    let sub: unknown
    try {
      sub = round.def.submission(round.task, input, this.stateOf(round, playerId), { solo: false })
    } catch (e) {
      if (e instanceof PlayerError) return { ok: false, error: 'invalid-entry', message: e.message }
      throw e
    }
    const stored: StoredEntry = { sub, locked: round.def.lockedView(round.task, sub), view: round.def.entryView(round.task, sub), timeMs: now - round.openedAt }
    round.entries.set(playerId, stored)
    if (round.def.afterLock) round.states.set(playerId, round.def.afterLock(round.task, this.stateOf(round, playerId), sub, { solo: false }))
    this.touch()
    this.deps.log({
      type: 'entry',
      room: this.code,
      game: g.id,
      minigame: round.gameId,
      played,
      kind: round.spec.kind,
      player: playerId,
      role: isHost ? 'host' : 'viewer',
      ...(round.def.logEntry?.(round.task, sub) ?? {}),
      timeMs: stored.timeMs,
    })
    if (!this.closeIfEveryoneLocked()) {
      this.listener?.progress()
      if (isHost) this.listener?.public()
    }
    return { ok: true, played, locked: stored.locked }
  }

  /**
   * A round ends early only when the Host and every enrolled player in it who is connected right
   * now have locked a submission. Returns whether it closed.
   */
  private closeIfEveryoneLocked(): boolean {
    const round = this.round
    if (!round || round.closed || !round.entries.has(this.host.id)) return false
    for (const id of round.viewers) if (!round.entries.has(id) && this.players.get(id)?.connected) return false
    this.closeRound()
    return true
  }

  /** The deadline passed, or everybody connected locked. Resolves the round; nothing is shown until the Host reveals it. */
  closeRound(): void {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed) return
    round.closed = true
    round.cancel?.()
    round.cancel = null
    for (const c of round.cancelCheckpoints) c()
    round.cancelCheckpoints = []
    const now = this.deps.now()
    // Participants who did not lock: the game says whether their state is an entry (The Judge's
    // Rule: at least one answered prediction) or "No entry".
    if (round.def.closeEntry) {
      for (const id of this.participants(round)) {
        if (round.entries.has(id) || !round.states.has(id)) continue
        const sub = round.def.closeEntry(round.task, round.states.get(id))
        if (sub === null || sub === undefined) continue
        const stored: StoredEntry = {
          sub,
          locked: round.def.lockedView(round.task, sub),
          view: round.def.entryView(round.task, sub),
          timeMs: now - round.openedAt,
        }
        round.entries.set(id, stored)
        this.deps.log({
          type: 'entry',
          room: this.code,
          game: g.id,
          minigame: round.gameId,
          played: round.played,
          kind: round.spec.kind,
          player: id,
          role: id === this.host.id ? 'host' : 'viewer',
          atClose: true,
          ...(round.def.logEntry?.(round.task, sub) ?? {}),
          timeMs: stored.timeMs,
        })
      }
    }
    const subs = new Map<string, unknown>()
    subs.set(this.host.id, round.entries.get(this.host.id)?.sub ?? null)
    for (const id of round.viewers) subs.set(id, round.entries.get(id)?.sub ?? null)
    const outcomes = round.def.resolve(round.task, subs)
    round.outcomes = outcomes
    const entryOf = (id: string): Entry | null => (subs.get(id) === null ? null : (outcomes.get(id) ?? null))
    const viewers: Record<string, Entry | null> = {}
    for (const id of round.viewers) viewers[id] = entryOf(id)
    const { state, result } = advanceGame(g.state, { host: entryOf(this.host.id), viewers }, { minEntries: round.def.facts.minEntries })
    g.state = state
    g.result = result
    let viewerEntries = 0
    let connectedOrEntered = 0
    for (const id of round.viewers) {
      const entered = viewers[id] !== null
      if (entered) viewerEntries++
      if (entered || round.connectedAtOpen.has(id)) connectedOrEntered++
    }
    this.deps.log({
      type: 'round_closed',
      room: this.code,
      game: g.id,
      minigame: round.gameId,
      played: round.played,
      kind: round.spec.kind,
      number: round.spec.number,
      players: round.viewers.size,
      connectedAtOpen: round.connectedAtOpen.size,
      connectedOrCut: connectedOrEntered,
      // Who could have entered: the statistics leave out absent viewers.
      connectedIds: [...round.viewers].filter((id) => viewers[id] !== null || round.connectedAtOpen.has(id)),
      cuts: viewerEntries,
      missed: round.viewers.size - viewerEntries,
      hostCut: entryOf(this.host.id) !== null,
      early: now < round.deadline + this.deps.graceMs,
      durationMs: now - round.openedAt,
    })
    if (result.kind === 'qualifying') this.logQualifying(result, round)
    else this.logFinal(result, round)
    this.setPhase(result.kind === 'final' ? 'final-closed' : 'round-closed')
    this.listener?.all()
  }

  private logged(round: OpenRound, id: string): Record<string, unknown> | null {
    const e = round.entries.get(id)
    if (!e) return null
    return round.def.logEntry?.(round.task, e.sub) ?? {}
  }

  private logQualifying(r: QualifyingResult, round: OpenRound): void {
    const g = this.game as GameRecord
    const base = { room: this.code, game: g.id, played: round.played }
    if (r.replay) {
      this.deps.log({ type: 'nobody_cut', ...base, number: r.number, entries: r.results.length - r.missed.length })
      return
    }
    if (r.tie?.draw) {
      this.deps.log({
        type: 'draw',
        ...base,
        tied: r.tie.tied,
        spots: r.tie.spots,
        candidates: r.tie.draw.candidates,
        drawSpots: r.tie.draw.spots,
        winners: r.tie.draw.winners,
      })
    } else if (r.tie) {
      this.deps.log({ type: 'tie', ...base, tied: r.tie.tied, spots: r.tie.spots, resolvedBy: r.tie.resolvedBy })
    }
    if (r.hostSaved) {
      const last = r.advancing[r.advancing.length - 1]
      this.deps.log({
        type: 'privilege_save',
        ...base,
        hostMissed: r.hostEntry === null,
        hostRank: r.hostEntry ? r.hostEntry.rank : null,
        lastAdvancingRank: r.lastAdvancing ? r.lastAdvancing.rank : null,
        host: this.logged(round, this.host.id),
        lastAdvancing: last ? this.logged(round, last) : null,
        saves: r.hostSaves,
      })
    }
    this.deps.log({ type: 'eliminated', ...base, players: r.eliminated, missed: r.missed, advancing: r.advancing.length, challenger: r.challenger })
  }

  private logFinal(r: FinalResult, round: OpenRound): void {
    const g = this.game as GameRecord
    this.deps.log({
      type: 'final_result',
      room: this.code,
      game: g.id,
      minigame: round.gameId,
      challenger: r.challenger,
      winner: r.winner,
      reason: r.reason,
      capOn: r.capOn,
      hostRank: r.hostEntry ? r.hostEntry.rank : null,
      challengerRank: r.challengerEntry ? r.challengerEntry.rank : null,
      host: this.logged(round, this.host.id),
      challengerEntry: this.logged(round, r.challenger),
      hostSaves: r.hostSaves,
    })
  }

  /** The reveal: the shown state catches up with the rules engine. */
  private showResult(): void {
    const g = this.game as GameRecord
    const round = this.round as OpenRound
    const result = g.result as RoundResult
    const now = this.deps.now()
    const viewOf = (id: string): unknown | null => round.entries.get(id)?.view ?? null
    if (result.kind === 'qualifying') {
      const advancing = new Set(result.advancing)
      for (const r of result.results) {
        const p = this.players.get(r.id)
        if (p) p.lastResult = { kind: 'qualifying', number: result.number, game: round.gameId, entry: viewOf(r.id), advanced: r.advanced }
      }
      this.host.lastResult = { kind: 'qualifying', number: result.number, game: round.gameId, entry: viewOf(this.host.id), advanced: true }
      const drawCandidates = new Set(result.tie?.draw?.candidates ?? [])
      const drawWinners = new Set(result.tie?.draw?.winners ?? [])
      for (const r of result.results) {
        g.you.set(r.id, {
          entry: viewOf(r.id),
          rank: r.rank,
          advanced: advancing.has(r.id),
          drawn: drawCandidates.has(r.id) ? (drawWinners.has(r.id) ? 'won' : 'lost') : null,
        })
      }
      for (const id of result.eliminated) g.eliminatedAt.set(id, now)
    } else {
      const number = g.state.plan.length
      this.host.lastResult = { kind: 'final', number, game: round.gameId, entry: viewOf(this.host.id), advanced: result.winner !== 'challenger' }
      const ch = this.players.get(result.challenger)
      if (ch) ch.lastResult = { kind: 'final', number, game: round.gameId, entry: viewOf(result.challenger), advanced: result.winner !== 'host' }
    }
    g.shown = g.state
    g.revealedAt = now
    this.setPhase(result.kind === 'final' ? 'finished' : 'revealed')
    this.deps.log({ type: 'revealed', room: this.code, game: g.id, played: round.played, kind: result.kind })
    if (result.kind === 'final') {
      const absent = [...g.viewers].filter((id) => !g.everConnected.has(id))
      this.deps.log({ type: 'game_ended', room: this.code, game: g.id, absent })
    }
    this.listener?.all()
  }

  /** The game's picture of the round, for the reveal: every participant's submission, the marked ones. */
  private showOf(round: OpenRound, marked: ReadonlySet<string>): unknown {
    const subs = new Map<string, unknown>()
    subs.set(this.host.id, round.entries.get(this.host.id)?.sub ?? null)
    for (const id of round.viewers) subs.set(id, round.entries.get(id)?.sub ?? null)
    return round.def.show(round.task, subs, round.outcomes ?? new Map(), { marked, host: this.host.id })
  }

  /* ---------- Snapshots ---------- */

  snapshotFor(playerId: string): Snapshot {
    return this.buildSnapshot(this.players.get(playerId) as Player, this.context())
  }

  /** Viewer snapshots for many players at once; the counts every snapshot shares are computed once. */
  snapshotsFor(ids: Iterable<string>): Map<string, Snapshot> {
    const ctx = this.context()
    const out = new Map<string, Snapshot>()
    for (const id of ids) {
      const p = this.players.get(id)
      if (p && p.role === 'viewer') out.set(id, this.buildSnapshot(p, ctx))
    }
    return out
  }

  private context(): Context {
    const g = this.game
    let viewersJoined = 0
    let botsJoined = 0
    let lateViewers = 0
    if (this.phase === 'lobby') {
      for (const v of this.eligibleViewers()) {
        viewersJoined++
        if (v.bot) botsJoined++
      }
    } else {
      for (const v of this.players.values()) {
        if (v.role !== 'viewer' || !v.connected) continue
        viewersJoined++
        if (v.bot) botsJoined++
        if (g && !g.viewers.has(v.id)) lateViewers++
      }
    }
    return { viewersJoined, botsJoined, lateViewers, remaining: new Set(g?.shown.remaining ?? []) }
  }

  /** The game the room plays now (a round exists) or next. */
  private nextGame(): string {
    return this.round?.gameId ?? this.gameIdToPlay
  }

  private buildSnapshot(p: Player, ctx: Context): Snapshot {
    const g = this.game
    return {
      room: this.code,
      phase: this.phase,
      you: { id: p.id, label: p.label, status: this.statusOf(p, ctx.remaining), lastResult: p.lastResult },
      viewersJoined: ctx.viewersJoined,
      botsJoined: ctx.botsJoined,
      lateViewers: ctx.lateViewers,
      next: this.nextGame(),
      game: g && this.phase !== 'lobby' ? this.gameView(g, p) : null,
    }
  }

  private gameView(g: GameRecord, p: Player): GameView {
    const round = this.publicRound()
    return {
      id: g.id,
      n: g.state.viewers.length,
      bots: g.bots,
      plan: [...g.state.plan],
      remaining: g.shown.remaining.length,
      hostSaves: g.shown.hostSaves,
      round: round ? this.roundView(round, p) : null,
      reveal: this.phase === 'revealed' ? this.revealView(g, p) : null,
      final: this.phase === 'finished' ? this.finalView(g) : null,
      rematch: g.rematchOf !== null,
    }
  }

  private publicRound(): PublicRound | null {
    const round = this.round
    if (!round) return null
    const open = !round.closed
    return {
      played: round.played,
      kind: round.spec.kind,
      number: round.spec.number,
      replay: round.spec.replay,
      lastPlanned: round.spec.lastPlanned,
      places: round.spec.places,
      game: round.gameId,
      seed: round.spec.seed,
      task: round.publicTask,
      durationMs: round.durationMs,
      endsInMs: open ? Math.max(0, round.deadline - this.deps.now()) : 0,
      open,
      lockedCount: round.entries.size,
      playerCount: round.viewers.size + 1,
      hostLocked: round.entries.has(this.host.id),
      checkpointsMs: this.checkpointsOf(round),
      progress: this.progressOf(round),
    }
  }

  private roundView(base: PublicRound, p: Player): RoundView {
    const round = this.round as OpenRound
    const yours = round.entries.get(p.id)
    const plays = round.viewers.has(p.id)
    return { ...base, youPlay: plays, yours: yours ? yours.locked : null, mine: plays ? this.mineOf(round, p.id) : null }
  }

  private revealView(g: GameRecord, p: Player): RevealView | null {
    const pub = this.publicReveal(g)
    return pub ? { ...pub, you: g.you.get(p.id) ?? null } : null
  }

  private publicReveal(g: GameRecord): PublicReveal | null {
    const result = g.result
    const round = this.round
    if (this.phase !== 'revealed' || !result || result.kind !== 'qualifying' || !round) return null
    if (!g.revealCache) {
      const viewOf = (id: string): unknown | null => round.entries.get(id)?.view ?? null
      const advancing = new Set(result.advancing)
      const viewerEntries: Array<{ entry: unknown; advanced: boolean }> = []
      for (const r of result.results) {
        const e = round.entries.get(r.id)
        if (e && r.entry) viewerEntries.push({ entry: e.view, advanced: advancing.has(r.id) })
      }
      const ranked = result.results.filter((r) => r.entry)
      const deciding = result.next === 'final' && !result.replay
      g.revealCache = {
        played: round.played,
        number: result.number,
        game: round.gameId,
        seed: result.seed,
        task: round.publicTask,
        replay: result.replay,
        places: result.places,
        players: round.viewers.size,
        entries: ranked.length,
        missedCount: result.missed.length,
        advancing: result.advancing.length,
        eliminated: result.eliminated.length,
        host: viewOf(this.host.id),
        hostSaved: result.hostSaved,
        hostSaves: result.hostSaves,
        lastAdvancing: result.advancing.length ? viewOf(result.advancing[result.advancing.length - 1] as string) : null,
        best: ranked.length ? viewOf((ranked[0] as { id: string }).id) : null,
        lines: deciding || viewerEntries.length <= 8 ? viewerEntries : null,
        show: this.showOf(round, advancing),
        tie: result.tie
          ? {
              tied: result.tie.tied.length,
              spots: result.tie.spots,
              method: result.tie.resolvedBy,
              drawFrom: result.tie.draw ? result.tie.draw.candidates.length : null,
              drawSpots: result.tie.draw ? result.tie.draw.spots : null,
            }
          : null,
        next: result.next,
        remaining: g.state.remaining.length,
      }
    }
    return g.revealCache
  }

  private finalView(g: GameRecord): FinalView | null {
    const result = g.result
    const round = this.round
    if (this.phase !== 'finished' || !result || result.kind !== 'final' || !round) return null
    if (!g.finalCache) {
      const viewOf = (id: string): unknown | null => round.entries.get(id)?.view ?? null
      const winners = new Set<string>()
      if (result.winner !== 'challenger') winners.add(this.host.id)
      if (result.winner !== 'host') winners.add(result.challenger)
      g.finalCache = {
        played: round.played,
        game: round.gameId,
        seed: result.seed,
        task: round.publicTask,
        host: viewOf(this.host.id),
        challenger: viewOf(result.challenger),
        show: this.showOf(round, winners),
        winner: result.winner,
        reason: result.reason,
        capOn: result.capOn,
        hostSaves: result.hostSaves,
      }
    }
    return g.finalCache
  }

  /** What may be on stream. */
  stageSnapshot(): StageSnapshot {
    const ctx = this.context()
    const g = this.game
    let game: PublicGame | null = null
    if (g && this.phase !== 'lobby') {
      game = {
        id: g.id,
        n: g.state.viewers.length,
        bots: g.bots,
        plan: [...g.state.plan],
        remaining: g.shown.remaining.length,
        hostSaves: g.shown.hostSaves,
        rematch: g.rematchOf !== null,
        round: this.publicRound(),
        reveal: this.publicReveal(g),
        final: this.finalView(g),
        revealAgeMs: g.revealedAt === null ? null : this.deps.now() - g.revealedAt,
      }
    }
    return {
      room: this.code,
      mode: this.mode,
      phase: this.phase,
      viewersJoined: ctx.viewersJoined,
      botsJoined: ctx.botsJoined,
      lateViewers: ctx.lateViewers,
      next: this.nextGame(),
      game,
    }
  }

  /** The Host's control: the stage's view plus the Host's own submission. */
  controlSnapshot(controllers: number): ControlSnapshot {
    const round = this.round
    const mine = round && this.game ? round.entries.get(this.host.id) : undefined
    return {
      ...this.stageSnapshot(),
      yours: mine && round ? { played: round.played, locked: mine.locked } : null,
      mine: round && this.game ? this.mineOf(round, this.host.id) : null,
      controllers,
    }
  }

  /** The live counter for the stage and the control during a round. */
  progress(): Progress {
    const r = this.round
    const ctx = this.context()
    return {
      played: r?.played ?? -1,
      lockedCount: r?.entries.size ?? 0,
      playerCount: r ? r.viewers.size + 1 : 0,
      hostLocked: r ? r.entries.has(this.host.id) : false,
      viewersJoined: ctx.viewersJoined,
      botsJoined: ctx.botsJoined,
    }
  }

  /** Stops the round timer (the room is being removed). */
  dispose(): void {
    this.round?.cancel?.()
    for (const c of this.round?.cancelCheckpoints ?? []) c()
  }
}
