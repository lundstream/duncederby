/**
 * The Party preset and playlists, through the real Room with a fake clock and the three real games
 * (fixtures may name games): names, the fixed roster, the Points format over a mixed playlist, a
 * round without enough entries, the end, Stream playlists, validation, and names kept out of the log.
 */
import { describe, expect, it } from 'vitest'
import halfBaked from '../../games/half-baked/server.ts'
import judge, { judgeTask } from '../../games/judge-rule/server.ts'
import think, { thinkTask } from '../../games/think-alike/server.ts'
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

function party(names: string[], playlist = MIXED) {
  const h = harness({ games: GAMES })
  const room = new Room('BCDF', h.deps, { mode: 'rehearsal', preset: 'party', playlist, controlSecret: newSecret() })
  room.setConnected(room.host, true)
  const ids: string[] = []
  names.forEach((n, i) => {
    const j = room.join(token(i + 1), 100)
    if (!j.ok) throw new Error(j.error)
    room.setConnected(j.player, true)
    expect(room.setName(j.player, n)).toMatchObject({ ok: true })
    ids.push(j.player.id)
  })
  const round = () => room.stageSnapshot().game?.round
  const reveal = () => {
    h.tick(1000)
    expect(room.advance()).toMatchObject({ ok: true })
    return room.stageSnapshot().game?.points?.reveal
  }
  const next = () => {
    h.tick(1000)
    return room.advance()
  }
  return { h, room, ids, round, reveal, next }
}

describe('the Party preset', () => {
  it('asks for names, allows duplicates with a visible number, and never logs them', () => {
    const t = party(['Anna', 'Bo', 'Anna', 'Cid'])
    const labels = t.room.stageSnapshot().names
    expect(labels).toEqual(['Anna', 'Bo', 'Anna (2)', 'Cid'])
    expect(t.room.stageSnapshot()).toMatchObject({ preset: 'party', format: 'points' })
    const log = JSON.stringify(t.h.log.events)
    for (const n of ['Anna', 'Bo', 'Cid']) expect(log).not.toContain(n)
  })

  it('never shows two participants with the same label, whatever numbers they type', () => {
    const three = party(['Anna', 'Anna', 'Anna (2)'], ['half-baked'])
    expect(three.room.stageSnapshot().names).toEqual(['Anna', 'Anna (2)', 'Anna (2) (2)'])
    const four = party(['Anna', 'Anna', 'Anna (2)', 'Anna (3)'], ['half-baked'])
    expect(four.room.stageSnapshot().names).toEqual(['Anna', 'Anna (2)', 'Anna (2) (2)', 'Anna (3)'])
    // The same labels, still one to one, in the released rows and the standings.
    four.room.start()
    const r = four.round()
    for (const [i, id] of four.ids.entries()) four.room.submit(id, r?.played as number, { position: 30 + i })
    const rv = four.reveal()
    const labels = four.room.stageSnapshot().names ?? []
    expect(new Set(rv?.rows.map((x) => x.label))).toEqual(new Set(labels))
    expect(new Set(four.room.stageSnapshot().game?.points?.standings.map((s) => s.label))).toEqual(new Set(labels))
    expect(new Set(labels).size).toBe(4)
  })

  it('never renames anyone who is in the room already', () => {
    const t = party(['Anna', 'Anna'], ['half-baked'])
    const names = () => t.room.stageSnapshot().names
    // The organizer plays too and has the same name: the last to come gets the number.
    expect(t.room.setHostPlays('Anna')).toMatchObject({ ok: true, label: 'Anna (3)' })
    expect(names()).toEqual(['Anna (3)', 'Anna', 'Anna (2)'])
    // Anna becomes Bo: Anna (2) stays Anna (2), and giving the same name again changes nothing.
    const [first, second] = t.ids.map((id) => t.room.player(id)) as [NonNullable<ReturnType<Room['player']>>, NonNullable<ReturnType<Room['player']>>]
    expect(t.room.setName(first, 'Bo')).toMatchObject({ ok: true, label: 'Bo' })
    expect(t.room.setName(second, 'Anna')).toMatchObject({ ok: true, label: 'Anna (2)' })
    expect(names()).toEqual(['Anna (3)', 'Bo', 'Anna (2)'])
    t.room.setHostPlays(null)
    expect(names()).toEqual(['Bo', 'Anna (2)'])
    // Test bots are named last, around a name somebody typed.
    t.room.setName(first, 'Bot 1')
    t.room.addServerBots(2, 100)
    expect(names()).toEqual(['Bot 1', 'Anna (2)', 'Bot 1 (2)', 'Bot 2'])
  })

  it('keeps typed names and generated labels apart, and leaves the Stream labels as they are', () => {
    const t = party(['Lurker #3', 'Bo'], ['half-baked'])
    const j = t.room.join(token(9), 100)
    if (!j.ok) throw new Error(j.error)
    expect(j.player.label).toBe('Lurker #3 (2)')
    const h = harness({ games: GAMES })
    const stream = new Room('BCDF', h.deps, { mode: 'rehearsal', preset: 'stream', playlist: ['half-baked'], controlSecret: newSecret() })
    const labels = [1, 2, 3].map((i) => {
      const v = stream.join(token(i), 100)
      return v.ok ? v.player.label : ''
    })
    stream.addServerBots(2, 100)
    expect(labels).toEqual(['Lurker #1', 'Lurker #2', 'Lurker #3'])
    expect([...stream.allPlayers()].map((p) => p.label)).toEqual(['Host', 'Lurker #1', 'Lurker #2', 'Lurker #3', 'Bot 1', 'Bot 2'])
  })

  it('plays a mixed playlist of all three games, with a tied round and a "No entry", then the end', () => {
    const t = party(['Anna', 'Bo', 'Anna', 'Cid'])
    const [a, b, a2, c] = t.ids as [string, string, string, string]
    expect(t.room.start()).toEqual({ ok: true })

    // Round 1, Half Baked: Anna and Anna (2) cut at the same place (a tie), Bo misses, Cid cuts badly.
    let r = t.round()
    expect(r?.game).toBe('half-baked')
    const cake = (halfBaked.task(r?.seed as number) as { cake: { width: number } }).cake
    const best = Math.round(cake.width / 2)
    t.room.submit(a, r?.played as number, { position: best })
    t.room.submit(a2, r?.played as number, { position: best })
    t.room.submit(c, r?.played as number, { position: 1 })
    t.h.tick(15_501)
    let rv = t.reveal()
    expect(rv?.counted).toBe(true)
    // Roster of 4: the tied pair shares 3 and 2 (2.5 each), Cid 1, Bo no entry 0.
    expect(rv?.rows.map((x) => [x.label, x.place, x.points])).toEqual([
      ['Anna', 1, '2.5'],
      ['Anna (2)', 1, '2.5'],
      ['Cid', 3, '1'],
      ['Bo', null, '0'],
    ])
    expect(rv?.last).toBe(false)
    expect(t.next()).toMatchObject({ ok: true })

    // Round 2, The Judge's Rule: everyone calls and answers; the right answers rank first.
    r = t.round()
    expect(r?.game).toBe('judge-rule')
    const verdicts = judgeTask(r?.seed as number).puzzle.finals.map(([, y]) => y)
    const answer = (id: string, right: number) => {
      t.room.act(id, r?.played as number, { type: 'call' })
      verdicts.forEach((v, i) => t.room.act(id, r?.played as number, { type: 'answer', index: i, yes: i < right ? v : !v }))
      t.room.submit(id, r?.played as number, {})
    }
    answer(b, 3)
    answer(c, 2)
    answer(a, 1)
    answer(a2, 0)
    expect(t.room.phase).toBe('round-closed')
    rv = t.reveal()
    expect(rv?.rows.map((x) => [x.label, x.points])).toEqual([
      ['Bo', '3'],
      ['Cid', '2'],
      ['Anna', '1'],
      ['Anna (2)', '0'],
    ])
    t.next()

    // Round 3, Think Like Everyone Else: three vote the same picture, one another.
    r = t.round()
    expect(r?.game).toBe('think-alike')
    const pics = thinkTask(r?.seed as number).pictures
    for (const id of [a, b, c]) t.room.submit(id, r?.played as number, { picture: pics[0]?.id })
    t.room.submit(a2, r?.played as number, { picture: pics[1]?.id })
    rv = t.reveal()
    expect(rv?.counted).toBe(true)
    expect(rv?.last).toBe(true)
    // The three with the same picture tie for first: (3 + 2 + 1) / 3 = 2 each; the odd one 0.
    expect(rv?.rows.map((x) => [x.label, x.points])).toEqual([
      ['Anna', '2'],
      ['Bo', '2'],
      ['Cid', '2'],
      ['Anna (2)', '0'],
    ])

    // The end: totals Anna 5.5, Bo 5, Cid 5, Anna (2) 2.5. Anna wins; Anna (2) wears the cap.
    expect(t.next()).toMatchObject({ ok: true })
    expect(t.room.phase).toBe('finished')
    const pv = t.room.stageSnapshot().game?.points
    expect(pv?.standings.map((s) => [s.label, s.total, s.place])).toEqual([
      ['Anna', '5.5', 1],
      ['Bo', '5', 2],
      ['Cid', '5', 2],
      ['Anna (2)', '2.5', 4],
    ])
    expect(pv?.end).toEqual({ winners: ['Anna'], cap: 'Anna (2)', sharedLast: false, allEqual: false })
    // Each phone has its own line.
    expect(t.room.snapshotFor(a2).game?.points?.you).toMatchObject({ total: '2.5', place: 4 })
  })

  it('gives no points to anyone when a round has fewer valid entries than its game needs, and moves on', () => {
    const t = party(['Anna', 'Bo', 'Cid', 'Dee'], ['think-alike', 'half-baked'])
    const [a, b] = t.ids as [string, string]
    expect(t.room.start()).toEqual({ ok: true })
    const r = t.round()
    const pics = thinkTask(r?.seed as number).pictures
    // Four players start, only two vote: Think Like Everyone Else needs three.
    t.room.submit(a, r?.played as number, { picture: pics[0]?.id })
    t.room.submit(b, r?.played as number, { picture: pics[0]?.id })
    t.h.tick(30_501)
    const rv = t.reveal()
    expect(rv).toMatchObject({ counted: false, entries: 2, minEntries: 3 })
    expect(rv?.rows.every((x) => x.points === '0')).toBe(true)
    expect(t.room.stageSnapshot().game?.points?.standings.every((s) => s.total === '0')).toBe(true)
    // The playlist moves on (no replay): the next round is the next game.
    expect(t.next()).toMatchObject({ ok: true })
    expect(t.round()?.game).toBe('half-baked')
    expect(t.h.log.events.find((e) => e.type === 'points_round')).toMatchObject({ counted: false, entries: 2, minEntries: 3 })
  })

  it('draws nobody for a shared last place, and puts the cap on nobody when everyone is equal', () => {
    // One Half Baked round where two miss: they share last place (0 each).
    const shared = party(['Anna', 'Bo', 'Cid'], ['half-baked'])
    shared.room.start()
    const r = shared.round()
    shared.room.submit(shared.ids[0] as string, r?.played as number, { position: 5 })
    shared.h.tick(15_501)
    shared.reveal()
    shared.next()
    expect(shared.room.stageSnapshot().game?.points?.end).toEqual({ winners: ['Anna'], cap: null, sharedLast: true, allEqual: false })

    // Nobody enters: everyone has 0, nobody wears the cap.
    const equal = party(['Anna', 'Bo', 'Cid'], ['half-baked'])
    equal.room.start()
    equal.h.tick(15_501)
    equal.reveal()
    equal.next()
    expect(equal.room.stageSnapshot().game?.points?.end).toMatchObject({ cap: null, allEqual: true })
  })

  it('lets the organizer play too, in the fixed roster, and leaves out anyone who joins later', () => {
    const t = party(['Anna', 'Bo'], ['half-baked'])
    expect(t.room.setHostPlays('Org')).toMatchObject({ ok: true, label: 'Org' })
    expect(t.room.stageSnapshot().names).toEqual(['Org', 'Anna', 'Bo'])
    t.room.start()
    const late = t.room.join(token(9), 100)
    if (!late.ok) throw new Error(late.error)
    t.room.setConnected(late.player, true)
    expect(t.room.controlSnapshot(1).hostPlays).toBe(true)
    expect(t.room.phase).toBe('round-open')
    expect(t.room.submit(t.room.host.id, t.round()?.played as number, { position: 3 })).toMatchObject({ ok: true })
    expect(t.room.submit(late.player.id, t.round()?.played as number, { position: 3 })).toMatchObject({ ok: false, error: 'not-playing' })
    expect(t.room.snapshotFor(late.player.id).game?.points?.you).toBeNull()
  })

  it('validates the playlist before starting: the format, and a roster large enough for every game', () => {
    const small = party(['Anna', 'Bo'], ['think-alike'])
    expect(small.room.start()).toEqual({ ok: false, error: 'roster-too-small' })
    const h = harness({ games: GAMES })
    const stream = new Room('BCDF', h.deps, { mode: 'rehearsal', preset: 'stream', playlist: ['think-alike'], controlSecret: newSecret() })
    stream.setConnected(stream.host, true)
    const j = stream.join(token(1), 100)
    if (j.ok) stream.setConnected(j.player, true)
    expect(stream.start()).toEqual({ ok: false, error: 'no-game' })
  })
})

describe('a playing organizer in Points (Half Baked)', () => {
  /** The cake of the open round, its best boundary, and the pixel deviation at any boundary. */
  function cakeOf(seed: number) {
    const cake = (halfBaked.task(seed) as { cake: { width: number; prefix: Int32Array; area: number } }).cake
    const dev = (p: number) => Math.abs(2 * (cake.prefix[p] as number) - cake.area)
    let best = 0
    for (let p = 0; p <= cake.width; p++) if (dev(p) < dev(best)) best = p
    // A second boundary, clearly worse than the best one, on the wider side.
    const other = best + 9 <= cake.width ? best + 9 : best - 9
    return { cake, best, other, dev }
  }
  /** The non-empty bins of the reveal's spread: position -> count. */
  const bins = (spread: readonly number[]) => Object.fromEntries(spread.flatMap((n, p) => (n ? [[p, n]] : [])))

  it('is in the roster, the submissions, the spread, the ranking and the points', () => {
    const t = party(['Anna', 'Bo'], ['half-baked'])
    expect(t.room.setHostPlays('Org')).toMatchObject({ ok: true, label: 'Org' })
    expect(t.room.start()).toEqual({ ok: true })
    const r = t.round()
    expect(r?.playerCount).toBe(3)
    const { best, other, dev } = cakeOf(r?.seed as number)
    expect(dev(other)).toBeGreaterThan(dev(best))
    // The organizer alone on the best boundary; Anna and Bo together on the other one.
    expect(t.room.submit(t.room.host.id, r?.played as number, { position: best })).toMatchObject({ ok: true })
    t.room.submit(t.ids[0] as string, r?.played as number, { position: other })
    t.room.submit(t.ids[1] as string, r?.played as number, { position: other })
    expect(t.room.phase).toBe('round-closed')
    const rv = t.reveal()
    const show = rv?.show as { spread: number[]; optimum: { position: number } }
    // The histogram counts all three cuts, the organizer's included (Points passes no Host to the game).
    expect(bins(show.spread)).toEqual({ [best]: 1, [other]: 2 })
    expect(show.spread.reduce((a, b) => a + b, 0)).toBe(3)
    expect(show.optimum.position).toBe(best)
    // Rows, places and points: a roster of 3 gives 2, 1, 0; the tie at place 2 shares (1 + 0) / 2.
    expect(rv?.rows.map((x) => [x.label, x.place, x.points, (x.entry as { position: number }).position])).toEqual([
      ['Org', 1, '2', best],
      ['Anna', 2, '0.5', other],
      ['Bo', 2, '0.5', other],
    ])
    expect(t.room.stageSnapshot().game?.points?.standings.map((s) => [s.label, s.total, s.place])).toEqual([
      ['Org', '2', 1],
      ['Anna', '0.5', 2],
      ['Bo', '0.5', 2],
    ])
    expect(t.h.log.events.find((e) => e.type === 'points_round')).toMatchObject({ counted: true, entries: 3, roster: 3 })
  })

  it('is not in any of them when the organizer does not play', () => {
    const t = party(['Anna', 'Bo'], ['half-baked'])
    expect(t.room.start()).toEqual({ ok: true })
    const r = t.round()
    expect(r?.playerCount).toBe(2)
    const { best, other } = cakeOf(r?.seed as number)
    expect(t.room.submit(t.room.host.id, r?.played as number, { position: best })).toMatchObject({ ok: false, error: 'not-playing' })
    t.room.submit(t.ids[0] as string, r?.played as number, { position: best })
    t.room.submit(t.ids[1] as string, r?.played as number, { position: other })
    const rv = t.reveal()
    const show = rv?.show as { spread: number[] }
    expect(bins(show.spread)).toEqual({ [best]: 1, [other]: 1 })
    expect(rv?.rows.map((x) => [x.label, x.place, x.points])).toEqual([
      ['Anna', 1, '1'],
      ['Bo', 2, '0'],
    ])
    expect(t.room.stageSnapshot().game?.points?.standings.map((s) => [s.label, s.total])).toEqual([
      ['Anna', '1'],
      ['Bo', '0'],
    ])
  })
})

describe('Stream playlists', () => {
  it('play the qualifying rounds through the entries before the last, and the final on the last', () => {
    const h = harness({ games: GAMES })
    const room = new Room('BCDF', h.deps, { mode: 'rehearsal', preset: 'stream', playlist: ['judge-rule', 'half-baked'], controlSecret: newSecret() })
    room.setConnected(room.host, true)
    const ids: string[] = []
    for (let i = 1; i <= 4; i++) {
      const j = room.join(token(i), 100)
      if (!j.ok) throw new Error(j.error)
      room.setConnected(j.player, true)
      ids.push(j.player.id)
    }
    expect(room.stageSnapshot().names).toBeNull()
    room.start()
    expect(room.stageSnapshot().game?.round?.game).toBe('judge-rule')
    // Only one viewer enters: one viewer is left, so the rules skip to the final, which plays the last entry.
    const r = room.stageSnapshot().game?.round
    room.act(ids[0] as string, r?.played as number, { type: 'call' })
    room.act(ids[0] as string, r?.played as number, { type: 'answer', index: 0, yes: true })
    room.submit(ids[0] as string, r?.played as number, {})
    h.tick(80_501)
    h.tick(1000)
    room.advance()
    expect(room.stageSnapshot().game?.reveal?.next).toBe('final')
    h.tick(1000)
    room.advance()
    expect(room.phase).toBe('final-open')
    expect(room.stageSnapshot().game?.round?.game).toBe('half-baked')
  })
})
