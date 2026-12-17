/**
 * Hold My Chalk keeps every press to itself until the release. Two rooms with the same seeded clock and
 * randomness, the same people, the same moments of locking; only when each one pressed differs. Until
 * the reveal everything the server would send to the stage, to every player (the one who pressed
 * included) and to the controls is the same in both; after it, it differs. The browser half (the TV's
 * pixels, painted and pixel) is scripts/lib/hidden-party.ts in `npm run verify:hidden`.
 */
import { describe, expect, it } from 'vitest'
import { newSecret } from '../../server/src/control-auth.ts'
import { DEFAULT_GAMES_DIR, registryOf } from '../../server/src/games.ts'
import { Room } from '../../server/src/room.ts'
import { harness, token } from '../../server/src/test-helpers.ts'
import { facts } from './game.ts'
import game from './server.ts'

const GAMES = registryOf(DEFAULT_GAMES_DIR, new Map([[facts.id, game as never]]))

/** Everything every role would be sent, as text, at one moment. */
function everything(room: Room, ids: readonly string[]): string {
  return JSON.stringify({
    stage: room.stageSnapshot(),
    players: ids.map((id) => room.snapshotFor(id)),
    controls: room.controlSnapshot(1),
  })
}

function play(presses: readonly number[]): { open: string; locked: string; closed: string; revealed: string } {
  const h = harness({ games: GAMES })
  const room = new Room('BCDF', h.deps, { mode: 'measured', preset: 'party', playlist: [facts.id], names: true, controlSecret: newSecret() })
  room.setConnected(room.host, true)
  room.setHostPlays('Org')
  const ids = ['Ada', 'Bea', 'Cy'].map((n, i) => {
    const j = room.join(token(i + 1), 100)
    if (!j.ok) throw new Error(j.error)
    room.setConnected(j.player, true)
    room.setName(j.player, n)
    return j.player.id
  })
  expect(room.start()).toEqual({ ok: true })
  const played = room.stageSnapshot().game?.round?.played as number
  const open = everything(room, ids)
  // The same people lock in the same order at the same moments.
  h.tick(1000)
  expect(room.submit(ids[0] as string, played, { elapsedMs: presses[0] })).toMatchObject({ ok: true })
  h.tick(700)
  expect(room.submit(room.host.id, played, { elapsedMs: presses[1] })).toMatchObject({ ok: true })
  const locked = everything(room, ids)
  h.tick(700)
  expect(room.submit(ids[1] as string, played, { elapsedMs: presses[2] })).toMatchObject({ ok: true })
  h.tick(300)
  expect(room.submit(ids[2] as string, played, { elapsedMs: presses[3] })).toMatchObject({ ok: true })
  const closed = everything(room, ids)
  h.tick(1000)
  expect(room.advance()).toMatchObject({ ok: true })
  return { open, locked, closed, revealed: everything(room, ids) }
}

describe('Hold My Chalk before the release', () => {
  it('sends the same to the stage, every player and the controls whatever anyone pressed', () => {
    const a = play([3000, 6100, 4500, 9200])
    const b = play([7400, 1800, 8800, 5200])
    expect(b.open).toBe(a.open)
    expect(b.locked).toBe(a.locked)
    expect(b.closed).toBe(a.closed)
    // A locked press says only that it is in.
    expect(a.locked).toContain('"stopped":true')
    expect(a.closed).not.toMatch(/elapsedMs|positionMm|distanceMm|"fell"/)
    // After the release the two rooms differ, so the comparison could see a difference.
    expect(b.revealed).not.toBe(a.revealed)
    expect(a.revealed).toMatch(/positionMm/)
  })
})
