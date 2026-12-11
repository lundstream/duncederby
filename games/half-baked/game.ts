/** Half Baked: the facts the foundation needs (browser-safe; imported by server, client and bot). */
import type { GameFacts } from '@duncederby/shared/game/contract.ts'

export const facts: GameFacts = {
  id: 'half-baked',
  title: 'Half Baked',
  instruction: 'Cut it 50/50',
  modes: ['solo', 'room'],
  formats: ['elimination', 'points'],
  minEntries: 1,
  roundMs: 15_000,
}
