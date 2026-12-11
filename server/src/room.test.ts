import { generateCake } from '../../games/half-baked/cake.ts'
import { ADVANCE_COOLDOWN_MS, ABSENT_DROP_MS, GRACE_MS } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { summarizeGames } from '@duncederby/shared/stats.ts'
import { FORBIDDEN_LOG_KEYS } from './event-log.ts'
import type { Room } from './room.ts'
import { ROUND_MS, cut, harness, newRoom, positionsFor, roomWithViewers, token } from './test-helpers.ts'

const SPACE = ADVANCE_COOLDOWN_MS + 1

function openRound(room: Room): { played: number; seed: number; cakeSeed: number } {
  const r = room.snapshotFor(room.host.id).game?.round
  if (!r?.open) throw new Error(`no open round (phase ${room.phase})`)
  return { played: r.played, seed: r.seed, cakeSeed: r.seed }
}

describe('room: lobby and start', () => {
  it('needs at least one viewer to start', () => {
    const h = harness()
    const room = newRoom(h)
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
    const room = newRoom(h)
    room.registerHostDevice(token(0))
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
      yours: null,
    })
    h.tick(ROUND_MS + GRACE_MS)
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
    h.tick(ROUND_MS + GRACE_MS + 1)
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
    expect(cut(room, a, played, 10)).toEqual({ ok: true, played, position: 10 })
    // Confirmed cuts are final: a second cut returns the first.
    expect(cut(room, a, played, 40)).toEqual({ ok: true, played, position: 10 })
    expect(cut(room, b, played + 1, 10)).toEqual({ ok: false, error: 'wrong-round' })
    expect(cut(room, b, played, -1)).toEqual({ ok: false, error: 'invalid-entry' })
    expect(cut(room, b, played, cake.width + 1)).toEqual({ ok: false, error: 'invalid-entry' })
    expect(cut(room, b, played, 1.5)).toEqual({ ok: false, error: 'invalid-entry' })
    expect(room.snapshotFor(a).game?.round?.yours).toEqual({ position: 10 })
    const logged = h.log.events.find((e) => e.type === 'entry')
    expect(logged).toMatchObject({ player: a, position: 10, left: cake.prefix[10], right: cake.area - (cake.prefix[10] as number), timeMs: 0 })
  })

  it('accepts a confirmation that arrives up to 500 ms after zero, and nothing later', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 3)
    room.start()
    const { played } = openRound(room)
    const [a, b, c] = viewers as [string, string, string]
    // Zero on every clock is ROUND_MS after the start; a phone confirms just before it.
    h.tick(ROUND_MS)
    expect(room.snapshotFor(a).game?.round?.endsInMs).toBe(0)
    h.tick(GRACE_MS - 1)
    expect(cut(room, a, played, 5)).toEqual({ ok: true, played, position: 5 })
    // Exactly 500 ms after zero: still counts.
    h.tick(1)
    expect(cut(room, b, played, 6)).toEqual({ ok: true, played, position: 6 })
    expect(room.phase).toBe('round-open')
    // One millisecond later the round closes; nothing more is accepted.
    h.tick(1)
    expect(room.phase).toBe('round-closed')
    expect(cut(room, c, played, 7)).toEqual({ ok: false, error: 'wrong-phase' })
    // An acknowledged cut stays final, before and after the close.
    expect(cut(room, a, played, 40)).toEqual({ ok: false, error: 'wrong-phase' })
    const closed = h.log.events.find((e) => e.type === 'round_closed')
    expect(closed).toMatchObject({ cuts: 2, missed: 1, durationMs: ROUND_MS + GRACE_MS + 1, early: false })
  })

  it('refuses a confirmation that arrives later than 500 ms after zero even if the round has not closed yet', () => {
    // The closing timer can run late on a busy server; the deadline check does not depend on it.
    const h = harness({ schedule: () => () => undefined })
    const { room, viewers } = roomWithViewers(h, 2)
    room.start()
    const { played } = openRound(room)
    h.tick(ROUND_MS + GRACE_MS + 1)
    expect(room.phase).toBe('round-open')
    expect(cut(room, viewers[0] as string, played, 5)).toEqual({ ok: false, error: 'too-late' })
  })

  it('closes early when every player, the Host included, has cut', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 2)
    room.start()
    const { played } = openRound(room)
    cut(room, viewers[0] as string, played, 5)
    cut(room, viewers[1] as string, played, 6)
    expect(room.phase).toBe('round-open')
    cut(room, room.host.id, played, 7)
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
        if (room.statusOf(room.player(id)!) === 'playing') cut(room, id, played, pos.away(i))
      })
      cut(room, room.host.id, played, pos.away(30))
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
    expect(cut(room, viewers[5] as string, played, 3)).toEqual({ ok: false, error: 'not-playing' })
    cut(room, challenger, played, pos.away(5))
    cut(room, room.host.id, played, pos.away(1))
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
    expect(cut(room, late.player.id, snap.game?.round?.played ?? 0, 5)).toEqual({ ok: false, error: 'not-playing' })
    expect(h.log.events.find((e) => e.type === 'viewer_joined' && e.player === late.player.id)).toMatchObject({ late: true })
  })

  it('replays a round nobody cut, on a new cake, and says so in the reveal', () => {
    const h = harness()
    const { room } = roomWithViewers(h, 8)
    room.start()
    const first = openRound(room)
    cut(room, room.host.id, first.played, 5)
    h.tick(ROUND_MS + GRACE_MS + 1)
    h.tick(SPACE)
    room.advance()
    const reveal = room.snapshotFor(room.host.id).game?.reveal
    expect(reveal).toMatchObject({ replay: true, advancing: 0, eliminated: 0, entries: 0, missedCount: 8, hostSaved: false })
    h.tick(SPACE)
    room.advance()
    const second = openRound(room)
    expect(second.played).toBe(first.played + 1)
    expect(second.seed).not.toBe(first.seed)
    expect(room.snapshotFor(room.host.id).game?.round).toMatchObject({ number: 1, replay: true })
    expect(h.log.events.some((e) => e.type === 'nobody_cut')).toBe(true)
  })

  it('shows every cut line when 8 or fewer viewers cut, and the spread otherwise', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 12)
    room.start()
    const { played, cakeSeed } = openRound(room)
    const pos = positionsFor(cakeSeed)
    viewers.forEach((id, i) => cut(room, id, played, pos.away(i)))
    h.tick(ROUND_MS + GRACE_MS + 1)
    h.tick(SPACE)
    room.advance()
    const r1 = room.snapshotFor(room.host.id).game?.reveal
    expect(r1?.lines).toBeNull()
    expect((r1?.show as { spread: number[] } | undefined)?.spread.reduce((a, b) => a + b, 0)).toBe(12)
    expect(r1?.entries).toBe(12)
    h.tick(SPACE)
    room.advance()
    // Round 2: six remain, five cut: lines for each of them, the advancing ones marked.
    const r2open = openRound(room)
    const pos2 = positionsFor(r2open.seed)
    const stillIn = viewers.filter((id) => room.statusOf(room.player(id)!) === 'playing')
    stillIn.slice(0, 5).forEach((id, i) => cut(room, id, r2open.played, pos2.away(i)))
    h.tick(ROUND_MS + GRACE_MS + 1)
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
        if (room.statusOf(room.player(id)!) === 'playing') cut(room, id, played, pos.away(i % 9))
      })
      h.tick(ROUND_MS + GRACE_MS + 1)
      h.tick(SPACE)
      room.advance()
      const reveal = room.snapshotFor(room.host.id).game?.reveal
      if (reveal?.next === 'final') deciding = reveal
      h.tick(SPACE)
      room.advance()
    }
    expect(deciding).not.toBeNull()
    expect(deciding?.lines?.length).toBe(deciding?.entries)
    expect(deciding?.lines?.filter((l) => l.advanced)).toHaveLength(1)
  })

  it('tells each viewer their own result at the reveal, including a lost draw', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 8)
    room.start()
    const { played, cakeSeed } = openRound(room)
    const pos = positionsFor(cakeSeed)
    // Two clear, six on the same position: 6 tied for 2 spots.
    viewers.forEach((id, i) => cut(room, id, played, i < 2 ? pos.away(i) : pos.away(5)))
    h.tick(ROUND_MS + GRACE_MS + 1)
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
    for (const id of viewers) cut(room, id, played, 4)
    h.tick(ROUND_MS + GRACE_MS + 1)
    const text = JSON.stringify(h.log.events)
    for (let i = 0; i <= 4; i++) expect(text).not.toContain(token(i))
    for (const e of h.log.events) for (const k of FORBIDDEN_LOG_KEYS) expect(Object.keys(e)).not.toContain(k)
  })
})

describe('room: who is in a game, and when a round ends', () => {
  it('ends a round early only when the Host and every connected player have confirmed', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 3)
    room.start()
    const { played } = openRound(room)
    const [a, b, c] = viewers as [string, string, string]
    cut(room, a, played, 5)
    cut(room, b, played, 6)
    cut(room, c, played, 7)
    // Every viewer cut, the Host not: the round stays open.
    expect(room.phase).toBe('round-open')
    cut(room, room.host.id, played, 8)
    expect(room.phase).toBe('round-closed')
    expect(h.log.events.find((e) => e.type === 'round_closed')).toMatchObject({ early: true })
  })

  it('never keeps a round open for a disconnected player, and records that player as missed', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 3)
    room.start()
    const { played } = openRound(room)
    const [a, b, c] = viewers as [string, string, string]
    room.setConnected(room.player(a)!, false)
    cut(room, b, played, 6)
    cut(room, room.host.id, played, 8)
    expect(room.phase).toBe('round-open') // c is connected and has not cut
    cut(room, c, played, 7)
    expect(room.phase).toBe('round-closed')
    h.tick(SPACE)
    room.advance()
    expect(room.snapshotFor(a).game?.reveal?.you).toMatchObject({ entry: null, advanced: false })
    expect(h.log.events.find((e) => e.type === 'eliminated')).toMatchObject({ missed: [a] })
  })

  it('closes the round when the last player without a cut disconnects', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 2)
    room.start()
    const { played } = openRound(room)
    const [a, b] = viewers as [string, string]
    cut(room, a, played, 6)
    cut(room, room.host.id, played, 8)
    expect(room.phase).toBe('round-open')
    room.setConnected(room.player(b)!, false)
    expect(room.phase).toBe('round-closed')
  })

  it('enrolls viewers connected at the start or gone less than 2 minutes, and marks the never-connected as absent', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 4)
    const [a, b, c, d] = viewers as [string, string, string, string]
    // d leaves four minutes before the start: not enrolled.
    room.setConnected(room.player(d)!, false)
    h.tick(3 * 60_000)
    // b and c leave a minute before the start: enrolled. b comes back during the game, c never does.
    room.setConnected(room.player(b)!, false)
    room.setConnected(room.player(c)!, false)
    h.tick(60_000)
    room.start()
    const started = h.log.events.find((e) => e.type === 'game_started')
    expect(started?.players).toEqual([a, b, c])
    expect(started?.connected).toEqual([a])
    expect(room.snapshotFor(d).you.status).toBe('late')
    room.setConnected(room.player(b)!, true)
    // Play to the end: the Host and the connected cut, the others miss.
    for (let guard = 0; guard < 8 && room.phase !== 'finished'; guard++) {
      if (room.phase === 'round-open' || room.phase === 'final-open') {
        const { played } = openRound(room)
        for (const id of [a, b]) if (room.snapshotFor(id).game?.round?.youPlay) cut(room, id, played, 4 + guard)
        cut(room, room.host.id, played, 3)
        h.tick(ROUND_MS + GRACE_MS + 1)
      }
      h.tick(SPACE)
      room.advance()
    }
    expect(room.phase).toBe('finished')
    expect(h.log.events.find((e) => e.type === 'game_ended')).toMatchObject({ absent: [c] })
    expect(summarizeGames(h.log.events)[0]).toMatchObject({ n: 3, absent: 1 })
  })

  it('logs the actual duration of every round and, at the final, the wait of each eliminated viewer', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 4)
    room.start()
    // Round 1: everybody cuts after 3 s, closes early.
    let r = openRound(room)
    let pos = positionsFor(r.seed)
    h.tick(3000)
    viewers.forEach((id, i) => cut(room, id, r.played, pos.away(i)))
    cut(room, room.host.id, r.played, pos.away(9))
    h.tick(SPACE)
    room.advance() // reveal: two are out
    const outAt = h.now()
    h.tick(10_000)
    room.advance() // round 2 opens
    r = openRound(room)
    pos = positionsFor(r.seed)
    h.tick(ROUND_MS + GRACE_MS + 1) // nobody cuts: replayed
    h.tick(SPACE)
    room.advance()
    h.tick(SPACE)
    room.advance()
    r = openRound(room)
    pos = positionsFor(r.seed)
    const left = viewers.filter((id) => room.snapshotFor(id).game?.round?.youPlay)
    left.forEach((id, i) => cut(room, id, r.played, pos.away(i)))
    cut(room, room.host.id, r.played, pos.away(0))
    h.tick(SPACE)
    room.advance() // reveal: the Challenger is found
    h.tick(4000)
    room.advance() // the final opens
    const durations = h.log.events.filter((e) => e.type === 'round_closed').map((e) => e.durationMs)
    expect(durations).toEqual([3000, ROUND_MS + GRACE_MS + 1, 0])
    const waits = h.log.events.find((e) => e.type === 'elimination_to_final')?.waits as Record<string, number>
    const out = viewers.filter((id) => !left.includes(id))
    for (const id of out) expect(waits[id]).toBe(h.now() - outAt)
    expect(Object.keys(waits)).toHaveLength(3)
  })

  it('shows nobody a result before the reveal: statuses, remaining and saves wait for it', () => {
    const h = harness()
    const { room, viewers } = roomWithViewers(h, 2)
    room.start()
    const { played, cakeSeed } = openRound(room)
    const pos = positionsFor(cakeSeed)
    const [a, b] = viewers as [string, string]
    cut(room, a, played, pos.away(0))
    cut(room, b, played, pos.away(3))
    cut(room, room.host.id, played, pos.away(10)) // worse than both: a save
    expect(room.phase).toBe('round-closed')
    for (const id of viewers) {
      const s = room.snapshotFor(id)
      expect(s.you.status).toBe('playing')
      expect(s.game?.remaining).toBe(2)
      expect(s.game?.hostSaves).toBe(0)
    }
    const stage = room.stageSnapshot()
    expect(stage.game).toMatchObject({ remaining: 2, hostSaves: 0, reveal: null, final: null, revealAgeMs: null })
    h.tick(SPACE)
    room.advance()
    expect(room.snapshotFor(a).you.status).toBe('challenger')
    expect(room.snapshotFor(b).you.status).toBe('out')
    expect(room.stageSnapshot().game).toMatchObject({ remaining: 1, hostSaves: 1, revealAgeMs: 0 })
    expect(room.stageSnapshot().game?.reveal).toMatchObject({ hostSaved: true, hostSaves: 1 })
  })

  it('admits test bots to Rehearsal rooms only and counts them', () => {
    const h = harness()
    const measured = newRoom(h, 'measured')
    expect(measured.join(token(1), 10, { bot: true })).toEqual({ ok: false, error: 'measured-room' })
    const rehearsal = newRoom(h, 'rehearsal', 'CDFG')
    const bot = rehearsal.join(token(2), 10, { bot: true })
    const person = rehearsal.join(token(3), 10)
    if (!bot.ok || !person.ok) throw new Error('join')
    rehearsal.setConnected(bot.player, true)
    rehearsal.setConnected(person.player, true)
    expect(rehearsal.stageSnapshot()).toMatchObject({ viewersJoined: 2, botsJoined: 1 })
    rehearsal.start()
    expect(rehearsal.stageSnapshot().game).toMatchObject({ n: 2, bots: 1 })
    expect(h.log.events.find((e) => e.type === 'game_started' && e.room === 'CDFG')).toMatchObject({ bots: [bot.player.id], mode: 'rehearsal' })
  })
})
