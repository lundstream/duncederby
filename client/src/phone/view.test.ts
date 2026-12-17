import type { FinalView, GameView, RevealView, RoundView, Snapshot } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
// The fixture game: Half Baked's words and entry text (fixtures may name games).
import { text as HB } from '../../../games/half-baked/words.ts'
import { LATE_HEADLINE, type PhoneLocal, phoneScreen, roundIntro } from './view.ts'

const local = (o: Partial<PhoneLocal> = {}): PhoneLocal => ({ status: 'online', error: null, ...o })
const screenOf = (s: Snapshot | null, l: PhoneLocal = local()) => phoneScreen(s, l, HB)

function round(o: Partial<RoundView> = {}): RoundView {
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
    lockedCount: 0,
    playerCount: 9,
    youPlay: true,
    yours: null,
    mine: null,
    hostLocked: false,
    checkpointsMs: [],
    progress: null,
    ...o,
  }
}

function reveal(o: Partial<RevealView> = {}): RevealView {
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
    host: { position: 40, left: 2000, right: 2200 },
    hostSaved: false,
    hostSaves: 0,
    lastAdvancing: { position: 41, left: 2050, right: 2150 },
    best: { position: 42, left: 2099, right: 2101 },
    lines: null,
    show: { optimum: { position: 42, left: 2099, right: 2101 }, spread: [] },
    tie: null,
    next: 'qualifying',
    remaining: 4,
    you: null,
    ...o,
  }
}

function snap(phase: Snapshot['phase'], status: Snapshot['you']['status'], game: Partial<GameView> | null = {}): Snapshot {
  return {
    room: 'BCDF',
    phase,
    you: { id: 'p1', label: 'Lurker #1', status, lastResult: null },
    viewersJoined: 8,
    botsJoined: 0,
    lateViewers: 0,
    next: 'half-baked',
    preset: 'stream',
    format: 'elimination',
    playlist: ['half-baked'],
    party: null,
    game:
      game === null
        ? null
        : {
            id: 'g1',
            n: 8,
            bots: 0,
            plan: [4, 2, 1],
            remaining: 8,
            hostSaves: 0,
            round: round(),
            reveal: null,
            final: null,
            rematch: false,
            format: 'elimination',
            points: null,
            ...game,
          },
  }
}

const head = (s: ReturnType<typeof phoneScreen>): string => s.headline.join(' ')

describe('phone screens: the largest text says what to do or what happened', () => {
  it('says you are in while waiting in the lobby', () => {
    expect(head(screenOf(snap('lobby', 'waiting', null)))).toBe("You're in")
  })

  it("hands the screen to the game's input while the player's round is open", () => {
    const s = screenOf(snap('round-open', 'playing'))
    expect(s.scene).toEqual({ kind: 'input' })
    // The format's intro line for the input: the round and what is at stake, or the game's replay words.
    expect(roundIntro(round(), HB)).toBe('Round 1: 4 advance')
    expect(roundIntro(round({ replay: true }), HB)).toBe('Nobody cut. New cake.')
    expect(roundIntro(round({ kind: 'final' }), HB)).toBe('Final: you vs the Host')
  })

  it('tells the advancing and the eliminated what happened, and never shows a missed cut as zero', () => {
    const adv = snap('revealed', 'playing', {
      reveal: reveal({ you: { entry: { position: 42, left: 2099, right: 2101 }, rank: 1, advanced: true, drawn: null } }),
    })
    expect(head(screenOf(adv))).toBe('You advance')
    const out = snap('revealed', 'out', { reveal: reveal({ you: { entry: null, rank: null, advanced: false, drawn: null } }) })
    const outScreen = screenOf(out)
    expect(head(outScreen)).toBe('You are out')
    expect(outScreen.lines[0]).toBe('You: Missed')
    expect(outScreen.lines.join(' ')).not.toMatch(/\b0\s*\/\s*100\b|\b0\/100\b/)
    const drawn = snap('revealed', 'out', {
      reveal: reveal({ you: { entry: { position: 41, left: 2050, right: 2150 }, rank: 5, advanced: false, drawn: 'lost' } }),
    })
    expect(screenOf(drawn).lines).toContain('You lost the draw.')
  })

  it('writes every split in the same form, so they compare: the split and the pixels off', () => {
    const s = snap('revealed', 'playing', {
      reveal: reveal({
        host: { position: 40, left: 2099, right: 2101 },
        you: { entry: { position: 42, left: 2050, right: 2150 }, rank: 1, advanced: true, drawn: null },
      }),
    })
    const lines = screenOf(s).lines
    expect(lines).toContain('You: 49 / 51, off by 100 px')
    expect(lines).toContain('Host: 50 / 50, off by 2 px')
  })

  it('lets eliminated viewers spectate the reveal with the count left and their last result', () => {
    const s = snap('revealed', 'out', { reveal: reveal({ advancing: 2, remaining: 2 }) })
    s.you.lastResult = { kind: 'qualifying', number: 1, game: 'half-baked', entry: null, advanced: false }
    const screen = screenOf(s)
    expect(head(screen)).toBe('2 advance')
    expect(screen.lines).toContain('Spectating · 2 left')
    expect(screen.lines).toContain('Your last cut: Missed')
    expect(screen.scene.kind).toBe('result')
  })

  it('shows eliminated viewers that they are out while a round runs, without any way to cut', () => {
    const s = snap('round-open', 'out', { round: round({ youPlay: false }), remaining: 4 })
    const screen = screenOf(s)
    expect(head(screen)).toBe('You are out')
    expect(screen.scene).toEqual({ kind: 'task' })
  })

  it('shows late joiners "Spectating · You play next game" as the largest text in every phase', () => {
    expect(LATE_HEADLINE.join(' ')).toBe('Spectating · You play next game')
    for (const phase of ['round-open', 'round-closed', 'revealed', 'final-open', 'finished'] as const) {
      const s = snap(phase, 'late', { round: round({ youPlay: false }), reveal: reveal(), final: null })
      const screen = screenOf(s)
      expect(head(screen)).toBe('Spectating · You play next game')
      expect(screen.scene.kind).not.toBe('input')
    }
  })

  it("announces a replay with the host screen's words", () => {
    const s = snap('revealed', 'playing', { reveal: reveal({ replay: true, advancing: 0, eliminated: 0 }) })
    expect(head(screenOf(s))).toBe('Nobody cut · new cake')
  })

  it('puts the cap on a Challenger who lost, and tells a winning Challenger', () => {
    const final = (winner: FinalView['winner']): FinalView => ({
      played: 3,
      game: 'half-baked',
      seed: 9,
      task: { cakeSeed: 9 },
      host: { position: 50, left: 2000, right: 2010 },
      challenger: { position: 48, left: 1900, right: 2110 },
      show: { optimum: { position: 50, left: 2000, right: 2001 }, spread: [] },
      winner,
      reason: 'closer',
      capOn: winner === 'host' ? 'challenger' : winner === 'challenger' ? 'host' : null,
      hostSaves: 0,
    })
    const lost = screenOf(snap('finished', 'challenger', { final: final('host') }))
    expect(head(lost)).toBe('You wear the cap')
    expect(lost.scene.kind).toBe('cap')
    expect(head(screenOf(snap('finished', 'challenger', { final: final('challenger') })))).toBe('You win')
    expect(head(screenOf(snap('finished', 'challenger', { final: final('shared') })))).toBe('Shared win')
    expect(head(screenOf(snap('finished', 'out', { final: final('host') })))).toBe('Host wins')
  })

  it('says why it cannot join', () => {
    expect(head(screenOf(null, local({ status: 'failed', error: 'no-room' })))).toBe('Room not found')
    expect(head(screenOf(null, local({ status: 'failed', error: 'replaced' })))).toBe('Open in another tab')
  })

  it('never uses an en dash in any text', () => {
    const screens = [
      screenOf(snap('lobby', 'waiting', null)),
      screenOf(snap('round-open', 'out', { round: round({ youPlay: false }) })),
      screenOf(
        snap('revealed', 'out', {
          reveal: reveal({
            tie: { tied: 6, spots: 2, method: 'random-draw', drawFrom: 6, drawSpots: 2 },
            you: { entry: null, rank: null, advanced: false, drawn: null },
          }),
        }),
      ),
    ]
    for (const s of screens) for (const t of [...s.headline, ...s.lines]) expect(t).not.toContain('–')
  })
})

describe('the phone is the player clock', () => {
  it('tells a late viewer at once that they spectate and play next game', () => {
    const s = screenOf(snap('round-open', 'late'))
    expect(s.headline.join(' ')).toBe('Spectating · You play next game')
  })
})
