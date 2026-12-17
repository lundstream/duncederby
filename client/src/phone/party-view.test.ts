/** A party opened from a TV, on the phones: what a guest reads, and what the host's phone offers at each moment. */
import type { GameView, PartyPhone, PointsView, PointsYou, Snapshot } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { text as HB } from '../../../games/half-baked/words.ts'
import { hostAction, shortfall } from './host-view.ts'
import { type PhoneLocal, phoneScreen } from './view.ts'

const FORBIDDEN = /\b(chat|viewers?|OBS|browser source|presets?|advanc\w*|eliminat\w*|surviv\w*|challengers?|rehearsal|measured)\b/i
const online: PhoneLocal = { status: 'online', error: null }

const guest: PartyPhone = { pack: 'Quick Derby', rounds: 3, host: 'Mia', seated: true, full: false, hosting: null }
const hosting = (playing: boolean, missing = 0): PartyPhone => ({
  ...guest,
  seated: playing,
  host: playing ? 'Mia' : null,
  hosting: { pack: 'Quick Derby', rounds: 3, min: 3, max: 8, seated: 3, missing, host: playing ? 'Mia' : null, seats: [], playing, testBots: null },
})

const YOU: PointsYou = { round: null, total: '4', place: 1 }
const reveal = (last: boolean): PointsView['reveal'] => ({
  number: last ? 3 : 1,
  game: 'half-baked',
  seed: 1,
  task: { cakeSeed: 1 },
  show: null,
  counted: true,
  entries: 3,
  minEntries: 1,
  rows: [],
  last,
})

function snap(phase: Snapshot['phase'], party: PartyPhone, points: Partial<PointsView> & { you?: PointsYou | null } = {}, label = 'Sam'): Snapshot {
  const round = {
    played: 0,
    number: 1,
    open: phase === 'round-open',
    youPlay: points.you !== null,
    playerCount: 3,
    lockedCount: 1,
    yours: null,
  } as unknown as GameView['round']
  const pv = { rounds: 3, reveal: null, standings: [], end: null, you: YOU, ...points }
  return {
    room: 'NNLR',
    phase,
    you: { id: 'p1', label, status: 'playing', lastResult: null },
    viewersJoined: 3,
    botsJoined: 0,
    lateViewers: 0,
    next: 'half-baked',
    preset: 'party',
    format: 'points',
    playlist: ['half-baked', 'half-baked', 'half-baked'],
    party,
    game: phase === 'lobby' ? null : ({ id: 'g1', round, points: pv, format: 'points' } as unknown as GameView),
  }
}
const said = (s: Snapshot, local: PhoneLocal = online): string => {
  const x = phoneScreen(s, local, HB)
  return [...x.headline, ...x.lines].join(' ')
}

describe("a guest's phone", () => {
  it('says who is in, the pack, and who starts', () => {
    expect(said(snap('lobby', guest))).toBe("You're in, Sam Quick Derby · 3 rounds Mia will start on their phone.")
    expect(said(snap('lobby', { ...guest, host: null }))).toContain('The host will start on their phone.')
  })

  it('never says "in" to someone without a seat, in any phase', () => {
    for (const phase of ['lobby', 'round-open', 'round-closed', 'revealed', 'finished'] as const) {
      const words = said(snap(phase, { ...guest, seated: false }, { you: null }, 'Lurker #1'))
      expect(words).toBe('Joining Room NNLR')
    }
  })

  it('a full party and a late arrival, in the agreed words', () => {
    expect(said(snap('lobby', { ...guest, seated: false, full: true }))).toMatch(/^This party is full\./)
    expect(said(snap('round-open', { ...guest, seated: false, full: true }, { you: null }))).toMatch(/^This party is full\./)
    expect(said(snap('round-open', guest, { you: null }))).toBe("Game in progress. You'll play in the next game.")
    expect(said(snap('revealed', guest, { you: null, reveal: reveal(false) }))).toBe("Game in progress. You'll play in the next game.")
  })

  it('a party that ended, and a phone that was forgotten', () => {
    const over = phoneScreen(null, { status: 'failed', error: 'ended' }, null)
    expect(over.headline.join(' ')).toBe('The party is over.')
    expect(phoneScreen(null, { status: 'failed', error: 'not-trusted' }, null).headline.join(' ')).toBe('Hosting is locked')
  })
})

describe("the host's phone", () => {
  it('offers one action at each moment, and none while a round is open', () => {
    const h = hosting(true)
    const label = (s: Snapshot): string | null => hostAction(s)?.label ?? null
    expect(label(snap('lobby', h))).toBe('Start game')
    expect(label(snap('round-open', h))).toBeNull()
    expect(label(snap('round-closed', h))).toBe('Show results')
    expect(label(snap('revealed', h, { reveal: reveal(false) }))).toBe('Next round')
    expect(label(snap('revealed', h, { reveal: reveal(true) }))).toBe('Show final scores')
    expect(label(snap('finished', h))).toBe('Play again')
    for (const phase of ['lobby', 'round-closed', 'revealed', 'finished'] as const) expect(hostAction(snap(phase, guest))).toBeNull()
    expect(hostAction(null)).toBeNull()
  })

  it('says exactly how many are missing', () => {
    expect([shortfall(2), shortfall(1)]).toEqual(['Waiting for 2 more players', 'Waiting for 1 more player'])
  })

  it('a playing host has the same screens as every player, but is not told to wait for the reveal', () => {
    const h = hosting(true)
    expect(phoneScreen(snap('round-open', h), online, HB).scene).toEqual({ kind: 'input' })
    expect(phoneScreen(snap('round-open', guest), online, HB).scene).toEqual({ kind: 'input' })
    expect(said(snap('round-closed', h), { ...online, locked: true })).toBe('Everyone is done Your cut is in. Total 4 · 1st')
    expect(said(snap('round-closed', guest), { ...online, locked: true })).toContain('Wait for the reveal')
  })

  it('a host without a seat follows the match in a few words, never a list', () => {
    const h = hosting(false)
    const at = (s: Snapshot): string => said(s, { ...online, lockedCount: 2 })
    expect(at(snap('round-open', h, { you: null }))).toBe('Round 1 of 3 2 of 3 cut Watch the TV.')
    expect(at(snap('round-closed', h, { you: null }))).toContain('Everyone is done')
    expect(at(snap('revealed', h, { you: null, reveal: reveal(false) }))).toBe('Watch the TV Round 1 of 3 is on it.')
    const end = { winners: ['Sam'], cap: 'Bo', sharedLast: false, allEqual: false }
    expect(at(snap('finished', h, { you: null, end }))).toBe('Sam wins Bo wears the cap.')
  })

  it('no party screen uses a word of the Stream or a developer', () => {
    const all = (['lobby', 'round-open', 'round-closed', 'revealed', 'finished'] as const).flatMap((phase) =>
      [guest, hosting(true), hosting(false)].flatMap((p) => [null, YOU].map((you) => said(snap(phase, p, { you, reveal: reveal(false) })))),
    )
    for (const words of all) expect(words).not.toMatch(FORBIDDEN)
  })
})
