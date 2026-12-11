/**
 * Think Like Everyone Else's bot: it sees the nine pictures (public) and votes. A skilled bot goes for
 * a picture people tend to pick (the lab's plausible favourites: a mug, a pencil, a plant; a kettle,
 * a toaster, a pan; a cat, a dog, an owl), a poor one picks any picture. The same seed and skill
 * always give the same vote.
 */
import type { GameBot } from '@duncederby/shared/game/contract.ts'
import { createRng } from '@duncederby/shared/profile/rng.ts'
import type { ThinkTask, VoteView } from './view.ts'

export const FAVOURITES: readonly string[] = ['mug', 'pencil', 'plant', 'kettle', 'toaster', 'pan', 'cat', 'dog', 'owl']

const bot: GameBot = {
  async play(round) {
    const pictures = (round.task as ThinkTask).pictures
    if (pictures.length === 0) return null
    const rng = createRng(round.seed >>> 0)
    const favourites = pictures.filter((p) => FAVOURITES.includes(p.id))
    const pool = favourites.length > 0 && rng.next() < Math.max(0, Math.min(1, round.skill)) ? favourites : pictures
    const pick = pool[rng.int(0, pool.length - 1)] ?? pictures[0]
    return pick ? { picture: pick.id } : null
  },
  describe(entry) {
    const v = entry as VoteView | null
    return v ? `${v.label}, ${v.same} ${v.same === 1 ? 'other' : 'others'}` : 'no vote'
  },
}

export default bot
