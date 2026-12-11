/**
 * The Judge's Rule's solo logic, ported from the lab's tests (the cases and the sentences are the
 * lab's; the calls follow this repository's game contract: start, act, submission, afterLock,
 * privateView). Room behaviour is in room.test.ts.
 */
import { PlayerError } from '@duncederby/shared/game/contract.ts'
import { describe, expect, it } from 'vitest'
import { consistentCounts, consistentRules } from './analysis.server.ts'
import { DAYS, PRACTICE } from './puzzles.server.ts'
import { ruleWords } from './rules.ts'
import judge, { type JudgeRound, judgeTask, type Run, SOLO_STEPS } from './server.ts'
import { resultText, shareLine, usefulSentence, usefulTitle } from './text.ts'
import type { RunView } from './view.ts'

const SOLO = { solo: true }
const yn = (answers: string): boolean[] => answers.split(' ').map((a) => a === 'yes')
const step = (n: number): JudgeRound => judgeTask((SOLO_STEPS[n] as { seed: number }).seed)
const view = (t: JudgeRound, s: Run): RunView => judge.privateView?.(t, s, SOLO) as RunView
const act = (t: JudgeRound, s: Run, a: unknown) => (judge.act as NonNullable<typeof judge.act>)(t, s, a, SOLO)

/** Asks the cards, calls, gives the theory and locks the predictions. */
function playRun(t: JudgeRound, cards: string[], answers: boolean[], theory: string | null = 'my guess') {
  let s = judge.start?.(t, SOLO) as Run
  const logs: Array<Record<string, unknown> | undefined> = []
  for (const card of cards) {
    const r = act(t, s, { type: 'ask', card })
    s = r.state
    logs.push(r.log)
  }
  const called = act(t, s, { type: 'call' })
  logs.push(called.log)
  s = act(t, called.state, { type: 'theory', text: theory }).state
  const sub = judge.submission(t, { answers }, s, SOLO)
  s = judge.afterLock?.(t, s, sub, SOLO) as Run
  return { state: s, sub, logs }
}

/** A scored puzzle to the result: play, then answer the reason question (or skip it). */
function playToResult(t: JudgeRound, cards: string[], answers: boolean[], theory: string | null = 'my guess', reason: string | null = 'sure') {
  const locked = playRun(t, cards, answers, theory)
  const r = act(t, locked.state, reason ? { type: 'reason', reason } : { type: 'see-result' })
  return { locked, state: r.state, log: r.log, view: view(t, r.state) }
}

describe('solo steps', () => {
  it('are the practice, then the three puzzles of the lab, the practice opening the next step at once', () => {
    expect(SOLO_STEPS.map((s) => [s.label, s.practice === true])).toEqual([
      ['Practice', true],
      ['Puzzle 1', false],
      ['Puzzle 2', false],
      ['Puzzle 3', false],
    ])
    expect(step(0).puzzle).toBe(PRACTICE)
    expect([1, 2, 3].map((n) => step(n).puzzle)).toEqual([DAYS[1], DAYS[2], DAYS[3]])
  })
})

describe('the reason question, before anything is revealed', () => {
  /** Everything derived from the answers or the rule. */
  const revealed = (v: RunView) => ({
    verdicts: v.verdicts,
    rule: v.rule,
    solved: v.solved,
    correct: v.correct,
    consistent: v.consistent,
    useful: v.useful,
    usefulAvailable: v.usefulAvailable,
    share: v.share,
  })
  const NOTHING = { verdicts: null, rule: null, solved: null, correct: null, consistent: null, useful: null, usefulAvailable: false, share: null }

  it('comes after the locked predictions, and the browser gets nothing derived from them until it is answered', () => {
    const t = step(2)
    let s = judge.start?.(t, SOLO) as Run
    expect(revealed(view(t, s))).toEqual(NOTHING)
    expect(view(t, s).table.map((c) => c.id)).toEqual(DAYS[2]?.investigation)
    s = act(t, s, { type: 'ask', card: 'L' }).state
    s = act(t, s, { type: 'call' }).state
    expect(view(t, s).finals).toBeNull()
    expect(revealed(view(t, s))).toEqual(NOTHING)
    s = act(t, s, { type: 'theory', text: null }).state
    expect(view(t, s).finals?.map((c) => c.id)).toEqual(['G', 'H', 'J'])
    expect(revealed(view(t, s))).toEqual(NOTHING)
    const sub = judge.submission(t, { answers: [true, false, true] }, s, SOLO)
    s = judge.afterLock?.(t, s, sub, SOLO) as Run
    const atQuestion = view(t, s)
    expect(atQuestion.phase).toBe('reason')
    expect(atQuestion.answers).toEqual([true, false, true]) // the player's own answers only
    expect(revealed(atQuestion)).toEqual(NOTHING)
    expect(JSON.stringify(atQuestion)).not.toMatch(/striped squares|shortestProof/)
    expect(judge.resultReady?.(t, s)).toBe(false)
    // The predictions are locked: no second set, no going back.
    expect(() => judge.submission(t, { answers: [true, false, false] }, s, SOLO)).toThrowError(PlayerError)
    expect(() => act(t, s, { type: 'useful-card' })).toThrowError(PlayerError)
    s = act(t, s, { type: 'reason', reason: 'two-theories' }).state
    const v = view(t, s)
    expect(v.verdicts).toEqual([true, false, false])
    expect(v.rule).toBe('striped squares')
    expect(v.share).toBe("The Judge's Rule, puzzle 2: 2 of 3 after 1 card.")
    expect(judge.resultReady?.(t, s)).toBe(true)
    expect(() => act(t, s, { type: 'reason', reason: 'sure' })).toThrowError(PlayerError)
    expect(() => act(t, s, { type: 'see-result' })).toThrowError(PlayerError)
  })

  it('logs answers and skips ("See result") as different actions, with the rules still fitting', () => {
    expect(playToResult(step(1), ['K', 'L', 'E'], yn('no yes no'), null, 'guessed').log).toEqual({ action: 'reason', reason: 'guessed', consistent: 2 })
    const skipped = playToResult(step(1), ['K', 'L', 'B'], yn('no yes no'), null, null)
    expect(skipped.log).toEqual({ action: 'reason-skipped', consistent: 1 })
    expect(skipped.state.reason).toBe('skipped')
    expect(skipped.view.phase).toBe('done')
  })

  it('logs each card with its order and verdict, and the call with the rules still fitting and the shortest proof', () => {
    const { logs } = playRun(step(1), ['K', 'L', 'E'], yn('no yes no'))
    expect(logs.slice(0, 3)).toEqual([
      { action: 'ask', practice: false, order: 1, card: 'K', yes: true },
      { action: 'ask', practice: false, order: 2, card: 'L', yes: true },
      { action: 'ask', practice: false, order: 3, card: 'E', yes: false },
    ])
    expect(logs[3]).toEqual({ action: 'call', practice: false, cards: 3, consistent: 2, shortestProof: 3 })
  })
})

describe('the result of a scored puzzle', () => {
  it('puzzle 1, asked K, L, E, predictions H no, I yes, C no: 8, 4, 2, 2 rules; two still fit', () => {
    expect(consistentCounts(DAYS[1] as never, ['K', 'L', 'E'])).toEqual([8, 4, 2, 2])
    const asked = ['K', 'L', 'E'].map((card) => ({ card, yes: card !== 'E' }))
    expect(consistentRules(DAYS[1] as never, asked).map(ruleWords)).toEqual(['exactly two dots', 'at least two dots'])
    const { view: v } = playToResult(step(1), ['K', 'L', 'E'], yn('no yes no'), null)
    expect(resultText(v)).toEqual({
      headline: '3 of 3 correct.',
      misses: [],
      theory: null,
      rule: 'The rule: exactly two dots.',
      called: 'You called after 3 cards.',
      fit: '2 rules still fit.',
      judge: 'The Judge lets that one stand.',
    })
    expect(v.share).toBe("The Judge's Rule, puzzle 1: 3 of 3 after 3 cards.")
  })

  it('puzzle 1, asked K, L, B: only one rule still fits, and the Judge raises an eyebrow', () => {
    const { view: v } = playToResult(step(1), ['K', 'L', 'B'], yn('no yes no'), 'two dots, nothing else')
    const t = resultText(v)
    expect([t?.theory, t?.rule, t?.called, t?.fit, t?.judge]).toEqual([
      'You said: two dots, nothing else',
      'The rule: exactly two dots.',
      'You called after 3 cards.',
      'Only one rule still fit.',
      'The Judge raises an eyebrow.',
    ])
    expect(v.usefulAvailable).toBe(false) // nothing left to show
  })

  it('names each miss, and a wrong call is not impressive', () => {
    const { view: v } = playToResult(step(3), ['A'], yn('no no yes'), '<b>triangles</b> & such')
    const t = resultText(v)
    expect(t?.headline).toBe('2 of 3 correct.')
    expect(t?.misses).toEqual(['You said NO to the plain triangle with one dot. The Judge said YES.'])
    expect(t?.theory).toBe('You said: <b>triangles</b> & such') // shown as text by the screen, never as HTML
    expect(t?.called).toBe('You called after 1 card.')
    expect(t?.judge).toBe('The Judge is not impressed.')
    expect(v.share).toBe("The Judge's Rule, puzzle 3: 2 of 3 after 1 card.")
  })
})

describe('"Show a useful card"', () => {
  const usefulAfter = (n: number, cards: string[], answers: string) => {
    const { state } = playToResult(step(n), cards, yn(answers))
    return view(step(n), act(step(n), state, { type: 'useful-card' }).state).useful as NonNullable<RunView['useful']>
  }

  it('puzzle 1, asked K, L, E, predictions H no, I yes, C no: card B, NO, would have settled it', () => {
    const t = step(1)
    const { state, view: before } = playToResult(t, ['K', 'L', 'E'], yn('no yes no'))
    expect(before.usefulAvailable).toBe(true)
    expect(before.useful).toBeNull() // only on request
    const r = act(t, state, { type: 'useful-card' })
    const u = view(t, r.state).useful as NonNullable<RunView['useful']>
    expect([u.card.id, u.yes, u.rival, usefulTitle(u)]).toEqual(['B', false, 'at least two dots', 'A card that would have settled it'])
    expect(usefulSentence(u)).toBe("This striped triangle has three dots. 'At least two dots' would approve it. The Judge rejected it.")
    expect(r.log).toEqual({ action: 'useful-card', card: 'B', settles: true, consistent: 2 })
    expect(act(t, r.state, { type: 'useful-card' }).log).toBeUndefined() // pressing again changes and logs nothing
  })

  it('puzzle 3, called with no cards asked: nine rules fit, and a card would have narrowed it down', () => {
    for (const answers of ['yes no yes', 'no no no', 'yes yes yes', 'no yes no']) {
      const { state, view: v } = playToResult(step(3), [], yn(answers))
      expect(v.consistent).toBe(9)
      expect(resultText(v)?.fit).toBe('9 rules still fit.')
      const u = view(step(3), act(step(3), state, { type: 'useful-card' }).state).useful as NonNullable<RunView['useful']>
      expect(usefulTitle(u), answers).toBe('A card that would have narrowed it down')
      expect(DAYS[3]?.investigation).toContain(u.card.id)
    }
  })

  it('prefers the rules that agree with all three predictions', () => {
    const u = usefulAfter(1, [], 'no no no')
    expect([u.card.id, u.yes, u.settles]).toEqual(['K', true, false])
    expect(usefulSentence(u)).toBe("This plain triangle has two dots. 'Squares' would reject it. The Judge approved it.")
  })

  it('uses all the rivals when none agrees with the predictions, and breaks ties by card order', () => {
    const u = usefulAfter(3, [], 'yes no yes')
    expect(u.card.id).toBe('H')
    expect(usefulSentence(u)).toBe("This striped triangle has one dot. 'Exactly three dots' would reject it. The Judge approved it.")
  })

  it('is offered whatever the outcome, but never in the practice and never with one rule left', () => {
    expect(playToResult(step(1), [], yn('yes yes yes')).view.usefulAvailable).toBe(true)
    const p = playRun(step(0), ['A'], yn('no no no'))
    expect(view(step(0), p.state).usefulAvailable).toBe(false)
    expect(() => act(step(0), p.state, { type: 'useful-card' })).toThrowError(PlayerError)
    const one = playToResult(step(1), ['K', 'L', 'B'], yn('no yes no'))
    expect(() => act(step(1), one.state, { type: 'useful-card' })).toThrowError(PlayerError)
  })
})

describe('the practice result', () => {
  it('asked A, G, C, predictions H no, L yes, F no: 5, 4, 2, 2 rules; the count, the miss, the rule, the rules still fitting', () => {
    expect(consistentCounts(PRACTICE, ['A', 'G', 'C'])).toEqual([5, 4, 2, 2])
    const r = playRun(step(0), ['A', 'G', 'C'], yn('no yes no'), 'striped ones')
    const v = view(step(0), r.state)
    expect(v.phase).toBe('done')
    expect(resultText(v)).toEqual({
      headline: '2 of 3 correct.',
      misses: ['You said NO to the striped triangle with one dot. The Judge said YES.'],
      theory: null, // nothing more: no theory, no cards count, no Judge's line
      rule: 'The rule: striped.',
      called: null,
      fit: '2 rules still fit.',
      judge: null,
    })
    expect([v.share, v.usefulAvailable, v.useful]).toEqual([null, false, null])
    expect(JSON.stringify(v)).not.toMatch(/shortest/i)
  })
})

describe('the solo flow', () => {
  it('rejects cards that are not on the table and repeated cards, and clips the theory to 300 characters', () => {
    const t = step(1)
    let s = judge.start?.(t, SOLO) as Run
    expect(() => act(t, s, { type: 'ask', card: 'A' })).toThrowError(PlayerError) // a start card
    expect(() => act(t, s, { type: 'ask', card: 'H' })).toThrowError(PlayerError) // a final card
    s = act(t, s, { type: 'ask', card: 'K' }).state
    expect(() => act(t, s, { type: 'ask', card: 'K' })).toThrowError(PlayerError)
    s = act(t, s, { type: 'call' }).state
    s = act(t, s, { type: 'theory', text: `  ${'x'.repeat(400)}  ` }).state
    expect(s.theory).toHaveLength(300)
  })

  it('needs all three answers before the lock, as the lab did', () => {
    const t = step(1)
    let s = judge.start?.(t, SOLO) as Run
    s = act(t, s, { type: 'call' }).state
    s = act(t, s, { type: 'theory', text: null }).state
    expect(() => judge.submission(t, { answers: [true, null, false] }, s, SOLO)).toThrowError(PlayerError)
  })
})

describe('the share line', () => {
  it('reads like the brief', () => {
    expect(shareLine('Puzzle 2', 3, 2)).toBe("The Judge's Rule, puzzle 2: 3 of 3 after 2 cards.")
    expect(shareLine('Puzzle 1', 3, 1)).toBe("The Judge's Rule, puzzle 1: 3 of 3 after 1 card.")
  })

  it('never reveals the answer: no rule word, no verdict, no card property', () => {
    const forbidden = /triangle|square|striped|plain|dot|yes|no\b|exactly|least/i
    for (const n of [1, 2, 3]) {
      expect(ruleWords((DAYS[n] as NonNullable<(typeof DAYS)[1]>).rule)).toMatch(forbidden) // the check would catch the rule
      for (let correct = 0; correct <= 3; correct++) for (let k = 0; k <= 7; k++) expect(shareLine(`Puzzle ${n}`, correct, k)).not.toMatch(forbidden)
    }
  })
})
