import { describe, expect, it } from 'vitest'
import { formatRatio, formatShare, type LogLine, median, summarizeGames } from './stats.ts'

/** A small log: game g1 with 6 viewers (a..f), then a rematch g2. */
function log(): LogLine[] {
  return [
    { type: 'room_created', room: 'BCDF' },
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((p) => ({ type: 'viewer_joined', room: 'BCDF', player: p, late: false, game: null })),
    { type: 'game_started', room: 'BCDF', game: 'g1', n: 6, plan: [3, 1], rematchOf: null, t: '2026-12-11T10:00:00.000Z' },
    { type: 'round_opened', game: 'g1', played: 0, kind: 'qualifying', number: 1, players: 6, connected: 6 },
    { type: 'cut', game: 'g1', played: 0, player: 'h', role: 'host', timeMs: 1000 },
    { type: 'cut', game: 'g1', played: 0, player: 'a', role: 'viewer', timeMs: 3000 },
    { type: 'cut', game: 'g1', played: 0, player: 'b', role: 'viewer', timeMs: 5000 },
    { type: 'cut', game: 'g1', played: 0, player: 'c', role: 'viewer', timeMs: 9000 },
    { type: 'cut', game: 'g1', played: 0, player: 'd', role: 'viewer', timeMs: 4000 },
    { type: 'round_closed', game: 'g1', played: 0, kind: 'qualifying', number: 1, players: 6, connectedAtOpen: 6, connectedOrCut: 6, cuts: 4, missed: 2 },
    { type: 'privilege_save', game: 'g1', played: 0, hostMissed: false },
    { type: 'eliminated', game: 'g1', played: 0, players: ['d', 'e', 'f'], missed: ['e', 'f'] },
    // A late joiner during g1: spectates, never counted as eliminated.
    { type: 'viewer_joined', room: 'BCDF', player: 'late1', late: true, game: 'g1' },
    {
      type: 'connections',
      game: 'g1',
      played: 1,
      at: 'round',
      remaining: { connected: 3, total: 3 },
      eliminated: { connected: 2, total: 3 },
      late: { connected: 1, total: 1 },
    },
    { type: 'round_opened', game: 'g1', played: 1, kind: 'qualifying', number: 2, players: 3, connected: 2 },
    { type: 'cut', game: 'g1', played: 1, player: 'a', role: 'viewer', timeMs: 2000 },
    { type: 'round_closed', game: 'g1', played: 1, kind: 'qualifying', number: 2, players: 3, connectedAtOpen: 2, connectedOrCut: 2, cuts: 1, missed: 2 },
    { type: 'eliminated', game: 'g1', played: 1, players: ['b', 'c'], missed: ['b', 'c'] },
    {
      type: 'connections',
      game: 'g1',
      played: 2,
      at: 'final',
      remaining: { connected: 1, total: 1 },
      eliminated: { connected: 4, total: 5 },
      late: { connected: 1, total: 1 },
    },
    { type: 'round_opened', game: 'g1', played: 2, kind: 'final', number: 2, players: 1, connected: 1 },
    { type: 'cut', game: 'g1', played: 2, player: 'a', role: 'viewer', timeMs: 6000 },
    { type: 'round_closed', game: 'g1', played: 2, kind: 'final', number: 2, players: 1, connectedAtOpen: 1, connectedOrCut: 1, cuts: 1, missed: 0 },
    { type: 'final_result', game: 'g1', winner: 'challenger', reason: 'host-missed', capOn: 'host' },
    { type: 'play_again', room: 'BCDF', previousGame: 'g1', game: 'g2' },
    { type: 'game_started', room: 'BCDF', game: 'g2', n: 7, plan: [4, 1], rematchOf: 'g1' },
    { type: 'round_opened', game: 'g2', played: 0, kind: 'qualifying', number: 1, players: 7, connected: 6 },
    // Eliminated in g1: b, c, d, e, f. In the rematch's first round b, d and f cut (and the late joiner).
    ...['b', 'd', 'f', 'late1', 'a'].map((p, i) => ({ type: 'cut', game: 'g2', played: 0, player: p, role: 'viewer', timeMs: 1000 + i })),
    { type: 'round_closed', game: 'g2', played: 0, kind: 'qualifying', number: 1, players: 7, connectedAtOpen: 6, connectedOrCut: 6, cuts: 5, missed: 2 },
    // c cuts only in the second round of the rematch: does not count.
    { type: 'cut', game: 'g2', played: 1, player: 'c', role: 'viewer', timeMs: 500 },
  ]
}

describe('summarizeGames', () => {
  const [g1, g2] = summarizeGames(log())

  it('finds both games, with N and the plan', () => {
    expect(g1).toMatchObject({ game: 'g1', room: 'BCDF', n: 6, plan: [3, 1], rematchOf: null })
    expect(g2).toMatchObject({ game: 'g2', n: 7, rematchOf: 'g1' })
  })

  it('computes the share of connected viewers who cut in each round', () => {
    expect(g1?.rounds.map((r) => [r.kind, r.cuts, r.connected])).toEqual([
      ['qualifying', 4, 6],
      ['qualifying', 1, 2],
      ['final', 1, 1],
    ])
    expect(g1?.rounds.map((r) => formatShare(r.share))).toEqual(['67%', '50%', '100%'])
  })

  it("takes the median time to cut over the viewers' cuts only (the Host is not Chat)", () => {
    // 3000, 5000, 9000, 4000, 2000, 6000 -> sorted 2000 3000 4000 5000 6000 9000 -> (4000 + 5000) / 2
    expect(g1?.medianCutMs).toBe(4500)
  })

  it('counts privilege saves', () => {
    expect(g1?.privilegeSaves).toBe(1)
    expect(g2?.privilegeSaves).toBe(0)
  })

  it('reports "still connected at the final" for eliminated viewers only, as count and denominator', () => {
    expect(g1?.stillConnectedAtFinal).toEqual({ count: 4, of: 5 })
    expect(formatRatio(g1?.stillConnectedAtFinal ?? null)).toBe('4 / 5')
    // g2 never reached its final.
    expect(g2?.stillConnectedAtFinal).toBeNull()
  })

  it('knows whether "Play again" was pressed', () => {
    expect(g1?.playAgain).toBe(true)
    expect(g2?.playAgain).toBe(false)
  })

  it('counts rematch participation: eliminated viewers with a first-round cut in the rematch, out of all eliminated', () => {
    // Eliminated in g1: b c d e f (5). First-round cutters in g2 among them: b d f.
    expect(g1?.rematchParticipation).toEqual({ count: 3, of: 5 })
    expect(formatRatio(g1?.rematchParticipation ?? null)).toBe('3 / 5')
  })

  it('shows N/A when there was no rematch', () => {
    expect(g2?.rematchParticipation).toBeNull()
    expect(g2?.rematchNote).toBe('no rematch')
    expect(formatRatio(g2?.rematchParticipation ?? null)).toBe('N/A')
  })

  it('shows N/A when nobody was eliminated', () => {
    const events: LogLine[] = [
      { type: 'game_started', game: 'x1', n: 1, plan: [], rematchOf: null },
      { type: 'final_result', game: 'x1', winner: 'host', reason: 'closer', capOn: 'challenger' },
      { type: 'play_again', previousGame: 'x1', game: 'x2' },
      { type: 'game_started', game: 'x2', n: 1, plan: [], rematchOf: 'x1' },
      { type: 'cut', game: 'x2', played: 0, player: 'a', role: 'viewer', timeMs: 10 },
    ]
    const [x1] = summarizeGames(events)
    expect(x1?.rematchParticipation).toBeNull()
    expect(x1?.rematchNote).toBe('nobody eliminated')
  })

  it('keeps late joiners out of both numbers and counts them apart', () => {
    expect(g1?.lateJoiners).toBe(1)
    // late1 cut in the rematch's first round but was never eliminated in g1: not in 3 / 5.
    expect(g1?.rematchParticipation?.of).toBe(5)
  })

  it("counts a cut in a replay of the rematch's first round as a first-round cut, and not one in round 2", () => {
    const events: LogLine[] = [
      { type: 'game_started', game: 'a1', n: 3, plan: [1], rematchOf: null },
      { type: 'eliminated', game: 'a1', played: 0, players: ['x', 'y'], missed: [] },
      { type: 'play_again', previousGame: 'a1', game: 'a2' },
      { type: 'game_started', game: 'a2', n: 3, plan: [1], rematchOf: 'a1' },
      { type: 'round_opened', game: 'a2', played: 0, kind: 'qualifying', number: 1 },
      { type: 'nobody_cut', game: 'a2', played: 0 },
      { type: 'round_opened', game: 'a2', played: 1, kind: 'qualifying', number: 1 },
      { type: 'cut', game: 'a2', played: 1, player: 'x', role: 'viewer', timeMs: 900 },
      { type: 'round_opened', game: 'a2', played: 2, kind: 'final', number: 1 },
      { type: 'cut', game: 'a2', played: 2, player: 'y', role: 'viewer', timeMs: 900 },
    ]
    expect(summarizeGames(events)[0]?.rematchParticipation).toEqual({ count: 1, of: 2 })
  })

  it('takes the final as the first round of a rematch that starts there (N = 1)', () => {
    const events: LogLine[] = [
      { type: 'game_started', game: 'b1', n: 2, plan: [1], rematchOf: null },
      { type: 'eliminated', game: 'b1', played: 0, players: ['y'], missed: [] },
      { type: 'game_started', game: 'b2', n: 1, plan: [], rematchOf: 'b1' },
      { type: 'round_opened', game: 'b2', played: 0, kind: 'final', number: 0 },
      { type: 'cut', game: 'b2', played: 0, player: 'y', role: 'viewer', timeMs: 500 },
    ]
    expect(summarizeGames(events)[0]?.rematchParticipation).toEqual({ count: 1, of: 1 })
  })

  it('marks a replayed round', () => {
    const events: LogLine[] = [
      { type: 'game_started', game: 'r1', n: 8, plan: [4, 2, 1], rematchOf: null },
      { type: 'round_closed', game: 'r1', played: 0, kind: 'qualifying', number: 1, players: 8, connectedOrCut: 8, cuts: 0 },
      { type: 'nobody_cut', game: 'r1', played: 0 },
      { type: 'round_closed', game: 'r1', played: 1, kind: 'qualifying', number: 1, players: 8, connectedOrCut: 0, cuts: 0 },
    ]
    const [r1] = summarizeGames(events)
    expect(r1?.rounds.map((r) => [r.replay, formatShare(r.share)])).toEqual([
      [true, '0%'],
      [false, 'N/A'],
    ])
  })

  it('reads the median of an odd count, and nothing when nobody cut', () => {
    expect(median([5, 1, 3])).toBe(3)
    expect(median([])).toBeNull()
  })
})

/**
 * The definitions of this version, on a log in the format the server writes now. Game g1 enrolls a
 * to f; f was gone less than two minutes at the start and never comes back (absent). e disconnects
 * after being eliminated and is away when the final opens. Game g2 is the rematch.
 */
function currentLog(): LogLine[] {
  const closed = (played: number, number: number, kind: string, o: Record<string, unknown>): LogLine => ({
    type: 'round_closed',
    game: 'g1',
    played,
    kind,
    number,
    ...o,
  })
  return [
    { type: 'room_created', room: 'BCDF', mode: 'measured' },
    {
      type: 'game_started',
      room: 'BCDF',
      mode: 'measured',
      game: 'g1',
      n: 6,
      plan: [3, 1],
      rematchOf: null,
      players: ['a', 'b', 'c', 'd', 'e', 'f'],
      connected: ['a', 'b', 'c', 'd', 'e'],
      bots: ['c', 'd'],
    },
    { type: 'round_opened', game: 'g1', played: 0, kind: 'qualifying', number: 1 },
    ...['a', 'b', 'c'].map((p) => ({ type: 'cut', game: 'g1', played: 0, player: p, role: 'viewer', timeMs: 2000 })),
    closed(0, 1, 'qualifying', { players: 6, connectedOrCut: 5, cuts: 3, durationMs: 15501, early: false }),
    { type: 'eliminated', game: 'g1', played: 0, players: ['d', 'e', 'f'], missed: ['d', 'e', 'f'] },
    { type: 'connection', game: 'g1', player: 'e', connected: false, phase: 'revealed' },
    { type: 'round_opened', game: 'g1', played: 1, kind: 'qualifying', number: 2 },
    ...['a', 'b'].map((p) => ({ type: 'cut', game: 'g1', played: 1, player: p, role: 'viewer', timeMs: 3000 })),
    closed(1, 2, 'qualifying', { players: 3, connectedOrCut: 3, cuts: 2, durationMs: 4200, early: true }),
    { type: 'eliminated', game: 'g1', played: 1, players: ['b', 'c'], missed: ['c'] },
    {
      type: 'connections',
      game: 'g1',
      played: 2,
      at: 'final',
      remaining: { connected: 1, total: 1 },
      eliminated: { connected: 3, total: 5 },
      eliminatedIds: ['d', 'e', 'f', 'b', 'c'],
      eliminatedConnected: ['d', 'b', 'c'],
    },
    { type: 'elimination_to_final', game: 'g1', waits: { d: 30000, e: 30000, f: 30000, b: 5000, c: 5000 } },
    { type: 'round_opened', game: 'g1', played: 2, kind: 'final', number: 2 },
    closed(2, 2, 'final', { players: 1, connectedOrCut: 1, cuts: 1, durationMs: 6000, early: true }),
    { type: 'final_result', game: 'g1', winner: 'challenger', reason: 'tie-after-privilege', capOn: 'host' },
    { type: 'game_ended', game: 'g1', absent: ['f'] },
    { type: 'play_again', room: 'BCDF', previousGame: 'g1', game: 'g2' },
    {
      type: 'game_started',
      room: 'BCDF',
      mode: 'measured',
      game: 'g2',
      n: 5,
      plan: [2, 1],
      rematchOf: 'g1',
      players: ['a', 'b', 'c', 'd', 'e'],
      connected: ['a', 'b', 'c', 'd'],
      bots: [],
    },
    { type: 'round_opened', game: 'g2', played: 0, kind: 'qualifying', number: 1 },
    // b and d cut again; c stays connected without cutting; e is away.
    ...['b', 'd', 'a'].map((p) => ({ type: 'cut', game: 'g2', played: 0, player: p, role: 'viewer', timeMs: 1500 })),
  ]
}

describe('summarizeGames: the definitions of this version', () => {
  const [g1, g2] = summarizeGames(currentLog())

  it('counts enrolled, absent and test bots', () => {
    expect(g1).toMatchObject({ n: 6, absent: 1, bots: 2, mode: 'measured' })
    // e was connected at the start of g2 too? No: e is enrolled but never connected during g2 so far.
    expect(g2).toMatchObject({ n: 5, absent: 1 })
  })

  it('leaves the absent viewer out of "still connected at the final" and shows both counts', () => {
    // Eliminated before the final: d e f b c. f is absent. Connected when it opened: d b c.
    expect(g1?.stillConnectedAtFinal).toEqual({ count: 3, of: 4 })
    expect(formatRatio(g1?.stillConnectedAtFinal ?? null)).toBe('3 / 4')
  })

  it('leaves the absent viewer out of rematch participation: eliminated viewers who cut in the opening round', () => {
    // Eliminated in g1 and not absent: d e b c. Cut in g2's opening round: b d. c stayed without cutting, e is away.
    expect(g1?.rematchParticipation).toEqual({ count: 2, of: 4 })
  })

  it('shows N/A when the denominator is zero', () => {
    const events: LogLine[] = [
      { type: 'game_started', game: 'z1', n: 2, plan: [1], rematchOf: null, players: ['a', 'b'], connected: ['a'] },
      { type: 'eliminated', game: 'z1', played: 0, players: ['b'], missed: ['b'] },
      { type: 'connections', game: 'z1', played: 1, at: 'final', eliminatedIds: ['b'], eliminatedConnected: [] },
    ]
    const [z1] = summarizeGames(events)
    expect(z1?.absent).toBe(1)
    expect(z1?.stillConnectedAtFinal).toEqual({ count: 0, of: 0 })
    expect(formatRatio(z1?.stillConnectedAtFinal ?? null)).toBe('N/A')
  })

  it('reports the actual duration of every round', () => {
    expect(g1?.rounds.map((r) => [r.durationMs, r.early])).toEqual([
      [15501, false],
      [4200, true],
      [6000, true],
    ])
  })

  it('reports the time from elimination to the final, without the absent viewer', () => {
    expect(g1?.eliminationToFinal).toEqual({ count: 4, medianMs: 17500, minMs: 5000, maxMs: 30000 })
    expect(g2?.eliminationToFinal).toBeNull()
  })

  it('reads the room type from the game', () => {
    const [r] = summarizeGames([{ type: 'game_started', game: 'r', mode: 'rehearsal', n: 1, plan: [], rematchOf: null, players: ['a'], connected: ['a'] }])
    expect(r?.mode).toBe('rehearsal')
  })
})
