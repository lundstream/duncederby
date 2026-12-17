import type { GameView, PointsView, PointsYou, Snapshot } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { text as HB } from '../../../games/half-baked/words.ts'
import { ordinal, partyIntro, pointsScreen } from './points-view.ts'

const local = { status: 'online' as const, error: null }

function snap(phase: Snapshot['phase'], points: Partial<PointsView> & { you?: PointsYou | null }, label = 'Anna'): Snapshot {
  const pv: PointsView & { you: PointsYou | null } = { rounds: 3, reveal: null, standings: [], end: null, you: null, ...points }
  const game: GameView = {
    id: 'g1',
    n: 4,
    bots: 0,
    plan: [],
    remaining: 4,
    hostSaves: 0,
    round: null,
    reveal: null,
    final: null,
    rematch: false,
    format: 'points',
    points: pv,
  }
  return {
    room: 'BCDF',
    phase,
    you: { id: 'p1', label, status: 'playing', lastResult: null },
    viewersJoined: 4,
    botsJoined: 0,
    lateViewers: 0,
    next: 'half-baked',
    preset: 'party',
    format: 'points',
    playlist: ['half-baked'],
    game,
    party: null,
  }
}

const head = (s: ReturnType<typeof pointsScreen>) => s.headline.join(' ')
const reveal = (o: Partial<NonNullable<PointsView['reveal']>> = {}): NonNullable<PointsView['reveal']> => ({
  number: 1,
  game: 'half-baked',
  seed: 1,
  task: { cakeSeed: 1 },
  show: null,
  counted: true,
  entries: 4,
  minEntries: 1,
  rows: [],
  last: false,
  ...o,
})

describe('the phone in a Party room', () => {
  it('says the points of the round, the place and the total', () => {
    const s = snap('revealed', {
      reveal: reveal(),
      you: { round: { entry: { position: 1, left: 10, right: 12 }, place: 2, points: '2.5' }, total: '4.5', place: 1 },
    })
    const screen = pointsScreen(s, local, HB)
    expect(head(screen)).toBe('+2.5 points')
    expect(screen.lines).toContain('2nd this round')
    expect(screen.lines).toContain('Total 4.5 · 1st')
  })

  it('writes the own cut in percent, with as many decimals as tell it from cuts that ranked elsewhere', () => {
    const mine = { position: 1, left: 4962, right: 5038 }
    const screen = (others: Array<{ position: number; left: number; right: number } | null>) =>
      pointsScreen(
        snap('revealed', {
          reveal: reveal({ rows: [mine, ...others].map((entry, i) => ({ label: `P${i}`, entry, place: entry ? i + 1 : null, points: '1' })) }),
          you: { round: { entry: mine, place: 1, points: '1' }, total: '1', place: 1 },
        }),
        local,
        HB,
      ).lines
    expect(screen([null])[0]).toBe('You: 49.6% / 50.4%')
    expect(screen([{ position: 2, left: 5042, right: 4958 }])[0]).toBe('You: 49.62% / 50.38%')
    expect(screen([null]).join(' ')).not.toMatch(/px|off by/i)
  })

  it('says which round it is, never how many advance', () => {
    expect(partyIntro(1, 3)).toBe('Round 1 of 3')
    expect(partyIntro(1, undefined)).toBe('Round 1')
    expect(partyIntro(1, 0)).toBe('Round 1')
  })

  it('says "No entry" for 0 points, and "No points this round" when the round did not count', () => {
    expect(
      head(pointsScreen(snap('revealed', { reveal: reveal(), you: { round: { entry: null, place: null, points: '0' }, total: '0', place: 4 } }), local, HB)),
    ).toBe('No entry')
    const none = pointsScreen(
      snap('revealed', {
        reveal: reveal({ counted: false, entries: 2, minEntries: 3 }),
        you: { round: { entry: null, place: null, points: '0' }, total: '0', place: 1 },
      }),
      local,
      HB,
    )
    expect(head(none)).toBe('No points this round')
    expect(none.lines[0]).toBe('Only 2 entries: the round needs 3.')
  })

  it('announces the winner, joint winners, the cap on a clear last place, and nobody for a tie at the bottom', () => {
    const end = (e: NonNullable<PointsView['end']>, label: string) =>
      pointsScreen(snap('finished', { end: e, you: { round: null, total: '1', place: 1 } }, label), local, HB)
    expect(head(end({ winners: ['Anna'], cap: 'Cid', sharedLast: false, allEqual: false }, 'Anna'))).toBe('You win')
    expect(head(end({ winners: ['Anna', 'Bo'], cap: 'Cid', sharedLast: false, allEqual: false }, 'Bo'))).toBe('Joint winners')
    const capped = end({ winners: ['Anna'], cap: 'Cid', sharedLast: false, allEqual: false }, 'Cid')
    expect(head(capped)).toBe('You wear the cap')
    expect(capped.scene.kind).toBe('cap')
    expect(end({ winners: ['Anna'], cap: null, sharedLast: true, allEqual: false }, 'Bo').lines[0]).toBe('Shared last place: nobody wears the cap.')
    expect(end({ winners: ['Anna', 'Bo'], cap: null, sharedLast: false, allEqual: true }, 'Cid').lines[0]).toBe('Everyone tied: nobody wears the cap.')
  })

  it('shows the name in the lobby', () => {
    expect(pointsScreen({ ...snap('lobby', {}), game: null }, local, HB).lines[0]).toBe('Playing as Anna')
  })

  it('writes places as ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd'])
  })
})
