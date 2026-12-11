/**
 * Think Like Everyone Else in a room: everyone picks one of nine pictures, hoping most others pick
 * the same one. The vote is final once locked. The pictures are public; the room's votes stay on the
 * server until the reveal.
 *
 * Outcome: players are ordered by how many others picked the same picture (more is better); equal
 * counts tie, as they fall. A round needs three valid votes to mean anything (facts.minEntries).
 * Timing never matters.
 */
import { defineGame, type Outcome, PlayerError } from '@duncederby/shared/game/contract.ts'
import { createRng } from '@duncederby/shared/profile/rng.ts'
import { facts } from './game.ts'
import { PICTURE_DAYS, type Picture } from './pictures.ts'
import type { LockedVote, ThinkShow, ThinkTask, VoteView } from './view.ts'

export interface ThinkRound {
  seed: number
  pictures: readonly Picture[]
}

export interface Vote {
  picture: string
}

const SETS = [PICTURE_DAYS[1], PICTURE_DAYS[2], PICTURE_DAYS[3]] as ReadonlyArray<readonly Picture[]>

/** One of the three sets by the seed, in an order shuffled by the seed. */
export function thinkTask(seed: number): ThinkRound {
  const set = [...(SETS[(seed >>> 0) % SETS.length] as readonly Picture[])]
  const rng = createRng(seed >>> 0)
  for (let i = set.length - 1; i > 0; i--) {
    const j = rng.int(0, i)
    const t = set[i] as Picture
    set[i] = set[j] as Picture
    set[j] = t
  }
  return { seed, pictures: set }
}

const labelOf = (t: ThinkRound, id: string): string => t.pictures.find((p) => p.id === id)?.label ?? id

/** Votes per picture over the valid votes. */
function counts(subs: ReadonlyMap<string, Vote | null>): Map<string, number> {
  const out = new Map<string, number>()
  for (const v of subs.values()) if (v) out.set(v.picture, (out.get(v.picture) ?? 0) + 1)
  return out
}

export default defineGame<ThinkRound, Vote>({
  facts,
  task: thinkTask,
  publicTask: (t): ThinkTask => ({ pictures: t.pictures.map((p) => ({ id: p.id, label: p.label })) }),
  submission(t, input) {
    const picture = (input as { picture?: unknown } | null)?.picture
    if (typeof picture !== 'string' || !t.pictures.some((p) => p.id === picture)) throw new PlayerError('That picture is not in this round.')
    return { picture }
  },
  resolve(_t, subs) {
    const c = counts(subs)
    const valid = [...subs.values()].filter(Boolean).length
    const out = new Map<string, Outcome>()
    for (const [id, v] of subs) {
      if (!v) out.set(id, null)
      else out.set(id, { rank: valid - ((c.get(v.picture) ?? 1) - 1), measure: null })
    }
    return out
  },
  lockedView: (t, v): LockedVote => ({ picture: v.picture, label: labelOf(t, v.picture) }),
  entryView: (t, v, all): VoteView => ({ picture: v.picture, label: labelOf(t, v.picture), same: (counts(all).get(v.picture) ?? 1) - 1 }),
  show(t, subs): ThinkShow {
    const c = counts(subs)
    const pictures = t.pictures.map((p) => ({ id: p.id, label: p.label, votes: c.get(p.id) ?? 0 }))
    const most = Math.max(0, ...pictures.map((p) => p.votes))
    return { pictures, top: most > 0 ? pictures.filter((p) => p.votes === most).map((p) => p.id) : [] }
  },
  logEntry: (_t, v) => ({ picture: v.picture }),
})
