/**
 * The desk: every seed gives a desk inside the limits, the same desk every time, and a position that is
 * exactly what an independent calculation in BigInt gives, for every millisecond.
 */
import { describe, expect, it } from 'vitest'
import { bestStop, type Desk, firstMsAt, generateDesk, LIMITS, MAX_PRESS_MS, plainDesk, positionAt, stopAt } from './desk.ts'

/** The position in whole mm with BigInt alone: the reference the game's arithmetic must match. */
function reference(d: Desk, t: number): number {
  const T = BigInt(t)
  const part = (speed: number, accel: number, ms: bigint): bigint => 2000n * BigInt(speed) * ms + BigInt(accel) * ms * ms
  const c = d.change
  const n = !c || t <= c.atMs ? part(d.speed, d.accel, T) : part(d.speed, d.accel, BigInt(c.atMs)) + part(c.speed, c.accel, T - BigInt(c.atMs))
  return Number(n / 2_000_000n)
}

const SEEDS = Array.from({ length: 3000 }, (_, i) => i + 1)

describe('the desk of a seed', () => {
  it('is inside every limit, for thousands of seeds', () => {
    let withChange = 0
    for (const seed of SEEDS) {
      const d = generateDesk(seed)
      expect(d.lengthMm).toBeGreaterThanOrEqual(LIMITS.minLength)
      expect(d.lengthMm).toBeLessThanOrEqual(LIMITS.maxLength)
      const hidden = d.lengthMm - d.booksMm
      // Between a quarter and a third of the way, exactly.
      expect(4 * hidden).toBeGreaterThanOrEqual(d.lengthMm)
      expect(3 * hidden).toBeLessThanOrEqual(d.lengthMm)
      expect(d.edgeMs).toBeGreaterThanOrEqual(LIMITS.minRollMs)
      expect(d.edgeMs).toBeLessThanOrEqual(LIMITS.maxRollMs)
      expect(d.speed).toBeGreaterThan(0)
      expect(d.accel).toBeGreaterThan(0)
      if (d.change) {
        withChange++
        // The change is seen: before the books, and with time to watch the new pace.
        expect(d.change.atMm).toBeLessThan(d.booksMm)
        expect(d.booksMs - d.change.atMs).toBeGreaterThanOrEqual(900)
        expect(d.change.accel).toBeGreaterThan(0)
        // A visible change: at least a fifth faster or slower than it was going.
        const before = d.speed + (d.accel * d.change.atMs) / 1000
        expect(Math.abs(d.change.speed - before) / before).toBeGreaterThan(0.2)
      }
      // The recorded moments are the real ones.
      expect(positionAt(d, d.edgeMs)).toBeGreaterThan(d.lengthMm)
      expect(positionAt(d, d.edgeMs - 1)).toBeLessThanOrEqual(d.lengthMm)
      expect(positionAt(d, d.booksMs)).toBeGreaterThanOrEqual(d.booksMm)
      expect(positionAt(d, d.booksMs - 1)).toBeLessThan(d.booksMm)
    }
    // Some desks change pace and some do not.
    expect(withChange).toBeGreaterThan(SEEDS.length * 0.3)
    expect(withChange).toBeLessThan(SEEDS.length * 0.7)
  })

  it('is the same every time, and differs between seeds', () => {
    expect(generateDesk(42)).toEqual(generateDesk(42))
    const lengths = new Set(SEEDS.slice(0, 200).map((s) => generateDesk(s).lengthMm))
    expect(lengths.size).toBeGreaterThan(150)
  })

  it('gives exactly the BigInt position for every millisecond of a sample of desks', () => {
    for (const seed of [1, 2, 3, 7, 99, 1234, 98765, 4_000_000_000]) {
      const d = generateDesk(seed)
      let last = -1
      for (let t = 0; t <= d.edgeMs + 2500; t++) {
        const p = positionAt(d, t)
        expect(p).toBe(reference(d, t))
        // Never backwards.
        expect(p).toBeGreaterThanOrEqual(last)
        last = p
      }
      for (const t of [MAX_PRESS_MS, 33_333, 59_999]) expect(positionAt(d, t)).toBe(reference(d, t))
    }
  })

  it('finds the first millisecond at a distance, and the best stop on the desk', () => {
    const d = generateDesk(11)
    const at = firstMsAt(d, 500) as number
    expect(positionAt(d, at)).toBeGreaterThanOrEqual(500)
    expect(positionAt(d, at - 1)).toBeLessThan(500)
    const b = bestStop(d)
    expect(b.fell).toBe(false)
    expect(b.elapsedMs).toBe(d.edgeMs - 1)
    expect(stopAt(d, d.edgeMs).fell).toBe(true)
    // The best stop is within one millisecond's travel of the edge.
    expect(b.distanceMm).toBeLessThanOrEqual(positionAt(d, d.edgeMs) - positionAt(d, d.edgeMs - 1))
  })

  it('tells a stop on the desk from a fall at one millimetre past the edge', () => {
    const d = generateDesk(5)
    const onEdge = { ...d }
    const at = firstMsAt(onEdge, d.lengthMm) as number
    expect(stopAt(d, at)).toMatchObject({ fell: positionAt(d, at) > d.lengthMm })
    expect(stopAt(d, 0)).toEqual({ positionMm: 0, fell: false, distanceMm: d.lengthMm })
    const late = stopAt(d, d.edgeMs + 100)
    expect(late.fell).toBe(true)
    expect(late.distanceMm).toBe(late.positionMm - d.lengthMm)
  })

  it('refuses a time that is not a whole number of ms from 0', () => {
    const d = generateDesk(5)
    expect(() => positionAt(d, -1)).toThrow()
    expect(() => positionAt(d, 1.5)).toThrow()
  })

  it('has a plain desk inside the limits for a seed whose draws would all miss', () => {
    const p = plainDesk(9)
    expect(p.edgeMs).toBeGreaterThanOrEqual(LIMITS.minRollMs)
    expect(p.edgeMs).toBeLessThanOrEqual(LIMITS.maxRollMs)
    expect(positionAt(p, p.edgeMs)).toBeGreaterThan(p.lengthMm)
    expect(positionAt(p, p.edgeMs - 1)).toBeLessThanOrEqual(p.lengthMm)
    expect(4 * (p.lengthMm - p.booksMm)).toBeGreaterThanOrEqual(p.lengthMm)
  })
})
