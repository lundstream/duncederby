import { describe, expect, it } from 'vitest'
import { createRng, hashSeed } from './rng.ts'

describe('rng', () => {
  it('gives the same sequence for the same seed', () => {
    const a = createRng(1234)
    const b = createRng(1234)
    for (let i = 0; i < 100; i++) expect(a.uint32()).toBe(b.uint32())
  })

  it('pins the first values so a change to the algorithm is noticed', () => {
    // Every player derives the same cake from a seed, so this sequence is part of the game's contract.
    // 2693262067 / 2^32 = 0.6270739405881613, the published Mulberry32 reference value for seed 1.
    const rng = createRng(1)
    expect([rng.uint32(), rng.uint32(), rng.uint32()]).toEqual([2693262067, 11749833, 2265367787])
  })

  it('keeps int() inside its inclusive bounds', () => {
    const rng = createRng(99)
    const seen = new Set<number>()
    for (let i = 0; i < 2000; i++) {
      const v = rng.int(-2, 3)
      expect(v).toBeGreaterThanOrEqual(-2)
      expect(v).toBeLessThanOrEqual(3)
      seen.add(v)
    }
    expect(seen.size).toBe(6)
  })

  it('hashes strings to stable unsigned seeds', () => {
    expect(hashSeed('half-baked')).toBe(hashSeed('half-baked'))
    expect(hashSeed('a')).not.toBe(hashSeed('b'))
    expect(hashSeed(-1)).toBe(4294967295)
  })
})
