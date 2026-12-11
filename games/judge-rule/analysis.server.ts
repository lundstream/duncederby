/**
 * What the evidence says about a puzzle. Server only: everything here works from the true rule.
 *
 *   Consistent rules: every allowed rule that agrees with the two start cards and with every
 *   investigation card the player asked about. The three final predictions are not evidence.
 *   Shortest proof: the fewest investigation cards whose true verdicts leave the true rule as the
 *   only consistent rule.
 */
import { cardById } from './cards.ts'
import type { Puzzle } from './puzzles.server.ts'
import { allRules, type Rule, ruleWords, verdict } from './rules.ts'

const RULES = allRules()
const v = (rule: Rule, card: string) => verdict(rule, cardById(card))
const same = (a: Rule, b: Rule) => ruleWords(a) === ruleWords(b)

/** The rules consistent with the start cards and the given rulings. */
export function consistentRules(p: Pick<Puzzle, 'yes' | 'no'>, asked: ReadonlyArray<{ card: string; yes: boolean }>): Rule[] {
  return RULES.filter((r) => v(r, p.yes) && !v(r, p.no) && asked.every((a) => v(r, a.card) === a.yes))
}

/** How many rules are consistent before any card, then after each card asked, in order. */
export function consistentCounts(p: Puzzle, cards: readonly string[]): number[] {
  const asked = cards.map((card) => ({ card, yes: v(p.rule, card) }))
  return [0, ...asked.map((_, i) => i + 1)].map((n) => consistentRules(p, asked.slice(0, n)).length)
}

/** The smallest number of investigation cards that leaves the true rule alone. */
export function shortestProof(p: Puzzle): number {
  const cards = p.investigation
  let best = Number.POSITIVE_INFINITY
  for (let mask = 0; mask < 1 << cards.length; mask++) {
    const chosen = cards.filter((_, i) => mask & (1 << i))
    if (chosen.length >= best) continue
    const asked = chosen.map((card) => ({ card, yes: v(p.rule, card) }))
    if (consistentRules(p, asked).length === 1) best = chosen.length
  }
  if (!Number.isFinite(best)) throw new Error('The investigation cards cannot prove the rule')
  return best
}

export interface UsefulCard {
  card: string
  /** The Judge's verdict on it. */
  yes: boolean
  /** A rule still consistent at the call that disagrees with the true rule on this card. */
  rival: string
  /** Whether the card's verdict would have left exactly one consistent rule. */
  settles: boolean
}

/**
 * One investigation card the player did not ask about that would have helped most. Among the
 * consistent rules other than the true one, prefer those that agree with all three predictions
 * (the rules the player may have had in mind); if none does, use all of them. Pick the unasked
 * card that separates the true rule from the most of those, ties by the puzzle's card order.
 * Null when no unasked card separates anything.
 */
export function usefulCard(p: Puzzle, asked: ReadonlyArray<{ card: string; yes: boolean }>, predictions: readonly boolean[]): UsefulCard | null {
  const consistent = consistentRules(p, asked)
  const rivals = consistent.filter((r) => !same(r, p.rule))
  const agreeing = rivals.filter((r) => p.finals.every(([card], i) => v(r, card) === predictions[i]))
  const pool = agreeing.length ? agreeing : rivals
  const askedIds = new Set(asked.map((a) => a.card))
  let best: { card: string; separated: Rule[] } | null = null
  for (const card of p.investigation) {
    if (askedIds.has(card)) continue
    const separated = pool.filter((r) => v(r, card) !== v(p.rule, card))
    if (separated.length > (best?.separated.length ?? 0)) best = { card, separated }
  }
  if (!best) return null
  const yes = v(p.rule, best.card)
  const left = consistent.filter((r) => v(r, best.card) === yes)
  return { card: best.card, yes, rival: ruleWords(best.separated[0]!), settles: left.length === 1 }
}
