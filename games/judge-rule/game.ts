/** The Judge's Rule: the facts the foundation needs (browser-safe; imported by server, client and bot). */
import type { GameFacts } from '@duncederby/shared/game/contract.ts'

/** In a room, everyone still investigating is moved to the final cards at this moment. */
export const CALL_MS = 60_000

export const facts: GameFacts = {
  id: 'judge-rule',
  title: "The Judge's Rule",
  instruction: "Find the Judge's secret rule",
  modes: ['solo', 'room'],
  formats: ['elimination', 'points'],
  minEntries: 1,
  roundMs: 80_000,
}
