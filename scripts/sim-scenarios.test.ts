/**
 * The three cases of addition 1 in the simulation, with 8 viewers over real sockets.
 */
import { describe, expect, it } from 'vitest'
import { runSimulation } from './sim.ts'

const ROUND_MS = 900

describe('simulation scenarios (8 viewers)', () => {
  it('exactly one confirms: that viewer goes straight to the final', async () => {
    const result = await runSimulation({ n: 8, roundMs: ROUND_MS, scenario: 'one-confirms', quiet: true })
    expect(result.problems).toEqual([])
    expect(result.rounds.map((r) => [r.kind, r.cuts, r.advancing])).toEqual([
      ['qualifying', 1, 1],
      ['final', 1, 0],
    ])
  }, 90_000)

  it('three confirm: all three advance, then 2, then 1', async () => {
    const result = await runSimulation({ n: 8, roundMs: ROUND_MS, scenario: 'three-confirm', quiet: true })
    expect(result.problems).toEqual([])
    const q = result.rounds.filter((r) => r.kind === 'qualifying')
    expect(q.map((r) => r.advancing)).toEqual([3, 2, 1])
    expect(q[0]?.tie).toBe('')
    expect(result.rounds.at(-1)?.kind).toBe('final')
  }, 90_000)

  it('nobody confirms: the round is replayed on a new cake, nobody out', async () => {
    const result = await runSimulation({ n: 8, roundMs: ROUND_MS, scenario: 'nobody-confirms', quiet: true })
    expect(result.problems).toEqual([])
    const [first, second] = result.rounds
    expect(first).toMatchObject({ replay: true, cuts: 0, advancing: 0, eliminated: 0, number: 1 })
    expect(second).toMatchObject({ replay: false, number: 1, advancing: 4 })
    expect(result.rounds.at(-1)?.kind).toBe('final')
  }, 90_000)
})
