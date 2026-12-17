import type { ControlSnapshot, Phase, PublicGame, PublicReveal, PublicRound } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { text as HB } from '../../../games/half-baked/words.ts'
import { controlAction, controlCounts, controlStatus, inputOpen } from './view.ts'

function round(o: Partial<PublicRound> = {}): PublicRound {
  return {
    played: 0,
    kind: 'qualifying',
    number: 1,
    replay: false,
    lastPlanned: false,
    places: 4,
    game: 'half-baked',
    seed: 1,
    task: { cakeSeed: 1 },
    durationMs: 15000,
    endsInMs: 9000,
    open: true,
    lockedCount: 3,
    playerCount: 9,
    hostLocked: false,
    checkpointsMs: [],
    progress: null,
    ...o,
  }
}

function reveal(o: Partial<PublicReveal> = {}): PublicReveal {
  return {
    played: 0,
    number: 1,
    game: 'half-baked',
    seed: 1,
    task: { cakeSeed: 1 },
    replay: false,
    places: 4,
    players: 8,
    entries: 8,
    missedCount: 0,
    advancing: 4,
    eliminated: 4,
    host: null,
    hostSaved: false,
    hostSaves: 0,
    lastAdvancing: null,
    best: null,
    lines: null,
    show: { optimum: { position: 40, left: 10, right: 10 }, spread: [] },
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
    preset: 'stream',
    format: 'elimination',
    playlist: ['half-baked'],
    names: null,
    phase,
    viewersJoined: 8,
    botsJoined: 7,
    lateViewers: 0,
    yours: null,
    hostPlays: true,
    mine: null,
    next: 'half-baked',
    controllers: 1,
    trial: false,
    party: null,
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
            format: 'elimination',
            points: null,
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
    expect(controlAction(snap('revealed', { reveal: reveal({ replay: true }) }), HB)?.label).toBe('New cake')
    expect(controlAction(snap('finished'))).toEqual({ kind: 'play-again', label: 'Play again', key: 'Enter' })
  })

  it('says only that the cuts are in before the reveal', () => {
    const closed = controlStatus(snap('round-closed', { round: round({ open: false, endsInMs: 0 }) }), 0, 9, HB)
    expect(closed).toBe('Round 1: the cuts are in. Reveal when you are ready.')
    expect(controlStatus(snap('round-open'), 8200, 4, HB)).toBe('Round 1 is open · 9 s · 4 of 9 cut')
  })

  it('counts viewers and test bots', () => {
    expect(controlCounts(snap('lobby', null), 8, 7)).toBe('Connected: 8 viewers · 7 test bots.')
    expect(controlCounts(snap('round-open'), 8, 7)).toBe('Connected: 8 viewers · 7 test bots. This game: 8 viewers · 7 test bots.')
  })

  it('counts players in a Party room, and says whom the count leaves out', () => {
    const party = (phase: ControlSnapshot['phase'], hostPlays: boolean, roster: number, o: Partial<ControlSnapshot> = {}): ControlSnapshot => {
      const points = { rounds: 3, reveal: null, end: null, standings: Array.from({ length: roster }, (_, i) => ({ label: `P${i}`, total: '0', place: 1 })) }
      const base = snap(phase, phase === 'lobby' ? null : { points, n: hostPlays ? roster - 1 : roster, bots: 0, format: 'points' })
      return { ...base, preset: 'party', format: 'points', hostPlays, ...o }
    }
    // The organizer does not play: the phones are all the players there are.
    expect(controlCounts(party('lobby', false, 0), 8, 0)).toBe('Connected: 8 players.')
    expect(controlCounts(party('round-open', false, 8), 8, 0)).toBe('Connected: 8 players. This game: 8 players.')
    expect(controlCounts(party('lobby', false, 0), 1, 0)).toBe('Connected: 1 player.')
    // The organizer plays: the live count never holds them, the released roster does.
    expect(controlCounts(party('lobby', true, 0), 7, 2)).toBe('Connected: 7 other players · 2 test bots.')
    expect(controlCounts(party('round-open', true, 8), 7, 0)).toBe('Connected: 7 other players. This game: 8 players, you included.')
    expect(controlCounts(party('revealed', true, 2, { lateViewers: 1 }), 2, 0)).toBe(
      'Connected: 2 other players. This game: 2 players, you included. 1 joined late and plays next game.',
    )
  })

  // The pad's own steps (confirm, the visible zero) are the game's: games/half-baked/phone-view.test.ts.
  it("shows the Host's input only while a round is open", () => {
    expect(inputOpen(snap('round-open'))).toBe(true)
    expect(inputOpen(snap('final-open', { round: round({ kind: 'final' }) }))).toBe(true)
    expect(inputOpen(snap('round-closed', { round: round({ open: false }) }))).toBe(false)
    expect(inputOpen(snap('lobby', null))).toBe(false)
  })
})

describe("a game's countdown on the controls", () => {
  it('shows the seconds for every game as before, and none for a game that hides its countdown', async () => {
    const games = await Promise.all(
      ['half-baked', 'judge-rule', 'think-alike', 'hold-my-chalk'].map(async (id) => {
        const { facts } = (await import(`../../../games/${id}/game.ts`)) as { facts: import('@duncederby/shared/game/contract.ts').GameFacts }
        const { words } = (await import(`../../../games/${id}/words.ts`)) as { words: import('../kit/contract.ts').GameWords }
        return { id, game: { facts, words } }
      }),
    )
    for (const { id, game } of games) {
      const line = controlStatus(snap('round-open'), 8200, 4, game)
      if (id === 'hold-my-chalk') expect(line).toBe(`Round 1 is open · 4 of 9 ${game.words.entered}`)
      else expect([id, line]).toEqual([id, `Round 1 is open · 9 s · 4 of 9 ${game.words.entered}`])
    }
  })
})
