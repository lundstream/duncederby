/**
 * How long the current reveal has been showing, from the server's word and this page's own clock.
 *
 * Every snapshot says how old the reveal was when it was made (`revealAgeMs`). The page counts on
 * from there with performance.now(), which never jumps. A repeated snapshot of the same reveal can
 * only move the age forwards (the one that travelled fastest is the most exact), so a sequence never
 * restarts and never runs backwards; another reveal, or another session, starts its own clock.
 */
import type { StageSnapshot } from '@duncederby/shared/protocol.ts'

export class RevealClock {
  private key = ''
  /** performance.now() at which the current reveal was shown. */
  private start = 0

  /** Takes a snapshot that arrived at `now` (performance.now()). */
  read(s: Pick<StageSnapshot, 'phase' | 'game'>, now: number): void {
    const age = s.game?.revealAgeMs
    if (age === null || age === undefined) return
    const key = `${s.game?.id}|${s.game?.round?.played ?? ''}|${s.phase}`
    const start = now - age
    if (key !== this.key) {
      this.key = key
      this.start = start
    } else this.start = Math.min(this.start, start)
  }

  age(now: number): number {
    return Math.max(0, now - this.start)
  }
}
