/**
 * The statistics from a real game: the room writes the log, shared/src/stats.ts reads it. Checks
 * that every number the live test needs comes out of what the server actually logs.
 */
import { GRACE_MS, ADVANCE_COOLDOWN_MS } from '@duncederby/shared/protocol.ts'
import { summarizeGames } from '@duncederby/shared/stats.ts'
import { describe, expect, it } from 'vitest'
import type { Room } from './room.ts'
import { ROUND_MS, cut, harness, positionsFor, roomWithViewers, token } from './test-helpers.ts'

const SPACE = ADVANCE_COOLDOWN_MS + 1

function openRound(room: Room): { played: number; seed: number; cakeSeed: number } {
  const r = room.snapshotFor(room.host.id).game?.round
  if (!r?.open) throw new Error(`no open round (${room.phase})`)
  return { played: r.played, seed: r.seed, cakeSeed: r.seed }
}

describe('statistics from a logged game and rematch', () => {
  it('reports cut shares, the median time, saves, still connected at the final, play again and rematch participation', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 8)
    const player = (id: string) => room.player(id)!
    room.start()

    // Round 1: everyone connected; six cut after 2 s, 3 s, ... ; two miss. The Host is worst.
    let r = openRound(room)
    let pos = positionsFor(r.seed)
    viewers.slice(0, 6).forEach((id, i) => {
      h.tick(1000)
      cut(room, id, r.played, pos.away(i))
    })
    cut(room, room.host.id, r.played, pos.away(40))
    h.tick(ROUND_MS + GRACE_MS + 1)
    h.tick(SPACE)
    room.advance()
    // A late joiner arrives during the game.
    const late = room.join(token(77), 100)
    if (!late.ok) throw new Error('late join')
    room.setConnected(late.player, true)
    h.tick(SPACE)
    room.advance()

    // Round 2 (4 places planned, 4 remain... plan for 8 is 4, 2, 1): two of the four cut.
    r = openRound(room)
    pos = positionsFor(r.seed)
    const stillIn = viewers.filter((id) => room.statusOf(player(id)) === 'playing')
    expect(stillIn).toHaveLength(4)
    cut(room, stillIn[0] as string, r.played, pos.away(0))
    cut(room, stillIn[1] as string, r.played, pos.away(3))
    cut(room, room.host.id, r.played, pos.away(1))
    h.tick(ROUND_MS + GRACE_MS + 1)
    h.tick(SPACE)
    room.advance()
    // Two eliminated viewers close their tab before the final; the late joiner stays.
    room.setConnected(player(viewers[6] as string), false)
    room.setConnected(player(viewers[7] as string), false)
    h.tick(SPACE)
    room.advance()

    // Round 3: places min(1, 2) = 1; the best of the two advances.
    r = openRound(room)
    pos = positionsFor(r.seed)
    cut(room, stillIn[0] as string, r.played, pos.away(0))
    cut(room, stillIn[1] as string, r.played, pos.away(2))
    cut(room, room.host.id, r.played, pos.away(9))
    h.tick(SPACE)
    room.advance()
    h.tick(SPACE)
    room.advance()
    expect(room.phase).toBe('final-open')

    r = openRound(room)
    pos = positionsFor(r.seed)
    cut(room, stillIn[0] as string, r.played, pos.away(1))
    cut(room, room.host.id, r.played, pos.away(0))
    h.tick(SPACE)
    room.advance()
    expect(room.phase).toBe('finished')

    // Rematch: two of the eliminated (viewers 4 and 5) cut in its first round, and the late joiner.
    h.tick(SPACE)
    room.playAgain()
    r = openRound(room)
    pos = positionsFor(r.seed)
    for (const id of [viewers[4], viewers[5], late.player.id] as string[]) cut(room, id, r.played, pos.away(2))

    const [g1, g2] = summarizeGames(h.log.events)
    expect(g1?.n).toBe(8)
    expect(g1?.rounds.map((x) => [x.cuts, x.connected])).toEqual([
      [6, 8],
      [2, 4],
      [2, 2],
      [1, 1],
    ])
    // Viewer cuts at 1, 2, ..., 6 s in round 1 and 0 s in later rounds: 6 at 0 s... median of
    // [1000..6000] and five zeros (2 + 2 + 1 cuts made at once).
    expect(g1?.medianCutMs).toBe(1000)
    // Saved in round 1 (Host 40 columns off) and round 3 (9 off); in round 2 the Host (1 off) beat the
    // last advancing viewer (3 off).
    expect(g1?.privilegeSaves).toBe(2)
    // Eliminated: 2 missed + 2 ranked out in round 1, 2 in round 2, 1 in round 3 = 7; two left before the final.
    expect(g1?.stillConnectedAtFinal).toEqual({ count: 5, of: 7 })
    expect(g1?.playAgain).toBe(true)
    expect(g1?.lateJoiners).toBe(1)
    expect(g1?.rematchParticipation).toEqual({ count: 2, of: 7 })
    expect(g1?.final).toMatchObject({ winner: 'host', capOn: 'challenger' })
    expect(g2?.rematchOf).toBe(g1?.game)
    expect(g2?.n).toBe(9)
  })
})
