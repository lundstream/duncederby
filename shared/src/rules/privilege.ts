/**
 * Streamer privilege: the Host cuts in every qualifying round but is never eliminated before the
 * final. The stamp "Saved by streamer privilege" is shown only when the Host would have been out:
 * the Host's deviation is strictly worse than the last advancing viewer's, or the Host missed.
 * A round in which no viewer advanced (nobody cut, the round is replayed) saves nobody.
 */
import { rankOf, type Entry } from './entry.ts'

export function hostSaved(hostCut: Entry | null, lastAdvancing: Entry | null): boolean {
  if (!lastAdvancing) return false
  if (!hostCut) return true
  return rankOf(hostCut) > rankOf(lastAdvancing)
}
