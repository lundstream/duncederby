/** The reveal's age: seeks, never restarts, never runs backwards, and starts anew for another reveal. */
import { describe, expect, it } from 'vitest'
import type { StageSnapshot } from '@duncederby/shared/protocol.ts'
import { RevealClock } from './reveal-clock.ts'

const snap = (age: number | null, o: { game?: string; played?: number; phase?: string } = {}) =>
  ({ phase: o.phase ?? 'revealed', game: { id: o.game ?? 'g1', round: { played: o.played ?? 0 }, revealAgeMs: age } }) as unknown as StageSnapshot

describe('the reveal clock', () => {
  it('counts on from the age in the snapshot', () => {
    const c = new RevealClock()
    c.read(snap(300), 10_000)
    expect(c.age(10_000)).toBe(300)
    expect(c.age(11_000)).toBe(1300)
  })

  it('does not restart or run backwards when the same reveal is sent again', () => {
    const c = new RevealClock()
    c.read(snap(0), 10_000)
    // This one took 150 ms longer to arrive: on its own it would set the age back.
    c.read(snap(2000), 12_150)
    expect(c.age(12_150)).toBe(2150)
    // This one was faster than the first: the age moves forwards to it.
    c.read(snap(3080), 13_000)
    expect(c.age(13_000)).toBe(3080)
  })

  it('catches up after a pause of any length', () => {
    const c = new RevealClock()
    c.read(snap(400), 10_000)
    expect(c.age(70_000)).toBe(60_400)
    // The page clock stood still while the machine slept; the snapshot after the reconnect tells.
    c.read(snap(90_000), 71_000)
    expect(c.age(71_000)).toBe(90_000)
  })

  it('starts its own count for another round, the end and another session', () => {
    const c = new RevealClock()
    c.read(snap(5000), 10_000)
    c.read(snap(0, { played: 1 }), 20_000)
    expect(c.age(20_000)).toBe(0)
    c.read(snap(9000, { played: 1 }), 29_000)
    c.read(snap(10, { played: 1, phase: 'finished' }), 30_000)
    expect(c.age(30_000)).toBe(10)
    c.read(snap(20, { game: 'g2' }), 40_000)
    expect(c.age(40_000)).toBe(20)
  })

  it('keeps its count through snapshots without a reveal', () => {
    const c = new RevealClock()
    c.read(snap(100), 1000)
    c.read(snap(null), 1500)
    expect(c.age(2000)).toBe(1100)
  })
})
