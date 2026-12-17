/**
 * A game's countdown on the screens: shown unless the game's facts say `countdown: false`. Half Baked, The
 * Judge's Rule and Think Like Everyone Else show theirs as before (their facts say nothing); Hold My Chalk
 * hides it. The TV's words follow the same rule. Fixtures may name games.
 */
import { gameProblems, type GameFacts, showsCountdown } from '@duncederby/shared/game/contract.ts'
import type { StageSnapshot } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { facts as halfBaked } from '../../../games/half-baked/game.ts'
import { facts as holdMyChalk } from '../../../games/hold-my-chalk/game.ts'
import { facts as judgeRule } from '../../../games/judge-rule/game.ts'
import { facts as thinkAlike } from '../../../games/think-alike/game.ts'
import type { GameClient } from '../kit/contract.ts'
import { describeParty, type PartyView } from './party.ts'

const SHOWN: GameFacts[] = [halfBaked, judgeRule, thinkAlike]

function openRound(facts: GameFacts): PartyView {
  const snap = {
    phase: 'round-open',
    format: 'points',
    game: { round: { number: 2, open: true, playerCount: 5 }, points: { rounds: 3 } },
  } as unknown as StageSnapshot
  const game = { facts, words: { entered: 'in' } } as unknown as GameClient
  return { snap, game, titles: [], timeLeft: 7300, lockedCount: 2, viewersJoined: 5, botsJoined: 0, joinAddress: '', revealAge: 0, origin: '', qr: null }
}

describe("a round's countdown", () => {
  it('is shown unless a game says otherwise', () => {
    expect(showsCountdown(undefined)).toBe(true)
    expect(showsCountdown({})).toBe(true)
    expect(showsCountdown({ countdown: true })).toBe(true)
    expect(showsCountdown({ countdown: false })).toBe(false)
  })

  it("is shown for Half Baked, The Judge's Rule and Think Like Everyone Else, and hidden for Hold My Chalk", () => {
    for (const f of SHOWN) expect([f.id, f.countdown, showsCountdown(f)]).toEqual([f.id, undefined, true])
    expect(showsCountdown(holdMyChalk)).toBe(false)
  })

  it("is in the TV's words as before, and not for a game that hides it", () => {
    for (const f of SHOWN) expect(describeParty(openRound(f))).toBe(`Round 2 of 3: ${f.title}. 8 s left. 2 of 5 in.`)
    expect(describeParty(openRound(holdMyChalk))).toBe('Round 2 of 3: Hold My Chalk. Open. 2 of 5 in.')
  })

  it('must be a yes or a no when a game gives it', () => {
    const def = { facts: { ...halfBaked, countdown: 'no' as unknown as boolean } }
    expect(gameProblems(def, 'half-baked')).toContain('games/half-baked: countdown must be true or false')
  })
})
