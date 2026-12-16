/**
 * Which look the Party TV shows: today's pixel stage or the painted studio. Pure, so the rules are
 * tested without a browser.
 *
 * - A scene is one phase of one round. Its game decides whether the scene may be painted: the game
 *   the round or the reveal belongs to, never the playlist. Only the lobby and the final standings,
 *   which belong to no round, look at the playlist: painted when every entry opts in.
 * - The look is settled when a scene begins and kept through it. If the art becomes ready in the
 *   middle of a scene, only the lobby and a closed round may switch at once. A running round keeps
 *   the pixel stage to its end, and a reveal until its sequence is long over: what a TV that was
 *   loaded again then shows is the settled standings.
 */
import type { Phase, StageSnapshot } from '@duncederby/shared/protocol.ts'

export type Look = 'pixel' | 'painted'

/** ?look=pixel on the stage's address forces the pixel stage (and no painted file is ever asked for). */
export function pixelForced(search: string): boolean {
  return new URLSearchParams(search).get('look') === 'pixel'
}

/** One phase of one round of one session: the unit a look is settled for. */
export function sceneKey(s: StageSnapshot): string {
  return `${s.phase}|${s.game?.id ?? ''}|${s.game?.round?.played ?? ''}`
}

/** The ids of the games a scene must be able to paint. */
export function sceneGames(s: StageSnapshot): string[] {
  if (s.phase === 'lobby' || s.phase === 'finished') return [...new Set(s.playlist)]
  const id = s.phase === 'revealed' ? s.game?.points?.reveal?.game : s.game?.round?.game
  return id ? [id] : []
}

/** Whether the scene may be painted: the Points format, and every game it belongs to opts in. */
export function sceneEligible(s: StageSnapshot, optsIn: (id: string) => boolean): boolean {
  if (s.format !== 'points') return false
  const games = sceneGames(s)
  return games.length > 0 && games.every(optsIn)
}

/** Phases in which nobody aims and nothing is being revealed: a late upgrade may happen at once. */
const SAFE: ReadonlySet<Phase> = new Set<Phase>(['lobby', 'round-closed'])

/** A reveal or an end this old (ms) has nothing left to show in steps: it counts as settled. */
export const SETTLED_MS = 6000

export class LookLatch {
  private key: string | null = null
  private look: Look = 'pixel'

  /** The look for this moment; `ready` means every painted file this scene needs has decoded. */
  next(scene: { key: string; phase: Phase; eligible: boolean; ready: boolean; settled?: boolean }): Look {
    const can = scene.eligible && scene.ready
    if (scene.key !== this.key) {
      this.key = scene.key
      this.look = can ? 'painted' : 'pixel'
    } else if (this.look === 'pixel' && can && (SAFE.has(scene.phase) || scene.settled)) this.look = 'painted'
    return this.look
  }
}
