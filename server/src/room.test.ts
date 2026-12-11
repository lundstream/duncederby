import { generateCake } from '@duncederby/shared/half-baked/cake.ts'
import { ADVANCE_COOLDOWN_MS, ABSENT_DROP_MS, GRACE_MS, ROUND_MS } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { FORBIDDEN_LOG_KEYS } from './event-log.ts'
import { Room } from './room.ts'
import { harness, positionsFor, roomWithViewers, token } from './test-helpers.ts'

const SPACE = ADVANCE_COOLDOWN_MS + 1

function openRound(room: Room): { played: number; cakeSeed: number } {
  const r = room.snapshotFor(room.host.id).game?.round
  if (!r || !r.open) throw new Error(`no open round (phase ${room.phase})`)
  return { played: r.played, cakeSeed: r.cakeSeed }
}

describe('room: lobby and start', () => {
  it('needs at least one viewer to start', () => {
    const h = harness()
    const room = new Room('BCDF', token(0), h.deps)
    expect(room.start()).toEqual({ ok: false, error: 'no-viewers' })
    expect(room.phase).toBe('lobby')
  })

  it('counts viewers who left the lobby less than two minutes ago, not longer', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 3)
    const p = room.player(viewers[0] as string)!
    room.setConnected(p, false)
    h.tick(ABSENT_DROP_MS - 1000)
    expect(room.eligibleViewers()).toHaveLength(3)
    h.tick(2000)
    expect(room.eligibleViewers()).toHaveLength(2)
    expect(room.snapshotFor(room.host.id).viewersJoined).toBe(2)
  })

  it('refuses the host device as a viewer and a full room', () => {
    const h = harness()
    const room = new Room('BCDF', token(0), h.deps)
    expect(room.join(token(0), 10)).toEqual({ ok: false, error: 'host-device' })
    expect(room.join(token(1), 2).ok).toBe(true)
    expect(room.join(token(2), 2)).toEqual({ ok: false, error: 'room-full' })
    // A known device always gets back in, even when the room is full.
    expect(room.join(token(1), 2).ok).toBe(true)
  })
})

describe('room: a round', () => {
  it('opens with a 15 second clock, closes at the deadline plus the grace, and reveals only on the space bar', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 3)
    expect(room.start()).toEqual({ ok: true })
    expect(room.phase).toBe('round-open')
    const snap = room.snapshotFor(viewers[0] as string)
    expect(snap.you.status).toBe('playing')
    expect(snap.game?.round).toMatchObject({
      kind: 'qualifying',
      number: 1,
      open: true,
      endsInMs: ROUND_MS,
      durationMs: ROUND_MS,
      youPlay: true,
      yourCut: null,
    })
    h.tick(ROUND_MS + GRACE_MS - 1)
    expect(room.phase).toBe('round-open')
    h.tick(1)
    expect(room.phase).toBe('round-closed')
    // Nothing is revealed until the Host advances.
    for (const id of [room.host.id, ...viewers]) {
      const s = room.snapshotFor(id)
      expect(s.game?.reveal).toBeNull()
      expect(s.you.lastResult).toBeNull()
    }
    h.tick(SPACE)
    expect(room.advance()).toEqual({ ok: true })
    expect(room.phase).toBe('revealed')
    expect(room.snapshotFor(room.host.id).game?.reveal).not.toBeNull()
  })

  it('ignores a second press of the space bar that comes too soon', () => {
    const h = harness()
    const { room } = roomWithViewers(h, 2)
    room.start()
    h.tick(ROUND_MS + GRACE_MS)
    expect(room.advance()).toEqual({ ok: false, error: 'too-soon' })
    h.tick(SPACE)
    expect(room.advance()).toEqual({ ok: true })
    expect(room.advance()).toEqual({ ok: false, error: 'too-soon' })
    expect(room.phase).toBe('revealed')
  })

  it('scores a cut on the server from the position, keeps confirmed cuts final and rejects bad cuts', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 3)
    room.start()
    const { played, cakeSeed } = openRound(room)
    const cake = generateCake(cakeSeed)
    const [a, b] = viewers as [string, string]
    expect(room.cut(a, played, 10)).toEqual({ ok: true, played, position: 10 })
    // Confirmed cuts are final: a second cut returns the first.
    expect(room.cut(a, played, 40)).toEqual({ ok: true, played, position: 10 })
    expect(room.cut(b, played + 1, 10)).toEqual({ ok: false, error: 'wrong-round' })
    expect(room.cut(b, played, -1)).toEqual({ ok: false, error: 'invalid-cut' })
    expect(room.cut(b, played, cake.width + 1)).toEqual({ ok: false, error: 'invalid-cut' })
    expect(room.cut(b, played, 1.5)).toEqual({ ok: false, error: 'invalid-cut' })
    expect(room.snapshotFor(a).game?.round?.yourCut).toEqual({ position: 10 })
    const logged = h.log.events.find((e) => e.type === 'cut')
    expect(logged).toMatchObject({ player: a, position: 10, left: cake.prefix[10], right: cake.area - (cake.prefix[10] as number), timeMs: 0 })
  })

  it('accepts a cut within the grace after the shown deadline, not after it', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 2)
    room.start()
    const { played } = openRound(room)
    h.tick(ROUND_MS + GRACE_MS - 10)
    expect(room.cut(viewers[0] as string, played, 5).ok).toBe(true)
    h.tick(10)
    expect(room.phase).toBe('round-closed')
    expect(room.cut(viewers[1] as string, played, 5)).toEqual({ ok: false, error: 'wrong-phase' })
  })

  it('closes early when every player, the Host included, has cut', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 2)
    room.start()
    const { played } = openRound(room)
    room.cut(viewers[0] as string, played, 5)
    room.cut(viewers[1] as string, played, 6)
    expect(room.phase).toBe('round-open')
    room.cut(room.host.id, played, 7)
    expect(room.phase).toBe('round-closed')
    expect(h.log.events.find((e) => e.type === 'round_closed')).toMatchObject({ early: true, cuts: 2, missed: 0, hostCut: true })
  })
})

describe('room: a whole game', () => {
  it('plays 8 viewers through three rounds and the final, then a rematch with everyone connected', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 8)
    room.start()
    const plan: number[] = []
    let guard = 0
    while (room.phase === 'round-open') {
      const { played, cakeSeed } = openRound(room)
      const pos = positionsFor(cakeSeed)
      const snap = room.snapshotFor(room.host.id)
      // Viewer i cuts i columns away from the best cut; the Host is worst of all.
      viewers.forEach((id, i) => {
        if (room.statusOf(room.player(id)!) === 'playing') room.cut(id, played, pos.away(i))
      })
      room.cut(room.host.id, played, pos.away(30))
      expect(room.phase).toBe('round-closed')
      h.tick(SPACE)
      room.advance()
      const reveal = room.snapshotFor(room.host.id).game?.reveal
      expect(reveal).toBeTruthy()
      plan.push(reveal!.advancing)
      expect(reveal!.hostSaved).toBe(true)
      expect(reveal!.places).toBe(snap.game?.round?.places)
      h.tick(SPACE)
      room.advance()
      if (++guard > 10) throw new Error('too many rounds')
    }
    expect(plan).toEqual([4, 2, 1])
    expect(room.phase).toBe('final-open')
    const challenger = viewers[0] as string
    expect(room.snapshotFor(challenger).you.status).toBe('challenger')
    expect(room.snapshotFor(viewers[5] as string).you.status).toBe('out')
    const { played, cakeSeed } = openRound(room)
    const pos = positionsFor(cakeSeed)
    expect(room.cut(viewers[5] as string, played, 3)).toEqual({ ok: false, error: 'not-playing' })
    room.cut(challenger, played, pos.away(5))
    room.cut(room.host.id, played, pos.away(1))
    expect(room.phase).toBe('final-closed')
    expect(room.snapshotFor(room.host.id).game?.final).toBeNull()
    h.tick(SPACE)
    room.advance()
    expect(room.phase).toBe('finished')
    const final = room.snapshotFor(challenger).game?.final
    expect(final).toMatchObject({ winner: 'host', capOn: 'challenger', reason: 'closer', hostSaves: 3 })
    expect(room.snapshotFor(challenger).you.lastResult).toMatchObject({ kind: 'final', advanced: false })

    // A late joiner spectates now and plays in the rematch.
    const late = room.join(token(99), 100)
    expect(late.ok).toBe(true)
    if (!late.ok) return
    room.setConnected(late.player, true)
    expect(room.snapshotFor(late.player.id).you.status).toBe('late')
    h.tick(SPACE)
    expect(room.playAgain()).toEqual({ ok: true })
    expect(room.phase).toBe('round-open')
    expect(room.snapshotFor(late.player.id).you.status).toBe('playing')
    expect(room.snapshotFor(viewers[5] as string).you.status).toBe('playing')
    const started = h.log.events.filter((e) => e.type === 'game_started')
    expect(started).toHaveLength(2)
    expect(started[1]).toMatchObject({ n: 9, rematchOf: started[0]?.game })
    expect(h.log.events.find((e) => e.type === 'play_again')).toMatchObject({ previousGame: started[0]?.game, game: started[1]?.game })
  })

  it('marks a viewer who joins during a game as late: not playing, not cutting, counted apart', () => {
    const h = harness()
    const { room } = roomWithViewers(h, 3)
    room.start()
    const late = room.join(token(50), 100)
    if (!late.ok) throw new Error('join failed')
    room.setConnected(late.player, true)
    const snap = room.snapshotFor(late.player.id)
    expect(snap.you.status).toBe('late')
    expect(snap.game?.round?.youPlay).toBe(false)
    expect(snap.lateViewers).toBe(1)
    expect(room.cut(late.player.id, snap.game?.round?.played ?? 0, 5)).toEqual({ ok: false, error: 'not-playing' })
    expect(h.log.events.find((e) => e.type === 'viewer_joined' && e.player === late.player.id)).toMatchObject({ late: true })
  })

  it('replays a round nobody cut, on a new cake, and says so in the reveal', () => {
    const h = harness()
    const { room } = roomWithViewers(h, 8)
    room.start()
    const first = openRound(room)
    room.cut(room.host.id, first.played, 5)
    h.tick(ROUND_MS + GRACE_MS)
    h.tick(SPACE)
    room.advance()
    const reveal = room.snapshotFor(room.host.id).game?.reveal
    expect(reveal).toMatchObject({ replay: true, advancing: 0, eliminated: 0, cutCount: 0, missedCount: 8, hostSaved: false })
    h.tick(SPACE)
    room.advance()
    const second = openRound(room)
    expect(second.played).toBe(first.played + 1)
    expect(second.cakeSeed).not.toBe(first.cakeSeed)
    expect(room.snapshotFor(room.host.id).game?.round).toMatchObject({ number: 1, replay: true })
    expect(h.log.events.some((e) => e.type === 'nobody_cut')).toBe(true)
  })

  it('shows every cut line when 8 or fewer viewers cut, and the spread otherwise', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 12)
    room.start()
    const { played, cakeSeed } = openRound(room)
    const pos = positionsFor(cakeSeed)
    viewers.forEach((id, i) => room.cut(id, played, pos.away(i)))
    h.tick(ROUND_MS + GRACE_MS)
    h.tick(SPACE)
    room.advance()
    const r1 = room.snapshotFor(room.host.id).game?.reveal
    expect(r1?.lines).toBeNull()
    expect(r1?.spread.reduce((a, b) => a + b, 0)).toBe(12)
    expect(r1?.cutCount).toBe(12)
    h.tick(SPACE)
    room.advance()
    // Round 2: six remain, five cut: lines for each of them, the advancing ones marked.
    const r2open = openRound(room)
    const pos2 = positionsFor(r2open.cakeSeed)
    const stillIn = viewers.filter((id) => room.statusOf(room.player(id)!) === 'playing')
    stillIn.slice(0, 5).forEach((id, i) => room.cut(id, r2open.played, pos2.away(i)))
    h.tick(ROUND_MS + GRACE_MS)
    h.tick(SPACE)
    room.advance()
    const r2 = room.snapshotFor(room.host.id).game?.reveal
    expect(r2?.lines).toHaveLength(5)
    expect(r2?.lines?.filter((l) => l.advanced)).toHaveLength(3)
    expect(r2?.missedCount).toBe(1)
  })

  it('shows every cut line in the round that decides the Challenger, however many cut', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 20)
    room.start()
    let deciding = null
    for (let guard = 0; guard < 5 && room.phase === 'round-open'; guard++) {
      const { played, cakeSeed } = openRound(room)
      const pos = positionsFor(cakeSeed)
      viewers.forEach((id, i) => {
        if (room.statusOf(room.player(id)!) === 'playing') room.cut(id, played, pos.away(i % 9))
      })
      h.tick(ROUND_MS + GRACE_MS)
      h.tick(SPACE)
      room.advance()
      const reveal = room.snapshotFor(room.host.id).game?.reveal
      if (reveal?.next === 'final') deciding = reveal
      h.tick(SPACE)
      room.advance()
    }
    expect(deciding).not.toBeNull()
    expect(deciding?.lines?.length).toBe(deciding?.cutCount)
    expect(deciding?.lines?.filter((l) => l.advanced)).toHaveLength(1)
  })

  it('tells each viewer their own result at the reveal, including a lost draw', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 8)
    room.start()
    const { played, cakeSeed } = openRound(room)
    const pos = positionsFor(cakeSeed)
    // Two clear, six on the same position: 6 tied for 2 spots.
    viewers.forEach((id, i) => room.cut(id, played, i < 2 ? pos.away(i) : pos.away(5)))
    h.tick(ROUND_MS + GRACE_MS)
    h.tick(SPACE)
    room.advance()
    const reveal = room.snapshotFor(room.host.id).game?.reveal
    expect(reveal?.tie).toEqual({ tied: 6, spots: 2, method: 'random-draw', drawFrom: 6, drawSpots: 2 })
    const drawn = viewers.slice(2).map((id) => room.snapshotFor(id).game?.reveal?.you?.drawn)
    expect(drawn.filter((d) => d === 'won')).toHaveLength(2)
    expect(drawn.filter((d) => d === 'lost')).toHaveLength(4)
    expect(h.log.events.find((e) => e.type === 'draw')).toMatchObject({ spots: 2, drawSpots: 2 })
    const out = viewers.find((id) => room.snapshotFor(id).game?.reveal?.you?.drawn === 'lost') as string
    expect(room.snapshotFor(out).you).toMatchObject({ status: 'out', lastResult: { kind: 'qualifying', number: 1, advanced: false } })
  })

  it('never writes tokens or other personal data to the log', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 4)
    room.start()
    const { played } = openRound(room)
    for (const id of viewers) room.cut(id, played, 4)
    h.tick(ROUND_MS + GRACE_MS)
    const text = JSON.stringify(h.log.events)
    for (let i = 0; i <= 4; i++) expect(text).not.toContain(token(i))
    for (const e of h.log.events) for (const k of FORBIDDEN_LOG_KEYS) expect(Object.keys(e)).not.toContain(k)
  })
})
