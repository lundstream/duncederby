/**
 * The Judge's Rule on the server: the Judge has a secret rule; a player asks about cards (the Judge
 * answers that player only), calls it, and predicts the Judge's verdicts on three final cards.
 * Server only: the puzzles (rule and verdicts) never reach the browser before their moment.
 *
 * In a room (80 s): everyone investigates privately; a call opens the three final cards at once
 * and there is no way back; at 60 s the clock calls for everyone still investigating. A player who
 * answered none of the final cards by the close has no entry; one who answered at least one has an
 * entry, and an unanswered card counts as wrong. Outcomes: more correct predictions first, then
 * fewer cards asked; equal on both is a tie. When an answer came never matters.
 *
 * Solo keeps the lab's steps: investigate -> theory -> predict -> (scored: reason) -> done; the
 * step is finished when the predictions are locked, and nothing derived from them (verdicts, the
 * rule, the rules still fitting, the useful card, the share line) reaches the browser until the
 * reason question is answered or skipped.
 */
import { defineGame, type Outcome, PlayerError, type SoloStep } from '@duncederby/shared/game/contract.ts'
import { consistentRules, shortestProof, usefulCard } from './analysis.server.ts'
import { cardById } from './cards.ts'
import { CALL_MS, facts } from './game.ts'
import { DAYS, PRACTICE, type Puzzle, ROOM_PUZZLES } from './puzzles.server.ts'
import { ruleWords, verdict } from './rules.ts'
import { shareLine } from './text.ts'
import { type EntryView, type JudgeShow, type JudgeTask, type LockedView, REASONS, type Reason, type RunPhase, type RunView } from './view.ts'

export interface JudgeRound {
  seed: number
  puzzle: Puzzle
  practice: boolean
  /** The solo step's label, or null in a room. */
  label: string | null
}

export interface Run {
  phase: RunPhase
  asked: Array<{ card: string; yes: boolean }>
  theory: string | null
  answers: Array<boolean | null>
  calledByClock: boolean
  reason: Reason | 'skipped' | null
  usefulShown: boolean
  /** The answers are locked (the submission is in). */
  locked: boolean
}

export interface JudgeSub {
  asked: Array<{ card: string; yes: boolean }>
  answers: Array<boolean | null>
}

/** Solo steps: the practice, then the three puzzles. Their seeds are set apart from room seeds. */
const SOLO_BASE = 0x4a520000
export const SOLO_STEPS: readonly SoloStep[] = [
  { seed: SOLO_BASE, practice: true, label: 'Practice' },
  { seed: SOLO_BASE + 1, label: 'Puzzle 1' },
  { seed: SOLO_BASE + 2, label: 'Puzzle 2' },
  { seed: SOLO_BASE + 3, label: 'Puzzle 3' },
]

/** The task for a seed: a solo step's puzzle, or one of the three scored puzzles for a room seed. */
export function judgeTask(seed: number): JudgeRound {
  const step = SOLO_STEPS.findIndex((s) => s.seed === seed)
  if (step === 0) return { seed, puzzle: PRACTICE, practice: true, label: 'Practice' }
  if (step > 0) return { seed, puzzle: DAYS[step] as Puzzle, practice: false, label: SOLO_STEPS[step]?.label ?? null }
  return { seed, puzzle: ROOM_PUZZLES[(seed >>> 0) % ROOM_PUZZLES.length] as Puzzle, practice: false, label: null }
}

const newRun = (): Run => ({
  phase: 'investigate',
  asked: [],
  theory: null,
  answers: [null, null, null],
  calledByClock: false,
  reason: null,
  usefulShown: false,
  locked: false,
})

const v = (p: Puzzle, card: string): boolean => verdict(p.rule, cardById(card))
const correctCount = (p: Puzzle, answers: ReadonlyArray<boolean | null>): number => p.finals.filter(([, yes], i) => answers[i] === yes).length
const consistentAt = (p: Puzzle, run: Pick<Run, 'asked'>): number => consistentRules(p, run.asked).length

type Action =
  | { type: 'ask'; card: string }
  | { type: 'call' }
  | { type: 'theory'; text: string | null }
  | { type: 'answer'; index: number; yes: boolean | null }
  | { type: 'reason'; reason: Reason }
  | { type: 'see-result' }
  | { type: 'useful-card' }

function parseAction(input: unknown): Action {
  const o = (input ?? {}) as Record<string, unknown>
  switch (o.type) {
    case 'ask':
      if (typeof o.card === 'string') return { type: 'ask', card: o.card }
      break
    case 'call':
    case 'see-result':
    case 'useful-card':
      return { type: o.type }
    case 'theory': {
      if (o.text !== null && typeof o.text !== 'string') break
      const text = typeof o.text === 'string' ? [...o.text.replace(/\s+/g, ' ').trim()].slice(0, 300).join('') : null
      return { type: 'theory', text: text || null }
    }
    case 'answer':
      if (Number.isInteger(o.index) && (o.index as number) >= 0 && (o.index as number) < 3 && (o.yes === null || typeof o.yes === 'boolean')) {
        return { type: 'answer', index: o.index as number, yes: o.yes as boolean | null }
      }
      break
    case 'reason':
      if (REASONS.includes(o.reason as Reason)) return { type: 'reason', reason: o.reason as Reason }
      break
  }
  throw new PlayerError('Unknown action.')
}

/** The answers a lock carries: three booleans in the input (solo sends them), or the run's own (a room). */
function answersOf(input: unknown, run: Run): Array<boolean | null> {
  const a = (input as { answers?: unknown } | null)?.answers
  if (Array.isArray(a) && a.length === 3 && a.every((x) => typeof x === 'boolean')) return [...(a as boolean[])]
  return [...run.answers]
}

const cardsAsked = (asked: ReadonlyArray<{ card: string; yes: boolean }>) => asked.map((x) => ({ card: cardById(x.card), yes: x.yes }))

export function runView(t: JudgeRound, run: Run, solo: boolean): RunView {
  const p = t.puzzle
  const askedIds = new Set(run.asked.map((x) => x.card))
  const done = run.phase === 'done'
  const consistent = done ? consistentAt(p, run) : null
  const scored = !t.practice
  const useful =
    done && solo && scored && consistent !== null && consistent > 1
      ? usefulCard(
          p,
          run.asked,
          run.answers.map((a) => a === true),
        )
      : null
  const correct = done ? correctCount(p, run.answers) : null
  return {
    practice: t.practice,
    phase: run.phase,
    yes: cardById(p.yes),
    no: cardById(p.no),
    table: p.investigation.filter((c) => !askedIds.has(c)).map(cardById),
    asked: cardsAsked(run.asked),
    theory: run.theory,
    finals: run.phase === 'predict' || run.phase === 'reason' || done ? p.finals.map(([c]) => cardById(c)) : null,
    answers: [...run.answers],
    calledByClock: run.calledByClock,
    verdicts: done ? p.finals.map(([, yes]) => yes) : null,
    rule: done ? ruleWords(p.rule) : null,
    solved: done ? correct === p.finals.length : null,
    correct,
    consistent,
    usefulAvailable: useful !== null,
    useful: useful && run.usefulShown ? { card: cardById(useful.card), yes: useful.yes, rival: useful.rival, settles: useful.settles } : null,
    share: done && solo && scored && t.label && correct !== null ? shareLine(t.label, correct, run.asked.length) : null,
  }
}

export default defineGame<JudgeRound, JudgeSub, Run>({
  facts,
  steps: SOLO_STEPS,
  task: judgeTask,
  publicTask: (t): JudgeTask => ({
    yes: cardById(t.puzzle.yes),
    no: cardById(t.puzzle.no),
    table: t.puzzle.investigation.map(cardById),
    label: t.label,
    practice: t.practice,
  }),
  start: () => newRun(),
  act(t, state, input, ctx) {
    const a = parseAction(input)
    const run: Run = structuredClone(state ?? newRun())
    const p = t.puzzle
    switch (a.type) {
      case 'ask': {
        if (run.phase !== 'investigate') throw new PlayerError('The cards are closed.')
        if (!p.investigation.includes(a.card)) throw new PlayerError('That card is not on the table.')
        if (run.asked.some((x) => x.card === a.card)) throw new PlayerError('The Judge has ruled on that card.')
        const yes = v(p, a.card)
        run.asked.push({ card: a.card, yes })
        return { state: run, reply: { card: cardById(a.card), yes }, log: { action: 'ask', practice: t.practice, order: run.asked.length, card: a.card, yes } }
      }
      case 'call': {
        if (run.phase !== 'investigate') throw new PlayerError('Already called.')
        // A room goes straight to the final cards; solo asks for the theory first.
        run.phase = ctx.solo ? 'theory' : 'predict'
        return {
          state: run,
          log: { action: 'call', practice: t.practice, cards: run.asked.length, consistent: consistentAt(p, run), shortestProof: shortestProof(p) },
        }
      }
      case 'theory': {
        if (!ctx.solo || run.phase !== 'theory') throw new PlayerError('Not now.')
        run.theory = a.text
        run.phase = 'predict'
        // The words stay with the player's attempt; the log gets whether they wrote any.
        return { state: run, log: { action: 'theory', practice: t.practice, skipped: a.text === null, length: a.text?.length ?? 0 } }
      }
      case 'answer': {
        if (run.phase !== 'predict' || run.locked) throw new PlayerError(run.locked ? 'Your answers are locked.' : 'The final cards are not open yet.')
        run.answers[a.index] = a.yes
        return { state: run }
      }
      case 'reason':
      case 'see-result': {
        if (!ctx.solo || run.phase !== 'reason') throw new PlayerError(run.phase === 'done' ? 'Already answered.' : 'Not now.')
        run.reason = a.type === 'reason' ? a.reason : 'skipped'
        run.phase = 'done'
        const consistent = consistentAt(p, run)
        return { state: run, log: a.type === 'reason' ? { action: 'reason', reason: a.reason, consistent } : { action: 'reason-skipped', consistent } }
      }
      case 'useful-card': {
        if (!ctx.solo || t.practice || run.phase !== 'done') throw new PlayerError('Not now.')
        if (run.usefulShown) return { state: run }
        const consistent = consistentAt(p, run)
        const u =
          consistent > 1
            ? usefulCard(
                p,
                run.asked,
                run.answers.map((x) => x === true),
              )
            : null
        if (!u) throw new PlayerError('There is no useful card to show.')
        run.usefulShown = true
        return { state: run, log: { action: 'useful-card', card: u.card, settles: u.settles, consistent } }
      }
    }
  },
  privateView: (t, state, ctx) => runView(t, state ?? newRun(), ctx.solo),
  progress: (_t, state) => ((state?.phase ?? 'investigate') === 'investigate' ? 'investigating' : 'called'),
  checkpoints: [
    {
      atMs: CALL_MS,
      apply: (_t, state) => (state && state.phase === 'investigate' ? { ...state, phase: 'predict' as const, calledByClock: true } : state),
    },
  ],
  submission(t, input, state, ctx) {
    const run = state ?? newRun()
    if (run.locked) throw new PlayerError('Your answers are locked.')
    if (run.phase !== 'predict') throw new PlayerError('Call it first.')
    const answers = answersOf(input, run)
    if (ctx.solo && answers.some((x) => x === null)) throw new PlayerError('Answer all three cards.')
    if (!answers.some((x) => x !== null)) throw new PlayerError('Answer at least one card.')
    void t
    return { asked: run.asked.map((x) => ({ ...x })), answers }
  },
  afterLock(t, state, sub, ctx) {
    const run: Run = { ...(state ?? newRun()), answers: [...sub.answers], locked: true }
    // Solo: the practice shows its verdicts at once; a scored puzzle asks why first.
    if (ctx.solo) run.phase = t.practice ? 'done' : 'reason'
    return run
  },
  resultReady: (_t, state) => state?.phase === 'done',
  closeEntry(_t, state) {
    if (state?.phase !== 'predict' || !state.answers.some((x) => x !== null)) return null
    return { asked: state.asked.map((x) => ({ ...x })), answers: [...state.answers] }
  },
  resolve(t, subs) {
    const out = new Map<string, Outcome>()
    for (const [id, sub] of subs) {
      if (!sub) {
        out.set(id, null)
        continue
      }
      // More correct predictions first, then fewer cards asked (at most 7): one rank keeps both.
      const rank = (3 - correctCount(t.puzzle, sub.answers)) * 8 + sub.asked.length
      out.set(id, { rank, measure: { num: rank, den: 31 } })
    }
    return out
  },
  lockedView: (_t, sub): LockedView => ({ answers: [...sub.answers], cards: sub.asked.length }),
  entryView: (t, sub): EntryView => ({ answers: [...sub.answers], cards: sub.asked.length, correct: correctCount(t.puzzle, sub.answers) }),
  show(t, subs): JudgeShow {
    const finals = t.puzzle.finals.map(([card, yes]) => ({ card: cardById(card), verdict: yes, yes: 0, no: 0 }))
    for (const sub of subs.values()) {
      if (!sub) continue
      sub.answers.forEach((a, i) => {
        const f = finals[i]
        if (!f || a === null) return
        if (a) f.yes++
        else f.no++
      })
    }
    let focus = 0
    finals.forEach((f, i) => {
      const best = finals[focus] as (typeof finals)[number]
      if (Math.min(f.yes, f.no) > Math.min(best.yes, best.no)) focus = i
    })
    return { finals, focus, agreed: finals.every((f) => Math.min(f.yes, f.no) === 0), rule: ruleWords(t.puzzle.rule) }
  },
  logEntry: (t, sub) => ({ cards: sub.asked.length, answered: sub.answers.filter((x) => x !== null).length, correct: correctCount(t.puzzle, sub.answers) }),
})
