/**
 * One room: the Host, the viewers, the phases and the clock. The server is authoritative: it owns
 * the seed, the cakes, the deadlines and every score. Clients send a cut position; the room counts
 * the pixels with the same cake generator the phones use.
 *
 * Phases: lobby -> round-open -> round-closed -> revealed -> (next round ...) -> final-open ->
 * final-closed -> finished -> (play again) -> round-open ...
 * After a round closes nothing is revealed until the Host advances (the space bar).
 *
 * The room has no sockets and no real timers: time, scheduling, randomness and the event log are
 * injected, and it tells its listener when snapshots must be sent. The socket layer (io.ts) does
 * the sending.
 */
import { generateCake, splitAt, type Cake } from '@duncederby/shared/half-baked/cake.ts'
import {
  ABSENT_DROP_MS,
  ADVANCE_COOLDOWN_MS,
  type CutView,
  type ErrorCode,
  type FinalView,
  type GameView,
  type LastResult,
  type Phase,
  type PlayerStatus,
  type RevealView,
  type Role,
  type RoundView,
  type Snapshot,
} from '@duncederby/shared/protocol.ts'
import { deviation, type ScoredCut } from '@duncederby/shared/rules/cut.ts'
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
import type { LogEvent } from './event-log.ts'

export interface RoomDeps {
  now(): number
  /** Runs `fn` after `ms`; returns a function that cancels it. */
  schedule(fn: () => void, ms: number): () => void
  /** An unsigned 32-bit random number (seeds and ids). */
  random32(): number
  log(event: LogEvent): void
  roundMs: number
  graceMs: number
}

export interface RoomListener {
  /** Every player's snapshot may have changed. */
  all(): void
  /** Only the Host's (and possibly one player's) snapshot changed. */
  some(ids: readonly string[]): void
  /** A cut arrived: the Host's counter. */
  progress(): void
}

export interface Player {
  readonly id: string
  readonly token: string
  readonly role: Role
  connected: boolean
  /** When the player was last connected (now, if connected). */
  lastSeen: number
  lastResult: LastResult | null
}

interface StoredCut extends CutView {
  timeMs: number
}

interface OpenRound {
  played: number
  spec: RoundSpec
  cake: Cake
  openedAt: number
  deadline: number
  /** Viewer ids in the round (the Host always plays as well). */
  viewers: Set<string>
  cuts: Map<string, StoredCut>
  connectedAtOpen: Set<string>
  cancel: (() => void) | null
  closed: boolean
}

interface GameRecord {
  id: string
  state: GameState
  rematchOf: string | null
  viewers: Set<string>
  /** Result of the last closed round, waiting for or shown in the reveal. */
  result: RoundResult | null
  revealCache: Omit<RevealView, 'you'> | null
  finalCache: FinalView | null
  you: Map<string, RevealView['you']>
}

export type Outcome<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; error: ErrorCode }

const hex = (n: number, digits: number): string => (n >>> 0).toString(16).padStart(8, '0').slice(-digits)

export class Room {
  readonly code: string
  readonly host: Player
  readonly createdAt: number
  phase: Phase = 'lobby'
  private readonly players = new Map<string, Player>()
  private readonly byToken = new Map<string, Player>()
  private game: GameRecord | null = null
  private round: OpenRound | null = null
  private lastPhaseChange: number
  private readonly deps: RoomDeps
  listener: RoomListener | null = null

  constructor(code: string, hostToken: string, deps: RoomDeps) {
    this.code = code
    this.deps = deps
    this.createdAt = deps.now()
    this.lastPhaseChange = this.createdAt
    this.host = this.addPlayer(hostToken, 'host')
    deps.log({ type: 'room_created', room: code })
  }

  /* ---------- Players ---------- */

  get size(): number {
    return this.players.size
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

  private addPlayer(token: string, role: Role): Player {
    let id = ''
    do id = `${role === 'host' ? 'h' : 'p'}${hex(this.deps.random32(), 8)}`
    while (this.players.has(id))
    const p: Player = { id, token, role, connected: false, lastSeen: this.deps.now(), lastResult: null }
    this.players.set(id, p)
    this.byToken.set(token, p)
    return p
  }

  /** A viewer opens the join link. Returns the player (existing for a known device). */
  join(token: string, maxPlayers: number): Outcome<{ player: Player }> {
    const known = this.byToken.get(token)
    if (known) {
      if (known.role === 'host') return { ok: false, error: 'host-device' }
      return { ok: true, player: known }
    }
    if (this.players.size >= maxPlayers) return { ok: false, error: 'room-full' }
    const p = this.addPlayer(token, 'viewer')
    const late = this.game !== null && this.phase !== 'lobby'
    this.deps.log({ type: 'viewer_joined', room: this.code, player: p.id, late, game: late ? (this.game?.id ?? null) : null })
    return { ok: true, player: p }
  }

  setConnected(player: Player, connected: boolean): void {
    if (player.connected === connected) return
    player.connected = connected
    player.lastSeen = this.deps.now()
    this.deps.log({ type: 'connection', room: this.code, player: player.id, role: player.role, connected, phase: this.phase, game: this.game?.id ?? null })
    this.listener?.some([this.host.id])
  }

  /** Viewers who would play if a game started now: connected, or gone for less than ABSENT_DROP_MS. */
  eligibleViewers(): Player[] {
    const now = this.deps.now()
    return [...this.players.values()].filter((p) => p.role === 'viewer' && (p.connected || now - p.lastSeen < ABSENT_DROP_MS))
  }

  statusOf(p: Player, remaining?: ReadonlySet<string>): PlayerStatus {
    if (p.role === 'host') return 'host'
    const g = this.game
    if (!g || this.phase === 'lobby') return 'waiting'
    if (!g.viewers.has(p.id)) return 'late'
    if (g.state.challenger === p.id && (g.state.phase === 'final' || g.state.phase === 'finished')) return 'challenger'
    const stillIn = remaining ? remaining.has(p.id) : g.state.remaining.includes(p.id)
    return stillIn ? 'playing' : 'out'
  }

  /* ---------- Host actions ---------- */

  start(): Outcome {
    if (this.phase !== 'lobby') return { ok: false, error: 'wrong-phase' }
    return this.beginGame(null)
  }

  playAgain(): Outcome {
    if (this.phase !== 'finished' || !this.game) return { ok: false, error: 'wrong-phase' }
    const previous = this.game.id
    return this.beginGame(previous)
  }

  private beginGame(rematchOf: string | null): Outcome {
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
    this.game = { id, state, rematchOf, viewers: new Set(state.viewers), result: null, revealCache: null, finalCache: null, you: new Map() }
    this.deps.log({
      type: 'game_started',
      room: this.code,
      game: id,
      n: state.viewers.length,
      plan: [...state.plan],
      rematchOf,
      players: [...state.viewers],
      seed,
    })
    this.openRound()
    return { ok: true }
  }

  /** The space bar: reveal a closed round, open the next one, or reveal the final. */
  advance(): Outcome {
    const now = this.deps.now()
    if (now - this.lastPhaseChange < ADVANCE_COOLDOWN_MS) return { ok: false, error: 'too-soon' }
    const g = this.game
    if (!g) return { ok: false, error: 'wrong-phase' }
    if (this.phase === 'round-closed') {
      this.reveal()
      return { ok: true }
    }
    if (this.phase === 'revealed') {
      this.openRound()
      return { ok: true }
    }
    if (this.phase === 'final-closed') {
      this.reveal()
      return { ok: true }
    }
    return { ok: false, error: 'wrong-phase' }
  }

  /* ---------- Rounds ---------- */

  private setPhase(phase: Phase): void {
    this.phase = phase
    this.lastPhaseChange = this.deps.now()
  }

  private openRound(): void {
    const g = this.game as GameRecord
    const spec = currentRound(g.state)
    const now = this.deps.now()
    const viewers = new Set(spec.viewers)
    const connectedAtOpen = new Set<string>()
    for (const id of viewers) if (this.players.get(id)?.connected) connectedAtOpen.add(id)
    const round: OpenRound = {
      played: g.state.played,
      spec,
      cake: generateCake(spec.cakeSeed),
      openedAt: now,
      deadline: now + this.deps.roundMs,
      viewers,
      cuts: new Map(),
      connectedAtOpen,
      cancel: null,
      closed: false,
    }
    this.round = round
    g.result = null
    g.revealCache = null
    g.finalCache = null
    g.you = new Map()
    this.setPhase(spec.kind === 'final' ? 'final-open' : 'round-open')
    if (round.played > 0 || spec.kind === 'final') this.logConnections(spec.kind === 'final' ? 'final' : 'round')
    this.deps.log({
      type: 'round_opened',
      room: this.code,
      game: g.id,
      played: round.played,
      kind: spec.kind,
      number: spec.number,
      replay: spec.replay,
      cakeSeed: spec.cakeSeed,
      players: viewers.size,
      places: spec.places,
      connected: connectedAtOpen.size,
    })
    round.cancel = this.deps.schedule(() => this.closeRound(), this.deps.roundMs + this.deps.graceMs)
    this.listener?.all()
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
    })
  }

  /** A player's cut. Confirmed cuts are final: a second cut for the same round returns the first. */
  cut(playerId: string, played: number, position: number): Outcome<{ played: number; position: number }> {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed || (this.phase !== 'round-open' && this.phase !== 'final-open')) return { ok: false, error: 'wrong-phase' }
    if (played !== round.played) return { ok: false, error: 'wrong-round' }
    const isHost = playerId === this.host.id
    if (!isHost && !round.viewers.has(playerId)) return { ok: false, error: 'not-playing' }
    const existing = round.cuts.get(playerId)
    if (existing) return { ok: true, played, position: existing.position }
    const now = this.deps.now()
    if (now > round.deadline + this.deps.graceMs) return { ok: false, error: 'too-late' }
    if (!Number.isInteger(position) || position < 0 || position > round.cake.width) return { ok: false, error: 'invalid-cut' }
    const { left, right } = splitAt(round.cake, position)
    const stored: StoredCut = { position, left, right, timeMs: now - round.openedAt }
    round.cuts.set(playerId, stored)
    const d = deviation(stored)
    this.deps.log({
      type: 'cut',
      room: this.code,
      game: g.id,
      played,
      kind: round.spec.kind,
      player: playerId,
      role: isHost ? 'host' : 'viewer',
      position,
      left,
      right,
      deviation: d,
      share: Math.round((d / (left + right)) * 1e6) / 1e6,
      timeMs: stored.timeMs,
    })
    if (round.cuts.size === round.viewers.size + 1) this.closeRound()
    else this.listener?.progress()
    return { ok: true, played, position }
  }

  /** The deadline passed, or everybody cut. Computes the result; nothing is shown until the Host advances. */
  closeRound(): void {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed) return
    round.closed = true
    round.cancel?.()
    round.cancel = null
    const scored = (id: string): ScoredCut | null => {
      const c = round.cuts.get(id)
      return c ? { left: c.left, right: c.right } : null
    }
    const viewers: Record<string, ScoredCut | null> = {}
    for (const id of round.viewers) viewers[id] = scored(id)
    const { state, result } = advanceGame(g.state, { host: scored(this.host.id), viewers })
    g.state = state
    g.result = result
    let viewerCuts = 0
    let connectedOrCut = 0
    for (const id of round.viewers) {
      const cut = round.cuts.has(id)
      if (cut) viewerCuts++
      if (cut || round.connectedAtOpen.has(id)) connectedOrCut++
    }
    this.deps.log({
      type: 'round_closed',
      room: this.code,
      game: g.id,
      played: round.played,
      kind: round.spec.kind,
      number: round.spec.number,
      players: round.viewers.size,
      connectedAtOpen: round.connectedAtOpen.size,
      connectedOrCut,
      cuts: viewerCuts,
      missed: round.viewers.size - viewerCuts,
      hostCut: round.cuts.has(this.host.id),
      early: this.deps.now() < round.deadline + this.deps.graceMs,
    })
    if (result.kind === 'qualifying') this.logQualifying(result, round)
    else this.logFinal(result)
    this.setPhase(result.kind === 'final' ? 'final-closed' : 'round-closed')
    this.listener?.all()
  }

  private logQualifying(r: QualifyingResult, round: OpenRound): void {
    const g = this.game as GameRecord
    const base = { room: this.code, game: g.id, played: round.played }
    if (r.replay) {
      this.deps.log({ type: 'nobody_cut', ...base, number: r.number })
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
      this.deps.log({
        type: 'privilege_save',
        ...base,
        hostMissed: r.hostCut === null,
        hostDeviation: r.hostCut ? deviation(r.hostCut) : null,
        lastAdvancingDeviation: r.lastAdvancing ? deviation(r.lastAdvancing) : null,
        saves: r.hostSaves,
      })
    }
    this.deps.log({ type: 'eliminated', ...base, players: r.eliminated, missed: r.missed, advancing: r.advancing.length, challenger: r.challenger })
  }

  private logFinal(r: FinalResult): void {
    const g = this.game as GameRecord
    this.deps.log({
      type: 'final_result',
      room: this.code,
      game: g.id,
      challenger: r.challenger,
      winner: r.winner,
      reason: r.reason,
      capOn: r.capOn,
      hostDeviation: r.hostCut ? deviation(r.hostCut) : null,
      challengerDeviation: r.challengerCut ? deviation(r.challengerCut) : null,
      hostSaves: r.hostSaves,
    })
  }

  private reveal(): void {
    const g = this.game as GameRecord
    const round = this.round as OpenRound
    const result = g.result as RoundResult
    const cutView = (id: string): CutView | null => {
      const c = round.cuts.get(id)
      return c ? { position: c.position, left: c.left, right: c.right } : null
    }
    if (result.kind === 'qualifying') {
      const advancing = new Set(result.advancing)
      for (const r of result.results) {
        const p = this.players.get(r.id)
        if (p) p.lastResult = { kind: 'qualifying', number: result.number, cut: cutView(r.id), advanced: r.advanced }
      }
      const host = this.host
      host.lastResult = { kind: 'qualifying', number: result.number, cut: cutView(host.id), advanced: true }
      // Your own result, per viewer in the round.
      const drawCandidates = new Set(result.tie?.draw?.candidates ?? [])
      const drawWinners = new Set(result.tie?.draw?.winners ?? [])
      for (const r of result.results) {
        g.you.set(r.id, {
          cut: cutView(r.id),
          rank: r.rank,
          advanced: advancing.has(r.id),
          drawn: drawCandidates.has(r.id) ? (drawWinners.has(r.id) ? 'won' : 'lost') : null,
        })
      }
    } else {
      const hostCut = cutView(this.host.id)
      const chCut = cutView(result.challenger)
      const number = g.state.plan.length
      this.host.lastResult = { kind: 'final', number, cut: hostCut, advanced: result.winner !== 'challenger' }
      const ch = this.players.get(result.challenger)
      if (ch) ch.lastResult = { kind: 'final', number, cut: chCut, advanced: result.winner !== 'host' }
    }
    this.setPhase(result.kind === 'final' ? 'finished' : 'revealed')
    this.deps.log({ type: 'revealed', room: this.code, game: g.id, played: round.played, kind: result.kind })
    this.listener?.all()
  }

  /* ---------- Snapshots ---------- */

  snapshotFor(playerId: string): Snapshot {
    return this.buildSnapshot(this.players.get(playerId) as Player, this.snapshotContext())
  }

  /** Snapshots for many players at once; the counts every snapshot shares are computed once. */
  snapshotsFor(ids: readonly string[]): Map<string, Snapshot> {
    const ctx = this.snapshotContext()
    const out = new Map<string, Snapshot>()
    for (const id of ids) {
      const p = this.players.get(id)
      if (p) out.set(id, this.buildSnapshot(p, ctx))
    }
    return out
  }

  private snapshotContext(): { viewersJoined: number; lateViewers: number; remaining: Set<string> } {
    const g = this.game
    let viewersJoined = 0
    let lateViewers = 0
    if (this.phase === 'lobby') viewersJoined = this.eligibleViewers().length
    else {
      for (const v of this.players.values()) {
        if (v.role !== 'viewer' || !v.connected) continue
        viewersJoined++
        if (g && !g.viewers.has(v.id)) lateViewers++
      }
    }
    return { viewersJoined, lateViewers, remaining: new Set(g?.state.remaining ?? []) }
  }

  private buildSnapshot(p: Player, ctx: { viewersJoined: number; lateViewers: number; remaining: Set<string> }): Snapshot {
    const g = this.game
    return {
      room: this.code,
      phase: this.phase,
      you: { id: p.id, role: p.role, status: this.statusOf(p, ctx.remaining), lastResult: p.lastResult },
      viewersJoined: ctx.viewersJoined,
      lateViewers: ctx.lateViewers,
      game: g && this.phase !== 'lobby' ? this.gameView(g, p) : null,
    }
  }

  private gameView(g: GameRecord, p: Player): GameView {
    return {
      id: g.id,
      n: g.state.viewers.length,
      plan: [...g.state.plan],
      remaining: g.state.remaining.length,
      hostSaves: g.state.hostSaves,
      round: this.roundView(p),
      reveal: this.phase === 'revealed' ? this.revealView(g, p) : null,
      final: this.phase === 'finished' ? this.finalView(g) : null,
      rematch: g.rematchOf !== null,
    }
  }

  private roundView(p: Player): RoundView | null {
    const round = this.round
    if (!round) return null
    const yours = round.cuts.get(p.id)
    const open = !round.closed
    return {
      played: round.played,
      kind: round.spec.kind,
      number: round.spec.number,
      replay: round.spec.replay,
      lastPlanned: round.spec.lastPlanned,
      places: round.spec.places,
      cakeSeed: round.spec.cakeSeed,
      durationMs: this.deps.roundMs,
      endsInMs: open ? Math.max(0, round.deadline - this.deps.now()) : 0,
      open,
      cutCount: round.cuts.size,
      playerCount: round.viewers.size + 1,
      youPlay: p.role === 'host' || round.viewers.has(p.id),
      yourCut: yours ? { position: yours.position } : null,
    }
  }

  private revealView(g: GameRecord, p: Player): RevealView | null {
    const result = g.result
    const round = this.round
    if (!result || result.kind !== 'qualifying' || !round) return null
    if (!g.revealCache) {
      const cutView = (id: string): CutView | null => {
        const c = round.cuts.get(id)
        return c ? { position: c.position, left: c.left, right: c.right } : null
      }
      const spread = new Array<number>(round.cake.width + 1).fill(0)
      const viewerCuts: Array<{ position: number; advanced: boolean }> = []
      const advancing = new Set(result.advancing)
      for (const id of round.viewers) {
        const c = round.cuts.get(id)
        if (!c) continue
        spread[c.position] = (spread[c.position] as number) + 1
        viewerCuts.push({ position: c.position, advanced: advancing.has(id) })
      }
      const ranked = result.results.filter((r) => r.cut)
      const deciding = result.next === 'final' && !result.replay
      g.revealCache = {
        played: round.played,
        number: result.number,
        cakeSeed: result.cakeSeed,
        replay: result.replay,
        places: result.places,
        players: round.viewers.size,
        cutCount: ranked.length,
        missedCount: result.missed.length,
        advancing: result.advancing.length,
        eliminated: result.eliminated.length,
        host: cutView(this.host.id),
        hostSaved: result.hostSaved,
        hostSaves: result.hostSaves,
        lastAdvancing: result.advancing.length ? cutView(result.advancing[result.advancing.length - 1] as string) : null,
        best: ranked.length ? cutView((ranked[0] as { id: string }).id) : null,
        lines: deciding || viewerCuts.length <= 8 ? viewerCuts.sort((a, b) => a.position - b.position) : null,
        spread,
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
    return { ...g.revealCache, you: g.you.get(p.id) ?? null }
  }

  private finalView(g: GameRecord): FinalView | null {
    const result = g.result
    const round = this.round
    if (!result || result.kind !== 'final' || !round) return null
    if (!g.finalCache) {
      const cutView = (id: string): CutView | null => {
        const c = round.cuts.get(id)
        return c ? { position: c.position, left: c.left, right: c.right } : null
      }
      g.finalCache = {
        played: round.played,
        cakeSeed: result.cakeSeed,
        host: cutView(this.host.id),
        challenger: cutView(result.challenger),
        winner: result.winner,
        reason: result.reason,
        capOn: result.capOn,
        hostSaves: result.hostSaves,
      }
    }
    return g.finalCache
  }

  /** Progress for the Host's counter during a round. */
  progress(): { played: number; cutCount: number; playerCount: number; viewersJoined: number } {
    const r = this.round
    return {
      played: r?.played ?? -1,
      cutCount: r?.cuts.size ?? 0,
      playerCount: r ? r.viewers.size + 1 : 0,
      viewersJoined: this.phase === 'lobby' ? this.eligibleViewers().length : this.connectedCount() - (this.host.connected ? 1 : 0),
    }
  }

  /** Stops the round timer (the room is being removed). */
  dispose(): void {
    this.round?.cancel?.()
  }
}
