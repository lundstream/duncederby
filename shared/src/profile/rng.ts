/**
 * Seeded pseudo-random numbers that give bit-identical results in every JavaScript engine.
 *
 * Only integer operations (Math.imul, shifts) and exactly rounded float operations are used,
 * so a seed produces the same sequence on every phone, browser and server. Never use
 * Math.random, Math.sin or other transcendental functions for anything that must match
 * between players.
 */

export interface Rng {
  /** Next unsigned 32-bit integer. */
  uint32(): number
  /** Float in [0, 1). */
  next(): number
  /** Integer in [min, max], both inclusive. */
  int(min: number, max: number): number
  /** One element of a non-empty array. */
  pick<T>(items: readonly T[]): T
}

/** Turns a string or number into an unsigned 32-bit seed (FNV-1a for strings). */
export function hashSeed(input: string | number): number {
  if (typeof input === 'number') return input >>> 0
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Mulberry32: small, fast and good enough for level generation. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0
  const uint32 = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (t ^ (t >>> 14)) >>> 0
  }
  const next = (): number => uint32() / 4294967296
  const int = (min: number, max: number): number => {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`int(${min}, ${max}) needs integers with min <= max`)
    }
    return min + Math.floor(next() * (max - min + 1))
  }
  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new RangeError('pick() needs a non-empty array')
    return items[int(0, items.length - 1)] as T
  }
  return { uint32, next, int, pick }
}
