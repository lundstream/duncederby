/** When the Party TV is painted and when it stays on the pixel stage. */
import { describe, expect, it } from 'vitest'
import type { Phase, StageSnapshot } from '@duncederby/shared/protocol.ts'
import { LookLatch, pixelForced, sceneEligible, sceneKey } from './look.ts'

const optsIn = (id: string): boolean => id === 'painted-game'

function snap(phase: Phase, game: string | null, o: { playlist?: string[]; played?: number; format?: 'points' | 'elimination' } = {}): StageSnapshot {
  const round = game ? { game, played: o.played ?? 0 } : null
  return {
    phase,
    format: o.format ?? 'points',
    playlist: o.playlist ?? ['painted-game', 'plain-game'],
    game: game ? { id: 'g1', round, points: { reveal: phase === 'revealed' ? { game } : null } } : null,
  } as unknown as StageSnapshot
}

describe('which scenes may be painted', () => {
  it("follows the round's own game, never the playlist", () => {
    expect(sceneEligible(snap('round-open', 'painted-game'), optsIn)).toBe(true)
    expect(sceneEligible(snap('revealed', 'painted-game'), optsIn)).toBe(true)
    expect(sceneEligible(snap('round-open', 'plain-game'), optsIn)).toBe(false)
    expect(sceneEligible(snap('revealed', 'plain-game'), optsIn)).toBe(false)
  })

  it('paints the lobby and the end only when every playlist entry opts in', () => {
    const only = { playlist: ['painted-game', 'painted-game'] }
    expect(sceneEligible(snap('lobby', null, only), optsIn)).toBe(true)
    expect(sceneEligible(snap('finished', 'painted-game', only), optsIn)).toBe(true)
    expect(sceneEligible(snap('lobby', null), optsIn)).toBe(false)
    expect(sceneEligible(snap('finished', 'painted-game'), optsIn)).toBe(false)
  })

  it('never paints the Elimination format', () => {
    expect(sceneEligible(snap('round-open', 'painted-game', { format: 'elimination' }), optsIn)).toBe(false)
  })

  it('reads the pixel override from the address', () => {
    expect(pixelForced('?look=pixel')).toBe(true)
    expect(pixelForced('?palette=chalkboard&look=pixel')).toBe(true)
    expect(pixelForced('')).toBe(false)
    expect(pixelForced('?look=painted')).toBe(false)
  })
})

describe('the look through a match', () => {
  const at = (latch: LookLatch, s: StageSnapshot, ready: boolean) => latch.next({ key: sceneKey(s), phase: s.phase, eligible: sceneEligible(s, optsIn), ready })

  it('waits for a safe boundary when the art arrives late', () => {
    const latch = new LookLatch()
    expect(at(latch, snap('round-open', 'painted-game'), false)).toBe('pixel')
    // Ready while players aim: the round stays as it is.
    expect(at(latch, snap('round-open', 'painted-game'), true)).toBe('pixel')
    expect(at(latch, snap('round-closed', 'painted-game'), true)).toBe('painted')
    expect(at(latch, snap('revealed', 'painted-game'), true)).toBe('painted')
  })

  it('never switches in the middle of a reveal, and upgrades a lobby and a closed round at once', () => {
    const reveal = new LookLatch()
    expect(at(reveal, snap('revealed', 'painted-game'), false)).toBe('pixel')
    expect(at(reveal, snap('revealed', 'painted-game'), true)).toBe('pixel')
    expect(at(reveal, snap('round-open', 'painted-game', { played: 1 }), true)).toBe('painted')
    const closed = new LookLatch()
    expect(at(closed, snap('round-closed', 'painted-game'), false)).toBe('pixel')
    expect(at(closed, snap('round-closed', 'painted-game'), true)).toBe('painted')
  })

  it('lets a TV that was loaded again in a reveal show the painted standings once the sequence is over', () => {
    const latch = new LookLatch()
    const s = snap('revealed', 'painted-game')
    const scene = { key: sceneKey(s), phase: s.phase, eligible: true }
    expect(latch.next({ ...scene, ready: false, settled: false })).toBe('pixel')
    expect(latch.next({ ...scene, ready: true, settled: false })).toBe('pixel')
    expect(latch.next({ ...scene, ready: true, settled: true })).toBe('painted')
  })

  it('goes back to the pixel stage for another game, in both directions', () => {
    const latch = new LookLatch()
    expect(at(latch, snap('round-open', 'painted-game', { played: 0 }), true)).toBe('painted')
    expect(at(latch, snap('revealed', 'painted-game', { played: 0 }), true)).toBe('painted')
    expect(at(latch, snap('round-open', 'plain-game', { played: 1 }), true)).toBe('pixel')
    expect(at(latch, snap('round-closed', 'plain-game', { played: 1 }), true)).toBe('pixel')
    expect(at(latch, snap('round-open', 'painted-game', { played: 2 }), true)).toBe('painted')
  })

  it('stays on the pixel stage when the art never loads', () => {
    const latch = new LookLatch()
    for (const p of ['lobby', 'round-open', 'round-closed', 'revealed', 'finished'] as const) expect(at(latch, snap(p, 'painted-game'), false)).toBe('pixel')
  })
})
