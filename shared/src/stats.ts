/**
 * Statistics from the event log, per game. These numbers are the purpose of the prototype, so the
 * calculations are pure and tested (stats.test.ts).
 *
 * Who counts. Enrolled viewers are the viewers in `game_started.players`. An enrolled viewer who
 * was never connected at any moment while the game ran (not at its start, no connection event in a
 * running phase, no cut) is absent from that game and is left out of every numerator and
 * denominator below. Late joiners are never enrolled.
 *
 * Per game:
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
  rematchNote: 'no rematch' | 'nobody eliminated' | null
  /** Viewers who joined while this game ran (they spectated). */
  lateJoiners: number
  /** Time from elimination to the final's opening over the eliminated viewers; null before the final. */
  eliminationToFinal: Spread | null
  final: { winner: string; reason: string; capOn: string | null } | null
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

  for (const e of events) {
    const w = work.get(str(e.game))
    switch (e.type) {
      case 'game_started': {
        const game = str(e.game)
        const players = ids(e.players)
        work.set(game, {
          stats: {
            game,
            room: str(e.room),
            mode: e.mode === 'rehearsal' ? 'rehearsal' : 'measured',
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
    const out = [...w.eliminated].filter((p) => !absent.has(p))
    if (!rematch) {
      g.rematchNote = 'no rematch'
    } else if (out.length === 0) {
      g.rematchNote = 'nobody eliminated'
    } else {
      g.rematchParticipation = { count: out.filter((p) => rematch.firstRoundCutters.has(p)).length, of: out.length }
    }
  }
  return order.map((id) => (work.get(id) as Work).stats)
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
