/**
 * The Judge's Rule's bot. It sees what a player sees: the start cards, the table, the Judge's
 * private answers to its own questions, and the final cards once it has called. It keeps the rules
 * that fit what it has seen (the rule grammar is public), asks about the cards that split them
 * best, calls, and answers each final card with what most of its fitting rules say. A skilled bot
 * asks more and slips less; the same seed and the same answers always give the same choices.
 */
import type { GameBot } from '@duncederby/shared/game/contract.ts'
import { createRng } from '@duncederby/shared/profile/rng.ts'
import type { Card } from './cards.ts'
import { allRules, type Rule, verdict } from './rules.ts'
import { entryLine } from './text.ts'
import type { JudgeTask, RunView } from './view.ts'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** How many cards a bot asks about: 0 at skill 0 to 4 at skill 1. */
export function asksFor(skill: number): number {
  return Math.round(Math.max(0, Math.min(1, skill)) * 4)
}

const bot: GameBot = {
  async play(round) {
    const task = round.task as JudgeTask
    const rng = createRng(round.seed >>> 0)
    let rules: Rule[] = allRules().filter((r) => verdict(r, task.yes) && !verdict(r, task.no))
    const view = (): RunView | null => round.view() as RunView | null
    // Investigate, unless the clock has called already.
    if ((view()?.phase ?? 'investigate') === 'investigate') {
      const table = [...task.table]
      for (let n = asksFor(round.skill); n > 0 && table.length > 0; n--) {
        // The card that splits the fitting rules most evenly (ties by a seeded draw).
        const scored = table.map((c) => ({ c, split: Math.abs(rules.filter((r) => verdict(r, c)).length * 2 - rules.length), tie: rng.next() }))
        scored.sort((a, b) => a.split - b.split || a.tie - b.tie)
        const pick = (scored[0] as { c: Card }).c
        table.splice(table.indexOf(pick), 1)
        const reply = (await round.act({ type: 'ask', card: pick.id })) as { yes: boolean }
        rules = rules.filter((r) => verdict(r, pick) === reply.yes)
      }
      if ((view()?.phase ?? 'investigate') === 'investigate') await round.act({ type: 'call' })
    }
    // The final cards arrive with the next snapshot.
    for (let i = 0; i < 100 && !view()?.finals; i++) await wait(20)
    const finals = view()?.finals
    if (!finals) return null
    const slip = (1 - Math.max(0, Math.min(1, round.skill))) * 0.4
    for (const [i, c] of finals.entries()) {
      const yes =
        rules.filter((r) => verdict(r, c)).length * 2 > rules.length || (rules.filter((r) => verdict(r, c)).length * 2 === rules.length && rng.next() < 0.5)
      const answer = rng.next() < slip ? !yes : yes
      await round.act({ type: 'answer', index: i, yes: answer })
    }
    return {}
  },
  describe: (entry) => entryLine(entry),
}

export default bot
