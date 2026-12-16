/** When the Party TV is painted and when it stays on the pixel stage. */
import { describe, expect, it } from 'vitest'
import type { Phase, StageSnapshot } from '@duncederby/shared/protocol.ts'
import { LOAD_WAIT_MS, LookLatch, pixelForced, sceneEligible, sceneKey } from './look.ts'

/** A game whose browser part has not arrived cannot say whether it opts in. */
const optsIn = (id: string): boolean | null => (id === 'unknown-game' ? null : id === 'painted-game')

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

  it('does not know before the game has said so, unless another game already rules it out', () => {
    expect(sceneEligible(snap('revealed', 'unknown-game'), optsIn)).toBeNull()
    expect(sceneEligible(snap('lobby', null, { playlist: ['painted-game', 'unknown-game'] }), optsIn)).toBeNull()
    expect(sceneEligible(snap('lobby', null, { playlist: ['plain-game', 'unknown-game'] }), optsIn)).toBe(false)
    expect(sceneEligible(snap('revealed', 'unknown-game', { format: 'elimination' }), optsIn)).toBe(false)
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
  const at = (latch: LookLatch, s: StageSnapshot, ready: boolean, o: { failed?: boolean; now?: number } = {}) =>
    latch.next({ key: sceneKey(s), phase: s.phase, eligible: sceneEligible(s, optsIn), ready, failed: o.failed ?? false }, o.now ?? 0)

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
    expect(at(reveal, snap('round-closed', 'painted-game'), false)).toBe('pixel')
    expect(at(reveal, snap('revealed', 'painted-game'), false)).toBe('pixel')
    expect(at(reveal, snap('revealed', 'painted-game'), true)).toBe('pixel')
    expect(at(reveal, snap('round-open', 'painted-game', { played: 1 }), true)).toBe('painted')
    const closed = new LookLatch()
    expect(at(closed, snap('round-closed', 'painted-game'), false)).toBe('pixel')
    expect(at(closed, snap('round-closed', 'painted-game'), true)).toBe('painted')
  })

  it('waits with a neutral picture when the page comes to a released result, and then paints it', () => {
    for (const phase of ['revealed', 'finished'] as const) {
      const latch = new LookLatch()
      const only = { playlist: ['painted-game'] }
      expect(at(latch, snap(phase, 'painted-game', only), false, { now: 100 })).toBe('loading')
      expect(at(latch, snap(phase, 'painted-game', only), false, { now: 100 + LOAD_WAIT_MS - 1 })).toBe('loading')
      expect(at(latch, snap(phase, 'painted-game', only), true, { now: 100 + LOAD_WAIT_MS - 1 })).toBe('painted')
      expect(latch.cameLate).toBe(true)
    }
    const ready = new LookLatch()
    expect(at(ready, snap('revealed', 'painted-game'), true)).toBe('painted')
    expect(ready.cameLate).toBe(true)
  })

  it('gives up on a failure or at the bound, and then keeps the pixel stage for the whole reveal', () => {
    const late = new LookLatch()
    const s = snap('revealed', 'painted-game')
    expect(at(late, s, false)).toBe('loading')
    expect(late.expired(LOAD_WAIT_MS - 1)).toBe(false)
    expect(late.expired(LOAD_WAIT_MS)).toBe(true)
    expect(at(late, s, true, { now: LOAD_WAIT_MS })).toBe('pixel')
    expect(at(late, s, true, { now: 10 * LOAD_WAIT_MS })).toBe('pixel')
    expect(at(late, snap('round-open', 'painted-game', { played: 1 }), true)).toBe('painted')
    const failed = new LookLatch()
    expect(at(failed, s, false)).toBe('loading')
    expect(at(failed, s, false, { failed: true })).toBe('pixel')
    expect(at(new LookLatch(), s, false, { failed: true })).toBe('pixel')
  })

  it('does not wait for a game that does not opt in, only for one that has not said yet', () => {
    expect(at(new LookLatch(), snap('revealed', 'plain-game'), false)).toBe('pixel')
    const latch = new LookLatch()
    const s = snap('revealed', 'unknown-game')
    expect(at(latch, s, false)).toBe('loading')
    expect(latch.next({ key: sceneKey(s), phase: s.phase, eligible: false, ready: false, failed: false }, 50)).toBe('pixel')
  })

  it('plays the reveal on a page that was there before it, and on the next round of one that was not', () => {
    const there = new LookLatch()
    at(there, snap('round-closed', 'painted-game'), true)
    expect(at(there, snap('revealed', 'painted-game'), true)).toBe('painted')
    expect(there.cameLate).toBe(false)
    const late = new LookLatch()
    at(late, snap('revealed', 'painted-game'), true)
    at(late, snap('round-open', 'painted-game', { played: 1 }), true)
    expect(at(late, snap('revealed', 'painted-game', { played: 1 }), true)).toBe('painted')
    expect(late.cameLate).toBe(false)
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
    // A page that was there from the lobby on.
    for (const p of ['lobby', 'round-open', 'round-closed', 'revealed', 'finished'] as const) expect(at(latch, snap(p, 'painted-game'), false)).toBe('pixel')
  })
})
