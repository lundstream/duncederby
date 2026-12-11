import { describe, expect, it } from 'vitest'
import { createRng } from '../profile/rng.ts'
import { compareHistory, deviation, type ScoredCut } from './cut.ts'
import { decideFinal } from './final.ts'
import { advanceGame, cakeSeedFor, currentRound, eliminatedViewers, newGame, type GameState, type QualifyingResult, type RoundCuts } from './game.ts'
import { ceilSqrt, placesForRound, qualifyingPlaces } from './places.ts'
import { hostSaved } from './privilege.ts'
import { rankRound } from './ranking.ts'

/** A cut with deviation `d` pixels (|left - right| = d) on a cake of about 1000 pixels. */
const cut = (d: number): ScoredCut => ({ left: 500, right: 500 + d })
const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `v${String(i).padStart(4, '0')}`)

/** Every viewer in `state.remaining` cuts with `dev(id)`; undefined means missed. */
function play(
  state: GameState,
  dev: (id: string) => number | undefined,
  host: number | null = 3,
): { state: GameState; result: ReturnType<typeof advanceGame>['result'] } {
  const viewers: Record<string, ScoredCut | null> = {}
  for (const id of currentRound(state).viewers) {
    const d = dev(id)
    viewers[id] = d === undefined ? null : cut(d)
  }
  const cuts: RoundCuts = { host: host === null ? null : cut(host), viewers }
  return advanceGame(state, cuts)
}

describe('qualifyingPlaces', () => {
  it('matches the authoritative examples', () => {
    expect(qualifyingPlaces(8)).toEqual([4, 2, 1])
    expect(qualifyingPlaces(50)).toEqual([25, 5, 1])
    expect(qualifyingPlaces(5000)).toEqual([2500, 50, 1])
  })

  it('gives the planned places for every N from 1 to 12', () => {
    expect(Array.from({ length: 12 }, (_, i) => qualifyingPlaces(i + 1))).toEqual([
      [],
      [1],
      [1],
      [2, 1],
      [3, 1],
      [3, 1],
      [4, 1],
      [4, 2, 1],
      [5, 3, 1],
      [5, 3, 1],
      [6, 3, 1],
      [6, 3, 1],
    ])
  })

  it('always shrinks, ends with 1 and never plans a place for everyone (N up to 20000)', () => {
    for (let n = 2; n <= 20000; n++) {
      const plan = qualifyingPlaces(n)
      expect(plan[plan.length - 1]).toBe(1)
      let before = n
      for (const p of plan) {
        expect(p).toBeLessThan(before)
        expect(p).toBeGreaterThanOrEqual(1)
        before = p
      }
      expect(plan.length).toBe(n <= 3 ? 1 : n <= 7 ? 2 : 3)
    }
  })

  it('needs at least one viewer', () => {
    expect(() => qualifyingPlaces(0)).toThrow()
    expect(() => newGame(1, [])).toThrow()
  })

  it('computes ceil(sqrt) exactly in integers', () => {
    for (let n = 0; n <= 100_000; n++) {
      const k = ceilSqrt(n)
      expect(k * k).toBeGreaterThanOrEqual(n)
      if (k > 0) expect((k - 1) * (k - 1)).toBeLessThan(n)
    }
    expect(ceilSqrt(2500)).toBe(50)
    expect(ceilSqrt(25)).toBe(5)
  })

  it('caps the places at the number of viewers remaining', () => {
    expect(placesForRound(2, 3)).toBe(2)
    expect(placesForRound(4, 3)).toBe(3)
  })
})

describe('a whole game for every N from 1 to 12 (everybody cuts, all different)', () => {
  for (let n = 1; n <= 12; n++) {
    it(`N = ${n}: follows the plan to the final with the best viewer as Challenger`, () => {
      const viewers = ids(n)
      let state = newGame(7, viewers)
      const plan = qualifyingPlaces(n)
      const advanced: number[] = []
      // Viewer i cuts with deviation 2i + 1: v0000 is always best.
      const dev = (id: string): number => 2 * Number(id.slice(1)) + 1
      while (state.phase === 'qualifying') {
        const before = state.remaining.length
        const step = play(state, dev)
        const r = step.result as QualifyingResult
        expect(r.kind).toBe('qualifying')
        expect(r.replay).toBe(false)
        expect(r.tie).toBeNull()
        expect(r.advancing.length + r.eliminated.length).toBe(before)
        advanced.push(r.advancing.length)
        state = step.state
      }
      expect(advanced).toEqual(plan)
      expect(state.phase).toBe('final')
      expect(state.challenger).toBe('v0000')
      expect(eliminatedViewers(state)).toHaveLength(n - 1)
      const final = play(state, () => 0, 1)
      expect(final.state.phase).toBe('finished')
      expect(final.result.kind).toBe('final')
      if (final.result.kind === 'final') {
        expect(final.result.winner).toBe('challenger')
        expect(final.result.capOn).toBe('host')
      }
    })
  }

  it('goes straight to the final for N = 1', () => {
    const state = newGame(1, ['only'])
    expect(state.phase).toBe('final')
    expect(state.challenger).toBe('only')
    expect(currentRound(state).kind).toBe('final')
  })
})

describe('ranking: ties at the cut line', () => {
  it('advances a whole tied group that does not straddle the line, without a tie record', () => {
    const r = rankRound(
      [
        { id: 'a', cut: cut(1), history: [] },
        { id: 'b', cut: cut(1), history: [] },
        { id: 'c', cut: cut(5), history: [] },
      ],
      2,
      createRng(1),
    )
    expect(r.advancing.sort()).toEqual(['a', 'b'])
    expect(r.tie).toBeNull()
  })

  it('breaks a tie at the line by earlier rounds, without a draw', () => {
    // 8 viewers; round 1 all cut, v0002 better than v0003 there; round 2 they tie for the last spot.
    let state = newGame(11, ids(8))
    const r1: Record<string, number> = { v0000: 1, v0001: 3, v0002: 5, v0003: 7, v0004: 41, v0005: 43, v0006: 45, v0007: 47 }
    state = play(state, (id) => r1[id]).state
    expect(state.remaining).toEqual(['v0000', 'v0001', 'v0002', 'v0003'])
    const r2: Record<string, number> = { v0000: 2, v0001: 9, v0002: 9, v0003: 9 }
    const step = play(state, (id) => r2[id])
    const res = step.result as QualifyingResult
    expect(res.places).toBe(2)
    expect(res.advancing).toEqual(['v0000', 'v0001'])
    expect(res.tie).toMatchObject({ tied: ['v0001', 'v0002', 'v0003'], spots: 1, resolvedBy: 'earlier-rounds', draw: null })
  })

  it('draws at random from the players still tied, from the seeded generator, and records the draw', () => {
    // "6 tied for 2 spots · random draw": 8 viewers, 4 places, two clear winners and six level.
    const devs: Record<string, number> = { v0000: 1, v0001: 2, v0002: 3, v0003: 3, v0004: 3, v0005: 3, v0006: 3, v0007: 3 }
    const winnersBySeed = new Set<string>()
    for (let seed = 1; seed <= 40; seed++) {
      const step = play(newGame(seed, ids(8)), (id) => devs[id])
      const res = step.result as QualifyingResult
      expect(res.tie?.resolvedBy).toBe('random-draw')
      expect(res.tie?.tied).toHaveLength(6)
      expect(res.tie?.spots).toBe(2)
      expect(res.tie?.draw?.candidates).toEqual(['v0002', 'v0003', 'v0004', 'v0005', 'v0006', 'v0007'])
      expect(res.tie?.draw?.spots).toBe(2)
      const winners = res.tie?.draw?.winners ?? []
      expect(winners).toHaveLength(2)
      expect(res.advancing.slice(0, 2)).toEqual(['v0000', 'v0001'])
      expect(res.advancing.slice(2).sort()).toEqual([...winners].sort())
      winnersBySeed.add([...winners].sort().join())
      // Same seed, same cuts: the same draw.
      const again = play(newGame(seed, ids(8)), (id) => devs[id]).result as QualifyingResult
      expect(again.tie?.draw?.winners).toEqual(winners)
    }
    expect(winnersBySeed.size).toBeGreaterThan(5)
  })

  it('uses earlier rounds first and draws only among those still level', () => {
    // 12 viewers, round 2: six remain, three places. v0005 is clear; four tie at the line for the
    // other two places. Earlier rounds put v0001 ahead and v0004 behind; v0002 and v0003 were
    // exactly level, so one place goes to v0001 and the other is drawn between them.
    let state = newGame(5, ids(12))
    const r1: Record<string, number> = { v0000: 1, v0001: 3, v0002: 9, v0003: 9, v0004: 11, v0005: 2 }
    state = play(state, (id) => r1[id] ?? 40 + Number(id.slice(1))).state
    expect([...state.remaining].sort()).toEqual(['v0000', 'v0001', 'v0002', 'v0003', 'v0004', 'v0005'])
    const r2: Record<string, number> = { v0005: 1, v0001: 5, v0002: 5, v0003: 5, v0004: 5, v0000: 30 }
    const res = play(state, (id) => r2[id]).result as QualifyingResult
    expect(res.places).toBe(3)
    expect(res.advancing.slice(0, 2)).toEqual(['v0005', 'v0001'])
    expect(res.tie).toMatchObject({ tied: ['v0001', 'v0002', 'v0003', 'v0004'], spots: 2, resolvedBy: 'random-draw' })
    expect(res.tie?.draw).toMatchObject({ candidates: ['v0002', 'v0003'], spots: 1 })
    expect(res.advancing[2]).toBe(res.tie?.draw?.winners[0])
    expect(res.eliminated).toContain('v0004')
  })

  it('compares earlier rounds exactly (no floating-point drift)', () => {
    // 1/3 + 2/3 = 1/2 + 1/2 exactly: a tie that floats might split.
    const a = [
      { left: 1, right: 2 },
      { left: 1, right: 5 },
    ]
    const b = [
      { left: 1, right: 3 },
      { left: 1, right: 3 },
    ]
    expect(compareHistory(a, b)).toBe(0)
    expect(compareHistory([{ left: 10, right: 12 }], [{ left: 10, right: 13 }])).toBeLessThan(0)
    expect(compareHistory([null], [{ left: 0, right: 9 }])).toBeGreaterThan(0)
  })
})

describe('only confirmed cuts can advance', () => {
  it('8 viewers, exactly 1 confirms: straight to the final with that viewer', () => {
    const state = newGame(3, ids(8))
    const step = play(state, (id) => (id === 'v0005' ? 30 : undefined))
    const res = step.result as QualifyingResult
    expect(res.advancing).toEqual(['v0005'])
    expect(res.eliminated).toHaveLength(7)
    expect(res.missed).toHaveLength(7)
    expect(res.tie).toBeNull()
    expect(res.next).toBe('final')
    expect(res.challenger).toBe('v0005')
    expect(step.state.phase).toBe('final')
    expect(step.state.challenger).toBe('v0005')
    expect(currentRound(step.state).kind).toBe('final')
  })

  it('8 viewers, 3 confirm: all 3 advance from the first round, then 2, then 1', () => {
    let state = newGame(4, ids(8))
    const confirmers: Record<string, number> = { v0001: 40, v0004: 2, v0006: 9 }
    const first = play(state, (id) => confirmers[id])
    const r1 = first.result as QualifyingResult
    expect(r1.places).toBe(4)
    expect(r1.advancing.sort()).toEqual(['v0001', 'v0004', 'v0006'])
    expect(r1.tie).toBeNull()
    state = first.state
    const second = play(state, (id) => confirmers[id])
    const r2 = second.result as QualifyingResult
    expect(r2.places).toBe(2)
    expect(r2.advancing).toEqual(['v0004', 'v0006'])
    const third = play(second.state, (id) => confirmers[id])
    const r3 = third.result as QualifyingResult
    expect(r3.places).toBe(1)
    expect(r3.advancing).toEqual(['v0004'])
    expect(third.state.phase).toBe('final')
    expect([r1, r2, r3].map((r) => r.advancing.length)).toEqual([3, 2, 1])
  })

  it('8 viewers, nobody confirms: nobody advances, nobody is out, the round is replayed on a new cake', () => {
    const state = newGame(9, ids(8))
    const before = currentRound(state)
    const step = play(state, () => undefined, 5)
    const res = step.result as QualifyingResult
    expect(res.replay).toBe(true)
    expect(res.advancing).toEqual([])
    expect(res.eliminated).toEqual([])
    expect(res.hostSaved).toBe(false)
    expect(step.state.remaining).toEqual(state.remaining)
    expect(step.state.stage).toBe(0)
    expect(step.state.hostSaves).toBe(0)
    const again = currentRound(step.state)
    expect(again.replay).toBe(true)
    expect(again.number).toBe(1)
    expect(again.places).toBe(before.places)
    expect(again.cakeSeed).not.toBe(before.cakeSeed)
    // The replay then plays normally.
    const next = play(step.state, (id) => Number(id.slice(1)) + 1)
    expect((next.result as QualifyingResult).wasReplay).toBe(true)
    expect((next.result as QualifyingResult).advancing).toHaveLength(4)
    expect(currentRound(next.state).replay).toBe(false)
  })

  it('never fills a place with a missed cut, also when places outnumber the cuts later on', () => {
    // 8 viewers, everyone cuts in round 1; in round 2 only one of four cuts: the final follows at once.
    let state = newGame(2, ids(8))
    state = play(state, (id) => Number(id.slice(1)) + 1).state
    const step = play(state, (id) => (id === 'v0002' ? 4 : undefined))
    const res = step.result as QualifyingResult
    expect(res.advancing).toEqual(['v0002'])
    expect(step.state.challenger).toBe('v0002')
    expect(step.state.phase).toBe('final')
  })

  it('ranks missed players below every cut and never puts one in a draw', () => {
    const state = newGame(6, ids(6))
    const res = play(state, (id) => (id === 'v0000' ? 500 : id === 'v0001' ? 500 : undefined)).result as QualifyingResult
    expect(res.places).toBe(3)
    expect(res.advancing.sort()).toEqual(['v0000', 'v0001'])
    expect(res.results.filter((r) => r.cut === null).every((r) => r.rank === null && !r.advanced)).toBe(true)
    expect(res.tie).toBeNull()
  })

  it('survives random games for N up to 60 with misses everywhere', () => {
    const rng = createRng(2024)
    for (let game = 0; game < 300; game++) {
      const n = rng.int(1, 60)
      let state = newGame(rng.uint32(), ids(n))
      let rounds = 0
      while (state.phase === 'qualifying') {
        const missRate = rng.int(0, 10) / 10
        const step = play(state, () => (rng.next() < missRate ? undefined : rng.int(0, 6)), rng.next() < 0.3 ? null : rng.int(0, 6))
        const res = step.result as QualifyingResult
        const cutIds = new Set(res.results.filter((r) => r.cut).map((r) => r.id))
        for (const id of res.advancing) expect(cutIds.has(id)).toBe(true)
        if (res.tie?.draw) for (const id of res.tie.draw.candidates) expect(cutIds.has(id)).toBe(true)
        expect(res.advancing.length).toBeLessThanOrEqual(res.places)
        if (!res.replay) expect(res.advancing.length).toBe(Math.min(res.places, cutIds.size))
        expect(step.state.remaining.length).toBeLessThanOrEqual(state.remaining.length)
        state = step.state
        rounds++
        expect(rounds).toBeLessThan(200)
      }
      expect(state.remaining).toHaveLength(1)
    }
  })
})

describe('streamer privilege', () => {
  it('saves the Host only when strictly worse than the last advancing viewer, or missing', () => {
    expect(hostSaved(cut(10), cut(9))).toBe(true)
    expect(hostSaved(cut(9), cut(9))).toBe(false)
    expect(hostSaved(cut(2), cut(9))).toBe(false)
    expect(hostSaved(null, cut(9))).toBe(true)
    expect(hostSaved(null, null)).toBe(false)
  })

  it('compares with the last advancing viewer, not the best', () => {
    const state = newGame(1, ids(4))
    const res = play(state, (id) => [1, 5, 50, 60][Number(id.slice(1))], 7).result as QualifyingResult
    expect(res.advancing).toEqual(['v0000', 'v0001'])
    expect(deviation(res.lastAdvancing as ScoredCut)).toBe(5)
    expect(res.hostSaved).toBe(true)
    expect(res.hostSaves).toBe(1)
  })

  it('counts a Host who misses every round as saved every time, and then loses the final by missing', () => {
    let state = newGame(8, ids(8))
    let saves = 0
    while (state.phase === 'qualifying') {
      const step = play(state, (id) => Number(id.slice(1)) * 3 + 1, null)
      const res = step.result as QualifyingResult
      expect(res.hostSaved).toBe(true)
      saves++
      expect(res.hostSaves).toBe(saves)
      state = step.state
    }
    expect(state.hostSaves).toBe(3)
    const final = play(state, () => 40, null).result
    expect(final).toMatchObject({ kind: 'final', winner: 'challenger', reason: 'host-missed', capOn: 'host', hostSaves: 3 })
  })

  it("does not count the Host's miss in a replayed round as a save", () => {
    const res = play(newGame(1, ids(3)), () => undefined, null).result as QualifyingResult
    expect(res.replay).toBe(true)
    expect(res.hostSaved).toBe(false)
  })
})

describe('the final', () => {
  it('gives the win to the smaller deviation, and the cap to the loser', () => {
    expect(decideFinal(cut(2), cut(5), 0)).toEqual({ winner: 'host', reason: 'closer', capOn: 'challenger' })
    expect(decideFinal(cut(5), cut(2), 0)).toEqual({ winner: 'challenger', reason: 'closer', capOn: 'host' })
    expect(decideFinal(cut(5), cut(2), 3)).toEqual({ winner: 'challenger', reason: 'closer', capOn: 'host' })
    expect(decideFinal(cut(2), cut(5), 3)).toEqual({ winner: 'host', reason: 'closer', capOn: 'challenger' })
  })

  it('gives an exact tie to the Challenger when the Host was saved at least once', () => {
    expect(decideFinal(cut(4), cut(4), 1)).toEqual({ winner: 'challenger', reason: 'tie-after-privilege', capOn: 'host' })
  })

  it('shares an exact tie when the Host was never saved, and nobody wears the cap', () => {
    expect(decideFinal(cut(4), cut(4), 0)).toEqual({ winner: 'shared', reason: 'tie', capOn: null })
    expect(decideFinal(cut(0), cut(0), 0)).toEqual({ winner: 'shared', reason: 'tie', capOn: null })
  })

  it('handles missed cuts: one miss loses, two misses share', () => {
    expect(decideFinal(null, cut(30), 0)).toEqual({ winner: 'challenger', reason: 'host-missed', capOn: 'host' })
    expect(decideFinal(cut(30), null, 2)).toEqual({ winner: 'host', reason: 'challenger-missed', capOn: 'challenger' })
    expect(decideFinal(null, null, 0)).toEqual({ winner: 'shared', reason: 'both-missed', capOn: null })
    expect(decideFinal(null, null, 2)).toEqual({ winner: 'shared', reason: 'both-missed', capOn: null })
  })

  it('compares deviations from pixel counts, not rounded percentages', () => {
    // 499/501 and 501/499 round to 50/50 but differ by 2 pixels each: a tie. 498/502 is worse.
    expect(decideFinal({ left: 499, right: 501 }, { left: 501, right: 499 }, 0).winner).toBe('shared')
    expect(decideFinal({ left: 499, right: 501 }, { left: 498, right: 502 }, 0).winner).toBe('host')
  })

  it('is played through advanceGame on its own cake and finishes the game', () => {
    let state = newGame(1, ['a', 'b'])
    state = play(state, (id) => (id === 'a' ? 3 : 9)).state
    const spec = currentRound(state)
    expect(spec.kind).toBe('final')
    expect(spec.cakeSeed).toBe(cakeSeedFor(1, 1))
    const step = advanceGame(state, { host: cut(3), viewers: { a: cut(3) } })
    expect(step.result).toMatchObject({ kind: 'final', winner: 'shared', reason: 'tie', challenger: 'a' })
    expect(step.state.phase).toBe('finished')
    expect(() => advanceGame(step.state, { host: null, viewers: {} })).toThrow()
  })
})

describe('determinism', () => {
  it('gives the same cakes and the same results for the same seed and cuts', () => {
    const run = (): unknown[] => {
      let state = newGame(77, ids(20))
      const out: unknown[] = []
      while (state.phase !== 'finished') {
        const spec = currentRound(state)
        const step = play(state, (id) => (Number(id.slice(1)) % 4) * 2)
        out.push(spec.cakeSeed, step.result)
        state = step.state
      }
      return out
    }
    expect(run()).toEqual(run())
  })

  it('uses a different cake for every round played', () => {
    const seeds = new Set(Array.from({ length: 50 }, (_, i) => cakeSeedFor(123, i)))
    expect(seeds.size).toBe(50)
  })
})
