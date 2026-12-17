/**
 * Hold My Chalk's bot: it sees what a player sees (the desk from the round's seed, the chalk's motion on
 * it), picks how close to the edge it dares to aim, and presses with a seeded misjudgement of the
 * timing (aim.ts). Skill decides both, so a room of bots spreads out, and some of them fall off. The
 * same seed and skill always give the same press.
 */
import type { GameBot } from '@duncederby/shared/game/contract.ts'
import { botPress } from './aim.ts'
import type { ChalkTask } from './view.ts'
import { stopLine } from './words.ts'

export { aimShort, botPress, timingSpread } from './aim.ts'

const bot: GameBot = {
  async play(round) {
    const task = round.task as ChalkTask
    return { elapsedMs: botPress(task.deskSeed, round.seed, round.skill) }
  },
  describe: (entry) => stopLine(entry),
}

export default bot
