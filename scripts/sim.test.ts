/**
 * The simulation for the small sizes, over real sockets against a real server. Larger sizes
 * (50, 1000) are run by hand with `npm run sim -- N`; see docs/verification.md.
 */
import { describe, expect, it } from 'vitest'
import { qualifyingPlaces } from '../shared/src/rules/places.ts'
import { runSimulation } from './sim.ts'

const ROUND_MS = 900

describe('simulation', () => {
  it.each([1, 2, 3, 7, 8])(
    'plays a whole game with %i simulated viewers and finds no problem',
    async (n) => {
      const result = await runSimulation({ n, roundMs: ROUND_MS, seed: 100 + n, quiet: true })
      expect(result.problems).toEqual([])
      expect(result.finals).toHaveLength(1)
      const qualifying = result.rounds.filter((r) => r.kind === 'qualifying' && !r.replay)
      // Never more qualifying rounds than planned, and each one within its places.
      expect(qualifying.length).toBeLessThanOrEqual(qualifyingPlaces(n).length)
      for (const r of qualifying) expect(r.advancing).toBeLessThanOrEqual(r.places)
      expect(result.stats[0]?.n).toBe(n)
    },
    90_000,
  )
})
