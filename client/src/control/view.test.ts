import type { ControlSnapshot, Phase, PublicGame, PublicReveal, PublicRound } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { controlAction, controlCounts, controlStatus, padScreen } from './view.ts'

function round(o: Partial<PublicRound> = {}): PublicRound {
  return {
    played: 0,
    kind: 'qualifying',
    number: 1,
    replay: false,
    lastPlanned: false,
    places: 4,
    cakeSeed: 1,
    durationMs: 15000,
    endsInMs: 9000,
    open: true,
    cutCount: 3,
    playerCount: 9,
    hostCut: false,
    ...o,
  }
}

function reveal(o: Partial<PublicReveal> = {}): PublicReveal {
  return {
    played: 0,
    number: 1,
    cakeSeed: 1,
    replay: false,
    places: 4,
    players: 8,
    cutCount: 8,
    missedCount: 0,
    advancing: 4,
    eliminated: 4,
    host: null,
    hostSaved: false,
    hostSaves: 0,
    lastAdvancing: null,
    best: null,
    lines: null,
    spread: [],
    tie: null,
    next: 'qualifying',
    remaining: 4,
    ...o,
  }
}

function snap(phase: Phase, game: Partial<PublicGame> | null = {}): ControlSnapshot {
  return {
    room: 'BCDF',
    mode: 'rehearsal',
    phase,
    viewersJoined: 8,
    botsJoined: 7,
    lateViewers: 0,
    yourCut: null,
    controllers: 1,
    game:
      game === null
        ? null
        : {
            id: 'g1',
            n: 8,
            bots: 7,
            plan: [4, 2, 1],
            remaining: 8,
            hostSaves: 0,
            rematch: false,
            round: round(),
            reveal: null,
            final: null,
            revealAgeMs: null,
            ...game,
          },
  }
}

describe('the control page', () => {
  it('offers one action per phase: start, reveal (space), next (space), play again', () => {
    expect(controlAction(snap('lobby', null))).toEqual({ kind: 'start', label: 'Start', key: 'Enter' })
    expect(controlAction(snap('round-open'))).toBeNull()
    expect(controlAction(snap('round-closed'))).toEqual({ kind: 'reveal', label: 'Reveal', key: 'Space' })
    expect(controlAction(snap('final-closed'))?.kind).toBe('reveal')
    expect(controlAction(snap('revealed', { reveal: reveal() }))).toEqual({ kind: 'next', label: 'Next round', key: 'Space' })
    expect(controlAction(snap('revealed', { reveal: reveal({ next: 'final' }) }))?.label).toBe('Final')
    expect(controlAction(snap('revealed', { reveal: reveal({ replay: true }) }))?.label).toBe('New cake')
    expect(controlAction(snap('finished'))).toEqual({ kind: 'play-again', label: 'Play again', key: 'Enter' })
  })

  it('says only that the cuts are in before the reveal', () => {
    const closed = controlStatus(snap('round-closed', { round: round({ open: false, endsInMs: 0 }) }), 0, 9)
    expect(closed).toBe('Round 1: the cuts are in. Reveal when you are ready.')
    expect(controlStatus(snap('round-open'), 8200, 4)).toBe('Round 1 is open · 9 s · 4 of 9 cut')
  })

  it('counts viewers and test bots', () => {
    expect(controlCounts(snap('lobby', null), 8, 7)).toBe('Connected: 8 viewers · 7 test bots.')
    expect(controlCounts(snap('round-open'), 8, 7)).toBe('Connected: 8 viewers · 7 test bots. This game: 8 viewers · 7 test bots.')
  })

  it("gives the Host's cut a confirm step and stops at the visible zero", () => {
    const s = snap('round-open')
    expect(padScreen(s, { cut: 'none', aimed: false, timeUp: false })).toEqual({ headline: 'Drag to aim', interactive: true, confirm: false })
    expect(padScreen(s, { cut: 'none', aimed: true, timeUp: false })).toEqual({ headline: 'Tap Confirm', interactive: true, confirm: true })
    expect(padScreen(s, { cut: 'none', aimed: true, timeUp: true })).toEqual({ headline: 'Time is up', interactive: false, confirm: false })
    expect(padScreen(s, { cut: 'sending', aimed: true, timeUp: false })?.headline).toBe('Sending your cut')
    expect(padScreen(s, { cut: 'locked', aimed: false, timeUp: false })?.headline).toBe('Cut locked')
    expect(padScreen(snap('round-closed', { round: round({ open: false }) }), { cut: 'none', aimed: false, timeUp: false })).toBeNull()
  })
})
