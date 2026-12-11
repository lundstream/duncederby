/**
 * Statistics from the event log, per game. These numbers are the purpose of the prototype, so the
 * calculations are pure and tested (stats.test.ts).
 *
 * Per game:
 * - N, and per round the share of connected viewers who cut: viewers in the round with a confirmed
 *   cut, out of the viewers in the round who were connected when it opened or who cut anyway.
 * - The median time to cut (viewers' confirmed cuts, from the round opening).
 * - Privilege saves.
 * - "Still connected at the final": viewers eliminated in this game who were connected when the
 *   final started, out of all viewers eliminated in this game. Late joiners are not counted.
 * - Whether "Play again" was pressed.
 * - Rematch participation: of the viewers eliminated in this game, how many submitted a valid cut
 *   in the first round of the rematch (round 1 or a replay of it; the final if the rematch starts
 *   there), out of all viewers eliminated in this game. N/A when there was no rematch or nobody was
 *   eliminated. Late joiners are never in either number.
 */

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
}

export interface GameStats {
  game: string
  room: string
  startedAt: string | null
  n: number
  plan: number[]
  rematchOf: string | null
  rounds: RoundStats[]
  medianCutMs: number | null
  privilegeSaves: number
  /** Null when the final never started. */
  stillConnectedAtFinal: Ratio | null
  playAgain: boolean
  /** Null means N/A: no rematch, or nobody was eliminated. */
  rematchParticipation: Ratio | null
  /** Why rematch participation is N/A, if it is. */
  rematchNote: 'no rematch' | 'nobody eliminated' | null
  /** Viewers who joined while this game ran (they spectated). */
  lateJoiners: number
  final: { winner: string; reason: string; capOn: string | null } | null
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2
}

export function summarizeGames(events: readonly LogLine[]): GameStats[] {
  const games = new Map<string, GameStats>()
  const order: string[] = []
  const eliminated = new Map<string, Set<string>>()
  const cutTimes = new Map<string, number[]>()
  const firstRoundCutters = new Map<string, Set<string>>()
  const firstRoundPlayed = new Map<string, Set<number>>()
  const sawQualifying = new Set<string>()

  for (const e of events) {
    const game = str(e.game)
    switch (e.type) {
      case 'game_started': {
        games.set(game, {
          game,
          room: str(e.room),
          startedAt: e.t ?? null,
          n: num(e.n),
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
          final: null,
        })
        order.push(game)
        eliminated.set(game, new Set())
        cutTimes.set(game, [])
        firstRoundCutters.set(game, new Set())
        firstRoundPlayed.set(game, new Set())
        break
      }
      case 'round_opened': {
        // The first round: round 1 and its replays, or the final when the game starts there (N = 1).
        const played = firstRoundPlayed.get(game)
        if (!played) break
        const qualifying = e.kind !== 'final'
        if ((qualifying && num(e.number) === 1) || (!qualifying && !sawQualifying.has(game))) played.add(num(e.played))
        if (qualifying) sawQualifying.add(game)
        break
      }
      case 'cut': {
        if (e.role !== 'viewer') break
        cutTimes.get(game)?.push(num(e.timeMs))
        if (firstRoundPlayed.get(game)?.has(num(e.played))) firstRoundCutters.get(game)?.add(str(e.player))
        break
      }
      case 'round_closed': {
        const g = games.get(game)
        if (!g) break
        const connected = num(e.connectedOrCut)
        const cuts = num(e.cuts)
        g.rounds.push({
          played: num(e.played),
          kind: e.kind === 'final' ? 'final' : 'qualifying',
          number: num(e.number),
          replay: false,
          viewers: num(e.players),
          connected,
          cuts,
          share: connected > 0 ? cuts / connected : null,
        })
        break
      }
      case 'nobody_cut': {
        const g = games.get(game)
        const r = g?.rounds.find((x) => x.played === num(e.played))
        if (r) r.replay = true
        break
      }
      case 'privilege_save': {
        const g = games.get(game)
        if (g) g.privilegeSaves++
        break
      }
      case 'eliminated': {
        const set = eliminated.get(game)
        if (set && Array.isArray(e.players)) for (const p of e.players) set.add(String(p))
        break
      }
      case 'connections': {
        const g = games.get(game)
        if (g && e.at === 'final') {
          const el = (e.eliminated ?? {}) as { connected?: unknown; total?: unknown }
          g.stillConnectedAtFinal = { count: num(el.connected), of: num(el.total) }
        }
        break
      }
      case 'final_result': {
        const g = games.get(game)
        if (g) g.final = { winner: str(e.winner), reason: str(e.reason), capOn: typeof e.capOn === 'string' ? e.capOn : null }
        break
      }
      case 'play_again': {
        const g = games.get(str(e.previousGame))
        if (g) g.playAgain = true
        break
      }
      case 'viewer_joined': {
        if (e.late !== true) break
        const g = games.get(game)
        if (g) g.lateJoiners++
        break
      }
    }
  }

  for (const id of order) {
    const g = games.get(id) as GameStats
    g.medianCutMs = median(cutTimes.get(id) ?? [])
    const out = eliminated.get(id) ?? new Set<string>()
    const rematch = order.map((x) => games.get(x) as GameStats).find((x) => x.rematchOf === id)
    if (!rematch) {
      g.rematchNote = 'no rematch'
    } else if (out.size === 0) {
      g.rematchNote = 'nobody eliminated'
    } else {
      const cutters = firstRoundCutters.get(rematch.game) ?? new Set<string>()
      let count = 0
      for (const p of out) if (cutters.has(p)) count++
      g.rematchParticipation = { count, of: out.size }
    }
  }
  return order.map((id) => games.get(id) as GameStats)
}

/** "3 / 7" or "N/A". */
export function formatRatio(r: Ratio | null): string {
  return r ? `${r.count} / ${r.of}` : 'N/A'
}

/** A share as a whole percentage, or "N/A". */
export function formatShare(share: number | null): string {
  return share === null ? 'N/A' : `${Math.round(share * 100)}%`
}
