/**
 * The Judge's Rule in a room, through the server's real Room with a fake clock: private
 * investigation, the call (final, and made by the clock at 60 s), one deadline at 80 s, early close
 * when everyone has locked, entries, ranking and the reveal's picture. Fixtures may name games.
 */
import { describe, expect, it } from 'vitest'
import { newSecret } from '../../server/src/control-auth.ts'
import { DEFAULT_GAMES_DIR, registryOf } from '../../server/src/games.ts'
import { Room } from '../../server/src/room.ts'
import { harness, token } from '../../server/src/test-helpers.ts'
import { CALL_MS, facts } from './game.ts'
import judge, { judgeTask } from './server.ts'
import type { JudgeShow, RunView } from './view.ts'

const GRACE = 500
const GAMES = registryOf(DEFAULT_GAMES_DIR, new Map([[facts.id, judge as never]]))

function room(n: number) {
  const h = harness({ games: GAMES })
  const r = new Room('BCDF', h.deps, { mode: 'measured', game: facts.id, controlSecret: newSecret() })
  r.setConnected(r.host, true)
  const viewers: string[] = []
  for (let i = 1; i <= n; i++) {
    const j = r.join(token(i), 100)
    if (!j.ok) throw new Error(j.error)
    r.setConnected(j.player, true)
    viewers.push(j.player.id)
  }
  expect(r.start()).toEqual({ ok: true })
  const round = r.snapshotFor(viewers[0] as string).game?.round
  if (!round) throw new Error('no round')
  const puzzle = judgeTask(round.seed).puzzle
  const verdicts = puzzle.finals.map(([, yes]) => yes)
  const mine = (id: string): RunView => (id === r.host.id ? r.controlSnapshot(1).mine : r.snapshotFor(id).game?.round?.mine) as RunView
  const act = (id: string, action: unknown) => r.act(id, round.played, action)
  /** Answers the final cards: 'r' right, 'w' wrong, '-' none. */
  const answer = (id: string, pattern: string) => {
    ;[...pattern].forEach((c, i) => {
      if (c === '-') return
      const right = verdicts[i] as boolean
      expect(act(id, { type: 'answer', index: i, yes: c === 'r' ? right : !right })).toMatchObject({ ok: true })
    })
  }
  return { h, r, viewers, round, puzzle, verdicts, mine, act, answer }
}

describe("The Judge's Rule in a room", () => {
  it('answers each player privately, and a call closes the investigation at once with no way back', () => {
    const t = room(3)
    const [a, b] = t.viewers as [string, string]
    const card = t.puzzle.investigation[0] as string
    const asked = t.act(a, { type: 'ask', card })
    expect(asked).toMatchObject({ ok: true, reply: { card: { id: card } } })
    // The answer went to A only: B's view has no asked card, and nobody else sees A's.
    expect(t.mine(a).asked.map((x) => x.card.id)).toEqual([card])
    expect(t.mine(b).asked).toEqual([])
    expect(JSON.stringify(t.r.stageSnapshot())).not.toContain('"asked"')
    // The call: the three final cards at once, and no more questions.
    expect(t.mine(a).finals).toBeNull()
    expect(t.act(a, { type: 'call' })).toMatchObject({ ok: true })
    expect(t.mine(a).phase).toBe('predict')
    expect(t.mine(a).finals).toHaveLength(3)
    expect(t.act(a, { type: 'ask', card: t.puzzle.investigation[1] as string })).toMatchObject({ ok: false, error: 'invalid-entry' })
    expect(t.act(a, { type: 'call' })).toMatchObject({ ok: false })
    // The stage shows who is still investigating and who has called, by label.
    const p = t.r.stageSnapshot().game?.round?.progress
    expect(p?.counts).toEqual({ investigating: 3, called: 1 })
    expect(p?.players.find((x) => x.word === 'called')?.label).toBe('Lurker #1')
  })

  it('moves everyone still investigating to the final cards at 60 s', () => {
    const t = room(2)
    const [a, b] = t.viewers as [string, string]
    t.act(a, { type: 'call' })
    t.h.tick(CALL_MS - 1)
    expect(t.mine(b).phase).toBe('investigate')
    t.h.tick(1)
    expect(t.mine(b)).toMatchObject({ phase: 'predict', calledByClock: true })
    expect(t.mine(a).calledByClock).toBe(false)
    expect(t.mine(t.r.host.id).phase).toBe('predict')
    expect(t.act(b, { type: 'ask', card: t.puzzle.investigation[0] as string })).toMatchObject({ ok: false })
    expect(t.r.stageSnapshot().game?.round?.checkpointsMs).toEqual([CALL_MS])
  })

  it('gives everyone the same deadline at 80 s, and closes earlier when every player has locked', () => {
    const late = room(2)
    late.h.tick(facts.roundMs + GRACE)
    expect(late.r.phase).toBe('round-open')
    late.h.tick(1)
    expect(late.r.phase).toBe('round-closed')

    const early = room(2)
    for (const id of [early.r.host.id, ...early.viewers]) {
      early.act(id, { type: 'call' })
      early.answer(id, 'rrr')
      expect(early.r.submit(id, early.round.played, {})).toMatchObject({ ok: true })
    }
    expect(early.r.phase).toBe('round-closed')
  })

  it('counts at least one answer as an entry (unanswered cards wrong), and no answer as "No entry"; calling at once is legitimate', () => {
    const t = room(4)
    const [quick, partial, silent, locker] = t.viewers as [string, string, string, string]
    // Calling at once and answering all three: a legitimate move.
    t.act(quick, { type: 'call' })
    t.answer(quick, 'rrr')
    // One answer, never locked: still an entry at the close.
    t.act(partial, { type: 'call' })
    t.answer(partial, 'r--')
    // Called, answered nothing.
    t.act(silent, { type: 'call' })
    // A lock needs an answer.
    t.act(locker, { type: 'call' })
    expect(t.r.submit(locker, t.round.played, {})).toMatchObject({ ok: false, error: 'invalid-entry' })
    t.answer(locker, 'rr-')
    expect(t.r.submit(locker, t.round.played, {})).toMatchObject({ ok: true, locked: { answers: [t.verdicts[0], t.verdicts[1], null] } })
    t.h.tick(facts.roundMs + GRACE + 1)
    t.h.tick(1000)
    t.r.advance()
    t.h.tick(1000)
    const you = (id: string) => t.r.snapshotFor(id).game?.reveal?.you
    expect(you(quick)?.entry).toMatchObject({ correct: 3, cards: 0 })
    expect(you(partial)?.entry).toMatchObject({ correct: 1, answers: [t.verdicts[0], null, null] })
    expect(you(silent)?.entry).toBeNull()
    expect(t.r.snapshotFor(quick).game?.reveal?.missedCount).toBe(1)
    const entries = t.h.log.events.filter((e) => e.type === 'entry')
    // Neither quick nor partial locked: both entries were taken at the close.
    expect(entries.filter((e) => e.atClose === true).map((e) => e.player)).toEqual([quick, partial])
  })

  it('ranks by correct predictions, then fewer cards asked; equal on both is a tie, never decided by time', () => {
    const t = judgeTask(12345)
    const sub = (cards: number, pattern: string) => ({
      asked: t.puzzle.investigation.slice(0, cards).map((card) => ({ card, yes: true })),
      answers: [...pattern].map((c, i) => (c === '-' ? null : c === 'r' ? (t.puzzle.finals[i]?.[1] as boolean) : !(t.puzzle.finals[i]?.[1] as boolean))),
    })
    const out = judge.resolve(
      t,
      new Map([
        ['threeOfThreeTwoCards', sub(2, 'rrr')],
        ['threeOfThreeOneCard', sub(1, 'rrr')],
        ['twoOfThree', sub(0, 'rrw')],
        ['sameAsFirst', sub(2, 'rrr')],
        ['none', null],
      ]),
    )
    const rank = (id: string) => out.get(id)?.rank as number
    expect(rank('threeOfThreeOneCard')).toBeLessThan(rank('threeOfThreeTwoCards'))
    expect(rank('threeOfThreeTwoCards')).toBeLessThan(rank('twoOfThree'))
    expect(rank('sameAsFirst')).toBe(rank('threeOfThreeTwoCards'))
    expect(out.get('none')).toBeNull()
  })

  it('four players: one answers all three wrongly after two cards, one answers nothing; the first ranks above the second', () => {
    const t = room(4)
    const [right1, right2, wrong, nothing] = t.viewers as [string, string, string, string]
    for (const id of [right1, right2]) {
      t.act(id, { type: 'call' })
      t.answer(id, 'rrr')
    }
    t.act(wrong, { type: 'ask', card: t.puzzle.investigation[0] as string })
    t.act(wrong, { type: 'ask', card: t.puzzle.investigation[1] as string })
    t.act(wrong, { type: 'call' })
    t.answer(wrong, 'www')
    expect(t.r.submit(wrong, t.round.played, {})).toMatchObject({ ok: true })
    t.act(nothing, { type: 'call' })
    t.h.tick(facts.roundMs + GRACE + 1)
    t.h.tick(1000)
    t.r.advance()
    const you = (id: string) => t.r.snapshotFor(id).game?.reveal?.you
    expect(you(wrong)).toMatchObject({ entry: { correct: 0, cards: 2 }, rank: 3, advanced: false })
    expect(you(nothing)).toMatchObject({ entry: null, rank: null, advanced: false })
    // Ranked: a wrong entry is still an entry, above no entry.
    expect(you(wrong)?.rank).not.toBeNull()
    expect([you(right1)?.advanced, you(right2)?.advanced]).toEqual([true, true])
  })

  it('reveals the card the room split on most, how it split, the verdict and the rule', () => {
    const t = room(4)
    const [a, b, c, d] = t.viewers as [string, string, string, string]
    // Card 1: 3 YES 1 NO (host too: 4/1); card 2: split 2/3; card 3: everyone the same.
    const say = (id: string, yes: [boolean, boolean, boolean]) => {
      t.act(id, { type: 'call' })
      yes.forEach((y, i) => t.act(id, { type: 'answer', index: i, yes: y }))
      t.r.submit(id, t.round.played, {})
    }
    say(t.r.host.id, [true, true, true])
    say(a, [true, true, true])
    say(b, [true, false, true])
    say(c, [true, false, true])
    say(d, [false, true, true])
    expect(t.r.phase).toBe('round-closed')
    t.h.tick(1000)
    t.r.advance()
    const show = t.r.stageSnapshot().game?.reveal?.show as JudgeShow
    expect(show.finals.map((f) => [f.yes, f.no])).toEqual([
      [4, 1],
      [3, 2],
      [5, 0],
    ])
    expect(show.focus).toBe(1)
    expect(show.agreed).toBe(false)
    expect(show.finals.map((f) => f.verdict)).toEqual(t.verdicts)
    expect(show.rule.length).toBeGreaterThan(3)
  })

  it('says so when the room agreed on every card', () => {
    const show = judge.show(
      judgeTask(7),
      new Map([
        ['a', { asked: [], answers: [true, false, true] }],
        ['b', { asked: [], answers: [true, false, null] }],
      ]),
      new Map(),
      { marked: new Set(), host: null },
    ) as JudgeShow
    expect(show.agreed).toBe(true)
    expect(show.focus).toBe(0)
  })
})
