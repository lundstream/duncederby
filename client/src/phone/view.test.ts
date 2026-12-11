import type { FinalView, GameView, RevealView, RoundView, Snapshot } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { LATE_HEADLINE, type PhoneLocal, phoneScreen } from './view.ts'

const local = (o: Partial<PhoneLocal> = {}): PhoneLocal => ({ status: 'online', error: null, cut: 'none', aimed: false, ...o })

function round(o: Partial<RoundView> = {}): RoundView {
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
    cutCount: 0,
    playerCount: 9,
    youPlay: true,
    yourCut: null,
    hostCut: false,
    ...o,
  }
}

function reveal(o: Partial<RevealView> = {}): RevealView {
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
    host: { position: 40, left: 2000, right: 2200 },
    hostSaved: false,
    hostSaves: 0,
    lastAdvancing: { position: 41, left: 2050, right: 2150 },
    best: { position: 42, left: 2099, right: 2101 },
    lines: null,
    spread: [],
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
    you: { id: 'p1', status, lastResult: null },
    viewersJoined: 8,
    botsJoined: 0,
    lateViewers: 0,
    game:
      game === null
        ? null
        : { id: 'g1', n: 8, bots: 0, plan: [4, 2, 1], remaining: 8, hostSaves: 0, round: round(), reveal: null, final: null, rematch: false, ...game },
  }
}

const head = (s: ReturnType<typeof phoneScreen>): string => s.headline.join(' ')

describe('phone screens: the largest text says what to do or what happened', () => {
  it('says you are in while waiting in the lobby', () => {
    expect(head(phoneScreen(snap('lobby', 'waiting', null), local()))).toBe("You're in")
  })

  it('asks to drag, then to confirm, and offers Confirm only after aiming', () => {
    const s = snap('round-open', 'playing')
    expect(head(phoneScreen(s, local()))).toBe('Drag to aim')
    expect(phoneScreen(s, local()).confirm).toBeFalsy()
    const aimed = phoneScreen(s, local({ aimed: true }))
    expect(head(aimed)).toBe('Tap Confirm')
    expect(aimed.confirm).toBe(true)
  })

  it('shows the locked state only after the server acknowledged the cut', () => {
    const s = snap('round-open', 'playing')
    const sending = phoneScreen(s, local({ cut: 'sending', aimed: true }))
    expect(head(sending)).toBe('Sending your cut')
    expect(sending.confirm).toBeFalsy()
    expect(head(phoneScreen(s, local({ cut: 'locked' })))).toBe('Cut locked')
    // A dropped connection while sending says so, and keeps saying "Sending".
    const offline = phoneScreen(s, local({ cut: 'sending', status: 'offline' }))
    expect(head(offline)).toBe('Sending your cut')
    expect(offline.lines.join(' ')).toContain('Reconnecting')
  })

  it('tells the advancing and the eliminated what happened, and never shows a missed cut as zero', () => {
    const adv = snap('revealed', 'playing', {
      reveal: reveal({ you: { cut: { position: 42, left: 2099, right: 2101 }, rank: 1, advanced: true, drawn: null } }),
    })
    expect(head(phoneScreen(adv, local()))).toBe('You advance')
    const out = snap('revealed', 'out', { reveal: reveal({ you: { cut: null, rank: null, advanced: false, drawn: null } }) })
    const outScreen = phoneScreen(out, local())
    expect(head(outScreen)).toBe('You are out')
    expect(outScreen.lines[0]).toBe('You: Missed')
    expect(outScreen.lines.join(' ')).not.toMatch(/\b0\s*\/\s*100\b|\b0\/100\b/)
    const drawn = snap('revealed', 'out', {
      reveal: reveal({ you: { cut: { position: 41, left: 2050, right: 2150 }, rank: 5, advanced: false, drawn: 'lost' } }),
    })
    expect(phoneScreen(drawn, local()).lines).toContain('You lost the draw.')
  })

  it('lets eliminated viewers spectate the reveal with the count left and their last result', () => {
    const s = snap('revealed', 'out', { reveal: reveal({ advancing: 2, remaining: 2 }) })
    s.you.lastResult = { kind: 'qualifying', number: 1, cut: null, advanced: false }
    const screen = phoneScreen(s, local())
    expect(head(screen)).toBe('2 advance')
    expect(screen.lines).toContain('Spectating · 2 left')
    expect(screen.lines).toContain('Your last cut: Missed')
    expect(screen.scene.kind).toBe('lines')
  })

  it('shows eliminated viewers that they are out while a round runs, without any way to cut', () => {
    const s = snap('round-open', 'out', { round: round({ youPlay: false }), remaining: 4 })
    const screen = phoneScreen(s, local())
    expect(head(screen)).toBe('You are out')
    expect(screen.scene).toEqual({ kind: 'cut', interactive: false })
    expect(screen.confirm).toBeFalsy()
  })

  it('shows late joiners "Spectating · You play next game" as the largest text in every phase', () => {
    expect(LATE_HEADLINE.join(' ')).toBe('Spectating · You play next game')
    for (const phase of ['round-open', 'round-closed', 'revealed', 'final-open', 'finished'] as const) {
      const s = snap(phase, 'late', { round: round({ youPlay: false }), reveal: reveal(), final: null })
      const screen = phoneScreen(s, local())
      expect(head(screen)).toBe('Spectating · You play next game')
      expect(screen.confirm).toBeFalsy()
    }
  })

  it("announces a replay with the host screen's words", () => {
    const s = snap('revealed', 'playing', { reveal: reveal({ replay: true, advancing: 0, eliminated: 0 }) })
    expect(head(phoneScreen(s, local()))).toBe('Nobody cut · new cake')
  })

  it('puts the cap on a Challenger who lost, and tells a winning Challenger', () => {
    const final = (winner: FinalView['winner']): FinalView => ({
      played: 3,
      cakeSeed: 9,
      host: { position: 50, left: 2000, right: 2010 },
      challenger: { position: 48, left: 1900, right: 2110 },
      winner,
      reason: 'closer',
      capOn: winner === 'host' ? 'challenger' : winner === 'challenger' ? 'host' : null,
      hostSaves: 0,
    })
    const lost = phoneScreen(snap('finished', 'challenger', { final: final('host') }), local())
    expect(head(lost)).toBe('You wear the cap')
    expect(lost.scene.kind).toBe('cap')
    expect(head(phoneScreen(snap('finished', 'challenger', { final: final('challenger') }), local()))).toBe('You win')
    expect(head(phoneScreen(snap('finished', 'challenger', { final: final('shared') }), local()))).toBe('Shared win')
    expect(head(phoneScreen(snap('finished', 'out', { final: final('host') }), local()))).toBe('Host wins')
  })

  it('says why it cannot join', () => {
    expect(head(phoneScreen(null, local({ status: 'failed', error: 'no-room' })))).toBe('Room not found')
    expect(head(phoneScreen(null, local({ status: 'failed', error: 'replaced' })))).toBe('Open in another tab')
  })

  it('never uses an en dash in any text', () => {
    const screens = [
      phoneScreen(snap('lobby', 'waiting', null), local()),
      phoneScreen(snap('round-open', 'playing'), local()),
      phoneScreen(
        snap('revealed', 'out', {
          reveal: reveal({
            tie: { tied: 6, spots: 2, method: 'random-draw', drawFrom: 6, drawSpots: 2 },
            you: { cut: null, rank: null, advanced: false, drawn: null },
          }),
        }),
        local(),
      ),
    ]
    for (const s of screens) for (const t of [...s.headline, ...s.lines]) expect(t).not.toContain('–')
  })
})

describe('the phone is the player clock', () => {
  it('gives its own start cue on a bright band, then asks to drag', () => {
    const cue = phoneScreen(snap('round-open', 'playing'), local({ cue: true }))
    expect(head(cue)).toBe('Cut now')
    expect(cue.cue).toBe(true)
    expect(cue.scene).toEqual({ kind: 'cut', interactive: true })
    expect(cue.clock).toBe(true)
    // Once the player has aimed, the cue gives way to the confirm step.
    expect(head(phoneScreen(snap('round-open', 'playing'), local({ cue: true, aimed: true })))).toBe('Tap Confirm')
  })

  it('stops taking a confirmation at its own visible zero', () => {
    const s = phoneScreen(snap('round-open', 'playing'), local({ aimed: true, timeUp: true }))
    expect(head(s)).toBe('Time is up')
    expect(s.confirm).toBeFalsy()
    expect(s.scene).toEqual({ kind: 'cut', interactive: false })
    // A cut already on its way is still being sent; one already acknowledged stays locked.
    expect(head(phoneScreen(snap('round-open', 'playing'), local({ cut: 'sending', timeUp: true })))).toBe('Sending your cut')
    expect(head(phoneScreen(snap('round-open', 'playing'), local({ cut: 'locked', timeUp: true })))).toBe('Cut locked')
  })

  it('tells a late viewer at once that they spectate and play next game', () => {
    const s = phoneScreen(snap('round-open', 'late'), local())
    expect(s.headline.join(' ')).toBe('Spectating · You play next game')
  })
})
