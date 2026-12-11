/** Think Like Everyone Else: the facts the foundation needs (browser-safe; imported by server, client and bot). */
import type { GameFacts } from '@duncederby/shared/game/contract.ts'

export const facts: GameFacts = {
  id: 'think-alike',
  title: 'Think Like Everyone Else',
  instruction: 'Pick what most people will pick',
  // A vote only means something against the other votes of the same round: rooms only, and points
  // only (an elimination by popularity would knock out the original thinkers first).
  modes: ['room'],
  formats: ['points'],
  minEntries: 3,
  roundMs: 30_000,
}
