/**
 * The final: the Host against the Challenger, one cut each on a new cake. The smaller deviation
 * wins. A missed cut ranks below any cut. An exact tie goes to the Challenger if the Host was saved
 * by streamer privilege at least once, otherwise the win is shared. If both miss, the win is
 * shared. The loser wears the dunce cap; in a shared win nobody does.
 */
import { deviation, type ScoredCut } from './cut.ts'

export type FinalWinner = 'host' | 'challenger' | 'shared'
export type FinalReason = 'closer' | 'tie-after-privilege' | 'tie' | 'both-missed' | 'host-missed' | 'challenger-missed'

export interface FinalOutcome {
  winner: FinalWinner
  reason: FinalReason
  /** Who wears the dunce cap: the loser, or nobody in a shared win. */
  capOn: 'host' | 'challenger' | null
}

export function decideFinal(host: ScoredCut | null, challenger: ScoredCut | null, hostSaves: number): FinalOutcome {
  const result = (winner: FinalWinner, reason: FinalReason): FinalOutcome => ({
    winner,
    reason,
    capOn: winner === 'host' ? 'challenger' : winner === 'challenger' ? 'host' : null,
  })
  if (!host && !challenger) return result('shared', 'both-missed')
  if (!host) return result('challenger', 'host-missed')
  if (!challenger) return result('host', 'challenger-missed')
  const dh = deviation(host)
  const dc = deviation(challenger)
  if (dh < dc) return result('host', 'closer')
  if (dc < dh) return result('challenger', 'closer')
  return hostSaves > 0 ? result('challenger', 'tie-after-privilege') : result('shared', 'tie')
}
