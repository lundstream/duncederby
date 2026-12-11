/**
 * The words of The Judge's Rule, built from the server's views. The screens show exactly these lines
 * and the tests read them, so what is tested is what players see. Browser-safe: no rule, no answer.
 */
import { cardPhrase, dotsWords } from './cards.ts'
import type { EntryView, JudgeShow, RunView, UsefulView } from './view.ts'

const yesNo = (yes: boolean) => (yes ? 'YES' : 'NO')
export const cards = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`

export interface ResultText {
  /** "2 of 3 correct." */
  headline: string
  /** One sentence per wrong prediction, in card order. */
  misses: string[]
  /** "You said: <the player's words>", scored puzzles only, when they wrote something. */
  theory: string | null
  /** "The rule: striped squares." */
  rule: string
  /** "You called after 3 cards.", scored puzzles only. */
  called: string | null
  /** "Only one rule still fit." or "4 rules still fit." */
  fit: string
  /** The Judge's line, scored puzzles only. */
  judge: string | null
}

/** "You said NO to the striped triangle with one dot. The Judge said YES." */
export function missSentence(card: RunView['yes'], said: boolean | null, judge: boolean): string {
  if (said === null) return `You did not answer the ${cardPhrase(card)}. The Judge said ${yesNo(judge)}.`
  return `You said ${yesNo(said)} to the ${cardPhrase(card)}. The Judge said ${yesNo(judge)}.`
}

export function fitLine(consistent: number): string {
  return consistent === 1 ? 'Only one rule still fit.' : `${consistent} rules still fit.`
}

export function judgeLine(solved: boolean, consistent: number): string {
  if (!solved) return 'The Judge is not impressed.'
  return consistent === 1 ? 'The Judge raises an eyebrow.' : 'The Judge lets that one stand.'
}

/** Null until the run is done. */
export function resultText(run: RunView): ResultText | null {
  if (run.phase !== 'done' || !run.finals || !run.verdicts || run.rule === null || run.correct === null || run.consistent === null) return null
  const scored = !run.practice
  const { answers, verdicts } = run
  return {
    headline: `${run.correct} of ${run.finals.length} correct.`,
    misses: run.finals.flatMap((card, i) => (answers[i] === verdicts[i] ? [] : [missSentence(card, answers[i] ?? null, verdicts[i] as boolean)])),
    theory: scored && run.theory ? `You said: ${run.theory}` : null,
    rule: `The rule: ${run.rule}.`,
    called: scored ? `You called after ${cards(run.asked.length)}.` : null,
    fit: fitLine(run.consistent),
    judge: scored ? judgeLine(run.solved === true, run.consistent) : null,
  }
}

export function usefulTitle(u: Pick<UsefulView, 'settles'>): string {
  return u.settles ? 'A card that would have settled it' : 'A card that would have narrowed it down'
}

/** "This striped triangle has three dots. 'At least two dots' would approve it. The Judge rejected it." */
export function usefulSentence(u: UsefulView): string {
  const c = u.card
  const rival = u.rival.charAt(0).toUpperCase() + u.rival.slice(1)
  return `This ${c.pattern} ${c.shape} has ${dotsWords(c.dots)}. '${rival}' would ${u.yes ? 'reject' : 'approve'} it. The Judge ${u.yes ? 'approved' : 'rejected'} it.`
}

/** "The Judge's Rule, puzzle 2: 3 of 3 after 2 cards." Built from the outcome only, never the rule or the cards. */
export function shareLine(label: string, correct: number, asked: number): string {
  return `The Judge's Rule, ${label.toLowerCase()}: ${correct} of 3 after ${cards(asked)}.`
}

/* ---------- Rooms ---------- */

/** "2 of 3, 3 cards", or "No entry". The same form for every player, so they compare. */
export function entryLine(entry: unknown): string {
  const e = entry as EntryView | null
  return e ? `${e.correct} of 3, ${cards(e.cards)}` : 'No entry'
}

/** "2/3 · 3c" for tight spaces. */
export function entryShort(entry: unknown): string {
  const e = entry as EntryView | null
  return e ? `${e.correct}/3, ${e.cards}c` : 'No entry'
}

/** "3 said YES, 1 said NO" for one final card. */
export function splitLine(yes: number, no: number): string {
  return `${yes} said YES, ${no} said NO`
}

/** The room's split on the card it disagreed on most, or that it agreed on every card. */
export function roomLine(show: JudgeShow): string {
  if (show.agreed) return 'The room agreed on every card.'
  const f = show.finals[show.focus]
  return f ? splitLine(f.yes, f.no) : ''
}
