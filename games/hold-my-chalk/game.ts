/** Hold My Chalk: the facts the foundation needs (browser-safe: imported by the server part, the screens and the bot). */
import type { GameFacts } from '@duncederby/shared/game/contract.ts'

export const facts: GameFacts = {
  id: 'hold-my-chalk',
  title: 'Hold My Chalk',
  instruction: 'Stop the chalk as close to the edge as you dare.',
  modes: ['solo', 'room'],
  formats: ['elimination', 'points'],
  // One valid stop already gives a result (the one nearest the edge wins).
  minEntries: 1,
  // Every roll reaches the edge within 8 s of the phone's start cue; the rest is room for a late press.
  roundMs: 10_000,
  // The chalk reaches the edge in four to eight seconds: a ten-second countdown would promise time there is not.
  // The clock still runs on the server, and the phone still stops taking a press at its zero.
  countdown: false,
}
