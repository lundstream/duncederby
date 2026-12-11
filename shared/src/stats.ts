/**
 * Statistics from the event log. These numbers are the purpose of the prototype, so the
 * calculations are pure and tested (stats.test.ts). One log, three views:
 *
 * - Session statistics (`summarizeGames`), per room session: one start of a playlist, from Start or
 *   Play again to its final or its final standings. The log calls a session a "game" (`game: g...`).
 *   A mixed playlist has one final (Elimination) or one final standing (Points) and one rematch
 *   opportunity: they belong to the session, not to each mini-game in it.
 * - Round statistics per mini-game (`summarizeRoundsByGame`): every round a mini-game was played in,
 *   across sessions.
 * - Solo statistics (`summarizeSolo`): per mini-game and step.
 *
 * Rehearsal rooms (Try rooms are Rehearsal rooms) and so every test bot are left out unless the
 * caller includes them; solo Try runs have their own events, which no statistic reads.
 *
 * Who counts. Enrolled viewers are the viewers in `game_started.players`. An enrolled viewer who
 * was never connected at any moment while the session ran (not at its start, no connection event in a
 * running phase, no cut) is absent from that session and is left out of every numerator and
 * denominator below. Late joiners are never enrolled. The organizer's own entries (Party, playing
 * too) are not counted: these are viewers' numbers.
 *
 * Per session (Elimination):
 * - N, absent viewers and test bots.
 * - Per round: its actual duration, and the share of connected viewers who cut (viewers in the
 *   round with a confirmed cut, out of the viewers in the round who were connected when it opened
 *   or who cut anyway).
 * - The median time to cut (viewers' confirmed cuts, from the round opening). Privilege saves.
 * - "Still connected at the final" (a connection measure): previously eliminated enrolled viewers
 *   who are connected at the moment the final opens, out of all previously eliminated enrolled
 *   viewers who were not absent. N/A when that denominator is zero.
 * - "Rematch participation" (a connection measure): viewers eliminated in this game who make an
 *   acknowledged cut in the opening round of the next game (round 1 or a replay of it, counted once
 *   per viewer; the final if the rematch starts there), out of all viewers eliminated in this game
 *   who were not absent. N/A when no rematch was started or the denominator is zero.
 * - The time from elimination (the reveal that put a viewer out) to the opening of the final.
 *
 * Neither connection measure says anything about interest in the final: a connected phone may be
 * in a pocket, and a cut in the rematch may come from someone who did not watch the final.
 *
 * Per session (Points, Party): the same, where nobody is eliminated. "Still connected at the final
 * standings": enrolled viewers connected when the standings are shown, out of those not absent.
 * "Rematch participation": enrolled viewers who make an entry in the rematch's first round, out of
 * those not absent. The result: how many winners, and whether the cap went to a clear last place.
 *
 * Per mini-game (rounds): rounds, sessions, viewers in rounds, connected (or entered), entries and
 * their share, the median time to an entry, rounds closed early, the median round length, rounds
 * replayed because nobody entered (Elimination) and rounds that gave no points because fewer valid
 * entries came in than the game needs (Points).
 *
 * Solo, per mini-game and step: players who started it and who finished it; and among the players
 * who finished step N, three separate counts: who came back on a later calendar date (any solo
 * visit after the date they finished N), who started step N+1, who finished step N+1.
 */
import type { RoomMode } from './protocol.ts'

export interface LogLine {
  t?: string
  type: string
  [key: string]: unknown
}

export interface Ratio {
  count: number
  of: number
}

export interface RoundStats {
  played: number
  kind: 'qualifying' | 'final'
  number: number
  replay: boolean
  /** Viewers in the round. */
  viewers: number
  /** Viewers in the round who were connected when it opened or cut anyway. */
  connected: number
  /** Viewers who confirmed a cut. */
  cuts: number
  /** cuts / connected, or null when nobody was connected. */
  share: number | null
  /** From opening to closing, in ms (null in logs from before it was recorded). */
  durationMs: number | null
  /** Closed before the clock ran out (everybody connected had cut). */
  early: boolean
}

export interface Spread {
  count: number
  medianMs: number
  minMs: number
  maxMs: number
}

export interface GameStats {
  game: string
  room: string
  mode: RoomMode
  /** Elimination (Stream) or Points (Party). */
  format: 'elimination' | 'points'
  /** The mini-games of the playlist, in order. */
  playlist: string[]
  /** A Try room (the admin's Try page). */
  trial: boolean
  startedAt: string | null
  n: number
  /** Enrolled viewers who were never connected during the game. */
  absent: number
  /** Test bots among the enrolled viewers. */
  bots: number
  plan: number[]
  rematchOf: string | null
  rounds: RoundStats[]
  medianCutMs: number | null
  privilegeSaves: number
  /** Null when the final never opened. A ratio with `of` 0 is shown as N/A. */
  stillConnectedAtFinal: Ratio | null
  playAgain: boolean
  /** Null means N/A: see `rematchNote`. */
  rematchParticipation: Ratio | null
  rematchNote: 'no rematch' | 'nobody eliminated' | 'nobody played' | null
  /** Viewers who joined while this game ran (they spectated). */
  lateJoiners: number
  /** Time from elimination to the final's opening over the eliminated viewers; null before the final. */
  eliminationToFinal: Spread | null
  final: { winner: string; reason: string; capOn: string | null } | null
  /** Points: the final standings (counts and flags only, never who). */
  standing: { winners: number; capped: boolean; sharedLast: boolean; allEqual: boolean } | null
}

/** Round statistics of one mini-game across the sessions it was played in. */
export interface MiniGameRounds {
  minigame: string
  sessions: number
  rounds: number
  /** Viewers in those rounds, one per viewer and round. */
  viewers: number
  /** Of those, connected when the round opened or entered anyway. */
  connected: number
  entries: number
  /** entries / connected, or null. */
  share: number | null
  medianEntryMs: number | null
  /** Rounds that closed before the clock ran out (everyone connected had locked). */
  early: number
  medianDurationMs: number | null
  /** Elimination: rounds replayed because nobody entered. */
  replays: number
  /** Points: rounds that gave no points (fewer valid entries than the game needs). */
  notCounted: number
}

export interface SoloStepStats {
  step: number
  started: number
  finished: number
  /** Among the players who finished this step: back on a later date, started the next step, finished it. */
  returnedLater: number
  startedNext: number
  finishedNext: number
}

export interface SoloGameStats {
  minigame: string
  /** Players who started any step. */
  players: number
  steps: SoloStepStats[]
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])

const RUNNING = new Set(['round-open', 'round-closed', 'revealed', 'final-open', 'final-closed'])

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2
}

interface Work {
  stats: GameStats
  enrolled: Set<string>
  seen: Set<string>
  eliminated: Set<string>
  cutTimes: number[]
  firstRoundPlayed: Set<number>
  firstRoundCutters: Set<string>
  sawQualifying: boolean
  final: { ids: string[]; connected: string[] } | null
  finalFallback: Ratio | null
  waits: Record<string, number> | null
}

export function summarizeGames(events: readonly LogLine[]): GameStats[] {
  const work = new Map<string, Work>()
  const order: string[] = []
  /** Rooms the Try page opened. */
  const trials = new Set<string>()

  for (const e of events) {
    const w = work.get(str(e.game))
    switch (e.type) {
      case 'room_created': {
        if (e.try === true) trials.add(str(e.room))
        break
      }
      case 'game_started': {
        const game = str(e.game)
        const players = ids(e.players)
        work.set(game, {
          stats: {
            game,
            room: str(e.room),
            mode: e.mode === 'rehearsal' ? 'rehearsal' : 'measured',
            format: e.format === 'points' ? 'points' : 'elimination',
            playlist: ids(e.playlist),
            trial: trials.has(str(e.room)),
            startedAt: e.t ?? null,
            n: num(e.n),
            absent: 0,
            bots: ids(e.bots).length,
            plan: Array.isArray(e.plan) ? (e.plan as number[]) : [],
            rematchOf: typeof e.rematchOf === 'string' ? e.rematchOf : null,
            rounds: [],
            medianCutMs: null,
            privilegeSaves: 0,
            stillConnectedAtFinal: null,
            playAgain: false,
            rematchParticipation: null,
            rematchNote: null,
            lateJoiners: 0,
            eliminationToFinal: null,
            final: null,
            standing: null,
          },
          enrolled: new Set(players),
          // Logs from before `connected` was recorded: count everyone as seen.
          seen: new Set(Array.isArray(e.connected) ? ids(e.connected) : players),
          eliminated: new Set(),
          cutTimes: [],
          firstRoundPlayed: new Set(),
          firstRoundCutters: new Set(),
          sawQualifying: false,
          final: null,
          finalFallback: null,
          waits: null,
        })
        order.push(game)
        break
      }
      case 'connection': {
        if (w && e.connected === true && RUNNING.has(str(e.phase))) w.seen.add(str(e.player))
        break
      }
      case 'round_opened': {
        if (!w) break
        // The opening round: round 1 and its replays, or the final when the game starts there (N = 1).
        const qualifying = e.kind !== 'final'
        if ((qualifying && num(e.number) === 1) || (!qualifying && !w.sawQualifying)) w.firstRoundPlayed.add(num(e.played))
        if (qualifying) w.sawQualifying = true
        break
      }
      case 'cut':
      case 'entry': {
        if (!w || e.role !== 'viewer') break
        const player = str(e.player)
        w.seen.add(player)
        w.cutTimes.push(num(e.timeMs))
        if (w.firstRoundPlayed.has(num(e.played))) w.firstRoundCutters.add(player)
        break
      }
      case 'round_closed': {
        if (!w) break
        const connected = num(e.connectedOrCut)
        const cuts = num(e.cuts)
        w.stats.rounds.push({
          played: num(e.played),
          kind: e.kind === 'final' ? 'final' : 'qualifying',
          number: num(e.number),
          replay: false,
          viewers: num(e.players),
          connected,
          cuts,
          share: connected > 0 ? cuts / connected : null,
          durationMs: typeof e.durationMs === 'number' ? e.durationMs : null,
          early: e.early === true,
        })
        break
      }
      case 'nobody_cut': {
        const r = w?.stats.rounds.find((x) => x.played === num(e.played))
        if (r) r.replay = true
        break
      }
      case 'privilege_save': {
        if (w) w.stats.privilegeSaves++
        break
      }
      case 'eliminated': {
        if (w) for (const p of ids(e.players)) w.eliminated.add(p)
        break
      }
      case 'connections': {
        if (!w || e.at !== 'final') break
        if (Array.isArray(e.eliminatedIds)) w.final = { ids: ids(e.eliminatedIds), connected: ids(e.eliminatedConnected) }
        else {
          const el = (e.eliminated ?? {}) as { connected?: unknown; total?: unknown }
          w.finalFallback = { count: num(el.connected), of: num(el.total) }
        }
        break
      }
      case 'elimination_to_final': {
        if (w && typeof e.waits === 'object' && e.waits !== null) w.waits = e.waits as Record<string, number>
        break
      }
      case 'final_result': {
        if (w) w.stats.final = { winner: str(e.winner), reason: str(e.reason), capOn: typeof e.capOn === 'string' ? e.capOn : null }
        break
      }
      case 'party_result': {
        if (!w) break
        w.stats.standing = {
          winners: ids(e.winners).length,
          capped: typeof e.capOn === 'string',
          sharedLast: e.sharedLast === true,
          allEqual: e.allEqual === true,
        }
        // Who was connected when the standings were shown: every enrolled viewer is "at the final".
        if (Array.isArray(e.connectedIds)) w.final = { ids: [...w.enrolled], connected: ids(e.connectedIds) }
        break
      }
      case 'play_again': {
        const prev = work.get(str(e.previousGame))
        if (prev) prev.stats.playAgain = true
        break
      }
      case 'viewer_joined': {
        if (e.late === true && w) w.stats.lateJoiners++
        break
      }
    }
  }

  const absentOf = (w: Work): Set<string> => new Set([...w.enrolled].filter((id) => !w.seen.has(id)))

  for (const id of order) {
    const w = work.get(id) as Work
    const g = w.stats
    const absent = absentOf(w)
    g.absent = absent.size
    g.medianCutMs = median(w.cutTimes)
    if (w.final) {
      const of = w.final.ids.filter((p) => !absent.has(p))
      const connected = new Set(w.final.connected)
      g.stillConnectedAtFinal = { count: of.filter((p) => connected.has(p)).length, of: of.length }
    } else if (w.finalFallback) {
      g.stillConnectedAtFinal = w.finalFallback
    }
    if (w.waits) {
      const values = Object.entries(w.waits)
        .filter(([p]) => !absent.has(p))
        .map(([, ms]) => num(ms))
      g.eliminationToFinal = values.length
        ? { count: values.length, medianMs: median(values) as number, minMs: Math.min(...values), maxMs: Math.max(...values) }
        : null
    }
    const rematch = order.map((x) => work.get(x) as Work).find((x) => x.stats.rematchOf === id)
    // Elimination asks about the eliminated viewers; Points, where nobody is out, about every viewer.
    const pool = g.format === 'points' ? w.enrolled : w.eliminated
    const out = [...pool].filter((p) => !absent.has(p))
    if (!rematch) {
      g.rematchNote = 'no rematch'
    } else if (out.length === 0) {
      g.rematchNote = g.format === 'points' ? 'nobody played' : 'nobody eliminated'
    } else {
      g.rematchParticipation = { count: out.filter((p) => rematch.firstRoundCutters.has(p)).length, of: out.length }
    }
  }
  return order.map((id) => (work.get(id) as Work).stats)
}

/**
 * Round statistics per mini-game, over the sessions `include` keeps (by session id: the caller
 * leaves out Rehearsal rooms by default). Sorted by mini-game id.
 */
export function summarizeRoundsByGame(events: readonly LogLine[], include: (session: string) => boolean): MiniGameRounds[] {
  interface Acc {
    stats: MiniGameRounds
    sessions: Set<string>
    entryMs: number[]
    durations: number[]
  }
  const acc = new Map<string, Acc>()
  /** "session|played" -> mini-game, from the round's opening. */
  const roundGame = new Map<string, string>()
  const of = (minigame: string): Acc => {
    let a = acc.get(minigame)
    if (!a) {
      a = {
        stats: {
          minigame,
          sessions: 0,
          rounds: 0,
          viewers: 0,
          connected: 0,
          entries: 0,
          share: null,
          medianEntryMs: null,
          early: 0,
          medianDurationMs: null,
          replays: 0,
          notCounted: 0,
        },
        sessions: new Set(),
        entryMs: [],
        durations: [],
      }
      acc.set(minigame, a)
    }
    return a
  }
  for (const e of events) {
    const session = str(e.game)
    if (!session || !include(session)) continue
    const key = `${session}|${num(e.played)}`
    switch (e.type) {
      case 'round_opened':
        if (typeof e.minigame === 'string') roundGame.set(key, e.minigame)
        break
      case 'entry': {
        const minigame = typeof e.minigame === 'string' ? e.minigame : roundGame.get(key)
        if (minigame && e.role === 'viewer') of(minigame).entryMs.push(num(e.timeMs))
        break
      }
      case 'round_closed': {
        const minigame = typeof e.minigame === 'string' ? e.minigame : roundGame.get(key)
        if (!minigame) break
        const a = of(minigame)
        a.sessions.add(session)
        a.stats.rounds++
        a.stats.viewers += num(e.players)
        a.stats.connected += num(e.connectedOrCut)
        a.stats.entries += num(e.cuts)
        if (e.early === true) a.stats.early++
        if (typeof e.durationMs === 'number') a.durations.push(e.durationMs)
        break
      }
      case 'nobody_cut': {
        const minigame = roundGame.get(key)
        if (minigame) of(minigame).stats.replays++
        break
      }
      case 'points_round': {
        const minigame = typeof e.minigame === 'string' ? e.minigame : roundGame.get(key)
        if (minigame && e.counted === false) of(minigame).stats.notCounted++
        break
      }
    }
  }
  return [...acc.values()]
    .map((a) => ({
      ...a.stats,
      sessions: a.sessions.size,
      share: a.stats.connected > 0 ? a.stats.entries / a.stats.connected : null,
      medianEntryMs: median(a.entryMs),
      medianDurationMs: median(a.durations),
    }))
    .sort((x, y) => (x.minigame < y.minigame ? -1 : x.minigame > y.minigame ? 1 : 0))
}

/**
 * Solo statistics per mini-game and step. Dates are the calendar dates the server logged (in its
 * TIME_ZONE); a player's visits are every date with any solo event of theirs. Sorted by mini-game id.
 */
export function summarizeSolo(events: readonly LogLine[]): SoloGameStats[] {
  /** player -> dates with any solo activity. */
  const visits = new Map<string, Set<string>>()
  /** game -> step -> player -> first date. */
  const started = new Map<string, Map<number, Map<string, string>>>()
  const finished = new Map<string, Map<number, Map<string, string>>>()
  const note = (into: Map<string, Map<number, Map<string, string>>>, game: string, step: number, player: string, date: string): void => {
    let g = into.get(game)
    if (!g) into.set(game, (g = new Map()))
    let s = g.get(step)
    if (!s) g.set(step, (s = new Map()))
    if (!s.has(player)) s.set(player, date)
  }
  for (const e of events) {
    if (!e.type.startsWith('solo_')) continue
    const player = str(e.player)
    const date = str(e.date)
    if (!player || !date) continue
    let v = visits.get(player)
    if (!v) visits.set(player, (v = new Set()))
    v.add(date)
    const game = str(e.minigame)
    if (!game || !Number.isInteger(e.step)) continue
    if (e.type === 'solo_started') note(started, game, e.step as number, player, date)
    if (e.type === 'solo_finished') note(finished, game, e.step as number, player, date)
  }
  const games = [...new Set([...started.keys(), ...finished.keys()])].sort()
  return games.map((minigame) => {
    const st = started.get(minigame) ?? new Map<number, Map<string, string>>()
    const fi = finished.get(minigame) ?? new Map<number, Map<string, string>>()
    const steps = [...new Set([...st.keys(), ...fi.keys()])].sort((a, b) => a - b)
    const players = new Set<string>()
    for (const s of st.values()) for (const p of s.keys()) players.add(p)
    return {
      minigame,
      players: players.size,
      steps: steps.map((step) => {
        const done = fi.get(step) ?? new Map<string, string>()
        const nextStarted = st.get(step + 1) ?? new Map<string, string>()
        const nextFinished = fi.get(step + 1) ?? new Map<string, string>()
        let returnedLater = 0
        let startedNext = 0
        let finishedNext = 0
        for (const [player, date] of done) {
          if ([...(visits.get(player) ?? [])].some((d) => d > date)) returnedLater++
          if (nextStarted.has(player)) startedNext++
          if (nextFinished.has(player)) finishedNext++
        }
        return { step, started: st.get(step)?.size ?? 0, finished: done.size, returnedLater, startedNext, finishedNext }
      }),
    }
  })
}

/** "3 / 7", or "N/A" when there is nothing to count. */
export function formatRatio(r: Ratio | null): string {
  return r && r.of > 0 ? `${r.count} / ${r.of}` : 'N/A'
}

/** A share as a whole percentage, or "N/A". */
export function formatShare(share: number | null): string {
  return share === null ? 'N/A' : `${Math.round(share * 100)}%`
}

/** "12.3 s", or "N/A". */
export function formatSeconds(ms: number | null): string {
  return ms === null ? 'N/A' : `${(ms / 1000).toFixed(1)} s`
}
