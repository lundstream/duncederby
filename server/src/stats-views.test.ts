/**
 * Session statistics and round statistics per mini-game from a real Party room (the room writes the
 * log, shared/src/stats.ts reads it), with the three real games (fixtures may name games): a mixed
 * playlist has one final standing and one rematch opportunity, which belong to the session; each
 * mini-game's rounds are counted on their own.
 */
import { summarizeGames, summarizeRoundsByGame } from '@duncederby/shared/stats.ts'
import { describe, expect, it } from 'vitest'
import halfBaked from '../../games/half-baked/server.ts'
import judge from '../../games/judge-rule/server.ts'
import think from '../../games/think-alike/server.ts'
import { newSecret } from './control-auth.ts'
import { DEFAULT_GAMES_DIR, registryOf } from './games.ts'
import { Room } from './room.ts'
import { harness, token } from './test-helpers.ts'

const GAMES = registryOf(
  DEFAULT_GAMES_DIR,
  new Map<string, never>([
    ['half-baked', halfBaked as never],
    ['judge-rule', judge as never],
    ['think-alike', think as never],
  ]),
)
const MIXED = ['half-baked', 'judge-rule', 'think-alike']

describe('statistics of a mixed Party playlist', () => {
  it('give the session one final standing and one rematch, and each mini-game its own rounds', () => {
    const h = harness({ games: GAMES })
    const room = new Room('BCDF', h.deps, { mode: 'measured', preset: 'party', playlist: MIXED, controlSecret: newSecret() })
    room.setConnected(room.host, true)
    const ids = [1, 2, 3, 4].map((i) => {
      const j = room.join(token(i), 100)
      if (!j.ok) throw new Error(j.error)
      room.setConnected(j.player, true)
      room.setName(j.player, `P${i}`)
      return j.player.id
    })
    const [a, b, c, d] = ids as [string, string, string, string]
    const played = () => room.stageSnapshot().game?.round?.played as number
    const close = (ms: number) => {
      h.tick(ms)
      h.tick(1000)
      expect(room.advance()).toMatchObject({ ok: true })
    }
    const next = () => {
      h.tick(1000)
      return room.advance()
    }

    expect(room.start()).toEqual({ ok: true })
    // Half Baked: everyone cuts.
    for (const id of ids) room.submit(id, played(), { position: 10 })
    close(0)
    next()
    // The Judge's Rule: two players answer, two make no entry.
    for (const id of [a, b]) {
      room.act(id, played(), { type: 'call' })
      room.act(id, played(), { type: 'answer', index: 0, yes: true })
      room.submit(id, played(), {})
    }
    close(81_000)
    next()
    // Think Like Everyone Else: only two votes, fewer than the three it needs: no points.
    const pictures = (room.stageSnapshot().game?.round?.task as { pictures: Array<{ id: string }> } | undefined)?.pictures ?? []
    room.submit(a, played(), { picture: pictures[0]?.id })
    room.submit(b, played(), { picture: pictures[1]?.id })
    close(31_000)
    expect(room.stageSnapshot().game?.points?.reveal?.counted).toBe(false)
    // One player leaves before the final standings.
    room.setConnected(room.player(d) as never, false)
    expect(next()).toMatchObject({ ok: true })
    expect(room.phase).toBe('finished')

    // The rematch: three of the four enter its first round (the one who left is away).
    h.tick(1000)
    expect(room.playAgain()).toMatchObject({ ok: true })
    for (const id of [a, b, c]) room.submit(id, played(), { position: 12 })
    close(16_000)

    const sessions = summarizeGames(h.log.events)
    expect(sessions).toHaveLength(2)
    const [first, rematch] = sessions
    expect(first).toMatchObject({ format: 'points', playlist: MIXED, trial: false, n: 4, final: null })
    expect(first?.standing).toMatchObject({ winners: expect.any(Number) })
    // At the final standings three of the four were connected; three of the four entered the rematch's first round.
    expect(first?.stillConnectedAtFinal).toEqual({ count: 3, of: 4 })
    expect(first?.rematchParticipation).toEqual({ count: 3, of: 4 })
    expect(first?.playAgain).toBe(true)
    expect(rematch?.rematchOf).toBe(first?.game)

    // Rounds per mini-game: Half Baked twice (two sessions), the others once; the vote did not count.
    const rounds = summarizeRoundsByGame(h.log.events, () => true)
    expect(rounds.map((r) => [r.minigame, r.rounds, r.sessions, r.entries, r.notCounted])).toEqual([
      ['half-baked', 2, 2, 7, 0],
      ['judge-rule', 1, 1, 2, 0],
      ['think-alike', 1, 1, 2, 1],
    ])
    // The one who left was not connected when the rematch's round opened: in the round, not in the share.
    expect(rounds[0]).toMatchObject({ viewers: 8, connected: 7, share: 1 })
    // Leaving a session out leaves its rounds out.
    const onlyFirst = summarizeRoundsByGame(h.log.events, (s) => s === first?.game)
    expect(onlyFirst.find((r) => r.minigame === 'half-baked')?.rounds).toBe(1)
    // Names never reach the log.
    expect(JSON.stringify(h.log.events)).not.toMatch(/"P[1-4]"/)
  })
})
