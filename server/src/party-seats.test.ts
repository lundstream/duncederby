/**
 * The seats of a party opened from a TV, through the real Room with the test's clock: three to eight, the
 * playing host counted; places that never move; who gets the last one; who loses theirs and when; late
 * guests; names; and, on dev alone, test bots on the free seats.
 */
import { ABSENT_DROP_MS } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { newSecret } from './control-auth.ts'
import { type Player, Room, type RoomDeps } from './room.ts'
import { harness, token } from './test-helpers.ts'

const PACK = ['half-baked', 'half-baked', 'half-baked']

/** A party as hosting.ts opens it: on play an ordinary room, on dev one that may have bots. */
function party(host: string | null, deps: Partial<RoomDeps> = {}) {
  const h = harness({ devTools: false, ...deps })
  const room = new Room('BCDF', h.deps, {
    mode: h.deps.devTools ? 'rehearsal' : 'measured',
    preset: 'party',
    playlist: PACK,
    controlSecret: newSecret(),
    party: { pack: 'Quick Derby', grant: 'grant', min: 3, max: 8 },
  })
  room.setConnected(room.host, true)
  if (host) expect(room.setHostPlays(host)).toMatchObject({ ok: true })
  let n = 0
  /** Someone scans the code: connected, and without a seat until they give a name. */
  const scan = (): Player => {
    const j = room.join(token(++n), 5001)
    if (!j.ok) throw new Error(j.error)
    room.setConnected(j.player, true)
    return j.player
  }
  const sit = (name: string): Player => {
    const p = scan()
    expect(room.setName(p, name)).toMatchObject({ ok: true })
    return p
  }
  const seats = (): Array<string | null> => (room.stageSnapshot().party?.seats ?? []).map((s) => s?.label ?? null)
  const phone = (p: Player) => room.snapshotFor(p.id).party
  /** Plays one whole match: everyone in it misses or cuts, results, next. */
  const playOut = (): void => {
    for (let i = 0; i < PACK.length; i++) {
      h.tick(15_501)
      h.tick(1000)
      expect(room.advance()).toMatchObject({ ok: true })
      h.tick(1000)
      expect(room.advance()).toMatchObject({ ok: true })
    }
    expect(room.phase).toBe('finished')
  }
  return { h, room, scan, sit, seats, phone, playOut }
}

describe('seats', () => {
  it('three to eight, counted again at Start and at Play again, the playing host included', () => {
    const t = party('Mia')
    expect(t.room.start()).toEqual({ ok: false, error: 'too-few-players' })
    expect(t.room.stageSnapshot().party).toMatchObject({ seated: 1, missing: 2, host: 'Mia', pack: 'Quick Derby', rounds: 3 })
    t.sit('Anna')
    expect(t.room.start()).toEqual({ ok: false, error: 'too-few-players' })
    // Somebody who only looked at the page is no player.
    t.scan()
    expect(t.room.start()).toEqual({ ok: false, error: 'too-few-players' })
    const bo = t.sit('Bo')
    expect(t.room.stageSnapshot().party).toMatchObject({ seated: 3, missing: 0 })
    expect(t.room.start()).toEqual({ ok: true })
    // The one without a name is not in the game.
    expect(t.room.stageSnapshot().game?.points?.standings.map((s) => s.label)).toEqual(['Mia', 'Anna', 'Bo'])
    t.playOut()
    t.room.setConnected(bo, false)
    t.h.tick(ABSENT_DROP_MS + 10)
    expect(t.room.playAgain(t.room.gameId as string)).toEqual({ ok: false, error: 'too-few-players' })
    t.sit('Cid')
    expect(t.room.playAgain(t.room.gameId as string)).toEqual({ ok: true })
  })

  it('a host without a seat needs three guests, and leaves room for eight', () => {
    const t = party(null)
    expect(t.room.stageSnapshot().party).toMatchObject({ seated: 0, missing: 3, host: null })
    t.sit('Anna')
    t.sit('Bo')
    expect(t.room.start()).toEqual({ ok: false, error: 'too-few-players' })
    for (const n of ['Cid', 'Dan', 'Eva', 'Fia', 'Gus', 'Hal']) t.sit(n)
    expect(t.seats()).toEqual(['Anna', 'Bo', 'Cid', 'Dan', 'Eva', 'Fia', 'Gus', 'Hal'])
    expect(t.room.setName(t.scan(), 'Ida')).toEqual({ ok: false, error: 'room-full' })
    expect(t.room.start()).toEqual({ ok: true })
    const host = t.room.snapshotFor(t.room.host.id)
    expect(host.game?.round).toMatchObject({ youPlay: false, playerCount: 8 })
    expect(host.game?.points?.you).toBeNull()
  })

  it('with a playing host seven guests fit; the last seat goes to one of two', () => {
    const t = party('Mia')
    for (const n of ['Anna', 'Bo', 'Cid', 'Dan', 'Eva', 'Fia']) t.sit(n)
    const [x, y] = [t.scan(), t.scan()]
    expect([t.phone(x)?.full, t.phone(y)?.full]).toEqual([false, false])
    expect([t.room.setName(x, 'Gus'), t.room.setName(y, 'Hal')]).toEqual([
      { ok: true, label: 'Gus' },
      { ok: false, error: 'room-full' },
    ])
    expect(t.seats()).toEqual(['Mia', 'Anna', 'Bo', 'Cid', 'Dan', 'Eva', 'Fia', 'Gus'])
    expect(t.phone(y)).toMatchObject({ seated: false, full: true, hosting: null })
    expect(t.room.start()).toEqual({ ok: true })
    expect(t.room.stageSnapshot().game?.points?.standings).toHaveLength(8)
  })

  it('a place never moves: a short absence changes nothing, a long one leaves a gap that the next guest takes', () => {
    const t = party('Mia')
    const anna = t.sit('Anna')
    const bo = t.sit('Bo')
    t.sit('Cid')
    t.room.setConnected(anna, false)
    t.h.tick(ABSENT_DROP_MS - 1)
    expect(t.seats()).toEqual(['Mia', 'Anna', 'Bo', 'Cid', null, null, null, null])
    const again = t.room.join(anna.token, 5001)
    expect(again).toMatchObject({ ok: true, player: anna })
    t.room.setConnected(anna, true)
    expect(t.phone(anna)).toMatchObject({ seated: true })

    t.room.setConnected(anna, false)
    t.h.tick(ABSENT_DROP_MS + 10)
    expect(t.seats()).toEqual(['Mia', null, 'Bo', 'Cid', null, null, null, null])
    // Back before anyone needed it: the same place, the same name.
    t.room.setConnected(anna, true)
    expect(t.seats()).toEqual(['Mia', 'Anna', 'Bo', 'Cid', null, null, null, null])

    t.room.setConnected(anna, false)
    t.h.tick(ABSENT_DROP_MS + 10)
    t.sit('Dan')
    expect(t.seats()).toEqual(['Mia', 'Dan', 'Bo', 'Cid', null, null, null, null])
    // Back too late: another free place, still as Anna.
    t.room.setConnected(anna, true)
    expect(t.seats()).toEqual(['Mia', 'Dan', 'Bo', 'Cid', 'Anna', null, null, null])
    expect(bo.label).toBe('Bo')
  })

  it('the lobby hears of a seat that became free, without anyone doing anything', () => {
    const t = party('Mia')
    const anna = t.sit('Anna')
    let told = 0
    t.room.listener = { all: () => told++, players: () => undefined, public: () => undefined, progress: () => undefined }
    t.room.setConnected(anna, false)
    expect(told).toBe(0)
    t.h.tick(ABSENT_DROP_MS + 10)
    expect(told).toBe(1)
    expect(t.seats()[1]).toBeNull()
  })

  it('nobody loses a seat in the middle of a match they play, and a returning phone has its own again', () => {
    const t = party('Mia')
    const anna = t.sit('Anna')
    for (const n of ['Bo', 'Cid', 'Dan', 'Eva', 'Fia', 'Gus']) t.sit(n)
    t.room.start()
    t.room.setConnected(anna, false)
    t.h.tick(ABSENT_DROP_MS + 10)
    const late = t.scan()
    expect(t.phone(late)).toMatchObject({ full: true })
    expect(t.room.setName(late, 'Hal')).toEqual({ ok: false, error: 'room-full' })
    t.room.setConnected(anna, true)
    expect(t.room.snapshotFor(anna.id)).toMatchObject({ you: { label: 'Anna', status: 'playing' }, party: { seated: true } })
  })

  it('a late guest takes a free seat and plays in the next game', () => {
    const t = party('Mia')
    for (const n of ['Anna', 'Bo']) t.sit(n)
    t.room.start()
    const late = t.scan()
    expect(t.phone(late)).toMatchObject({ seated: false, full: false, host: 'Mia' })
    expect(t.room.setName(late, 'Cid')).toMatchObject({ ok: true })
    expect(t.room.snapshotFor(late.id)).toMatchObject({ you: { status: 'late' }, party: { seated: true } })
    expect(t.room.snapshotFor(late.id).game?.points?.you).toBeNull()
    // A name given once stays through the game.
    expect(t.room.setName(late, 'Other')).toEqual({ ok: false, error: 'wrong-phase' })
    t.playOut()
    expect(t.room.playAgain()).toEqual({ ok: true })
    expect(t.room.stageSnapshot().game?.points?.standings.map((s) => [s.label, s.total])).toEqual([
      ['Mia', '0'],
      ['Anna', '0'],
      ['Bo', '0'],
      ['Cid', '0'],
    ])
  })

  it('names: the next free number, and nobody in the room is ever renamed', () => {
    const t = party('Anna')
    for (const n of ['Anna', 'Anna (2)', 'anna']) t.sit(n)
    expect(t.seats().slice(0, 4)).toEqual(['Anna', 'Anna (2)', 'Anna (3)', 'anna (4)'])
    const other = t.scan()
    expect(t.room.setName(other, '   ')).toEqual({ ok: false, error: 'bad-name' })
    expect(t.phone(other)?.seated).toBe(false)
  })
})

describe('who sees what', () => {
  it('the roster and the shortfall go to the host and the TV; a guest gets only what concerns them', () => {
    const t = party('Mia')
    const anna = t.sit('Anna')
    expect(t.phone(anna)).toEqual({ pack: 'Quick Derby', rounds: 3, host: 'Mia', seated: true, full: false, hosting: null })
    const host = t.room.snapshotFor(t.room.host.id)
    expect(host.you).toMatchObject({ label: 'Mia' })
    expect(host.party?.hosting).toMatchObject({ playing: true, seated: 2, min: 3, max: 8, missing: 1, testBots: null })
    expect(host.party?.hosting?.seats.slice(0, 3)).toEqual([{ label: 'Mia', host: true }, { label: 'Anna', host: false }, null])
  })

  it("the host's phone gets the same task and the same locked entry as every player, and no result before it is shown", () => {
    const t = party('Mia')
    const anna = t.sit('Anna')
    const bo = t.sit('Bo')
    t.room.start()
    const before = t.room.snapshotFor(t.room.host.id)
    expect(before.game?.round?.task).toEqual(t.room.snapshotFor(anna.id).game?.round?.task)
    for (const [id, position] of [
      [t.room.host.id, 40],
      [anna.id, 30],
      [bo.id, 50],
    ] as const)
      expect(t.room.submit(id, 0, { position })).toMatchObject({ ok: true })
    const closed = t.room.snapshotFor(t.room.host.id)
    expect(closed.phase).toBe('round-closed')
    expect(closed.game?.round?.yours).toMatchObject({ position: 40 })
    expect(closed.game?.points?.reveal).toBeNull()
    expect(JSON.stringify(closed)).not.toMatch(/"position":(30|50)/)
  })
})

describe('test bots, on dev alone', () => {
  it('take the free seats and no more, count towards the three, and play', () => {
    const t = party('Mia', { devTools: true })
    const free = () => t.room.snapshotFor(t.room.host.id).party?.hosting?.testBots
    expect(free()).toBe(7)
    expect(t.room.addServerBots(2, 5001)).toEqual({ ok: true, added: 2 })
    expect(free()).toBe(5)
    expect(t.room.start()).toEqual({ ok: true })
    t.playOut()
    expect(t.room.addServerBots(50, 5001)).toEqual({ ok: true, added: 5 })
    expect(free()).toBe(0)
    expect(t.room.addServerBots(1, 5001)).toEqual({ ok: false, error: 'room-full' })
    expect(t.seats()).toEqual(['Mia', 'Bot 1', 'Bot 2', 'Bot 3', 'Bot 4', 'Bot 5', 'Bot 6', 'Bot 7'])
  })
})
