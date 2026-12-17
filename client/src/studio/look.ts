/**
 * Which look the Party TV shows: today's pixel stage or the painted studio. Pure, so the rules are
 * tested without a browser.
 *
 * - A scene is one phase of one round. Its game decides whether the scene may be painted: the game
 *   the round or the reveal belongs to, never the playlist. Only the lobby and the final standings,
 *   which belong to no round, look at the playlist: painted when every entry opts in.
 * - The look is settled when a scene begins and kept through it. If the art becomes ready in the
 *   middle of a scene, only the lobby and a closed round may switch at once. A running round keeps
 *   the pixel stage to its end, and so does a reveal: its look never changes.
 * - A page that is loaded (or loaded again) when a result is already out waits for the art, with a
 *   neutral picture, and then shows the settled painted result. The wait is bounded: if the art fails or
 *   takes longer than LOAD_WAIT_MS, the pixel stage has this scene for good.
 */
import type { Phase, StageSnapshot } from '@duncederby/shared/protocol.ts'

export type Look = 'pixel' | 'painted' | 'loading'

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

/**
 * Whether the scene may be painted: the Points format, and every game it belongs to opts in. Null while
 * that is not known, because a game's browser part has not arrived (`optsIn` answers null for it).
 */
export function sceneEligible(s: StageSnapshot, optsIn: (id: string) => boolean | null): boolean | null {
  if (s.format !== 'points') return false
  const answers = sceneGames(s).map(optsIn)
  if (answers.length === 0 || answers.includes(false)) return false
  return answers.includes(null) ? null : true
}

/** Phases in which nobody aims and nothing is being revealed: a late upgrade may happen at once. */
const SAFE: ReadonlySet<Phase> = new Set<Phase>(['lobby', 'round-closed'])
/** Phases in which a result is out. */
const OUT: ReadonlySet<Phase> = new Set<Phase>(['revealed', 'finished'])

/** A page that comes to a result waits this long for the art (ms, from its first snapshot). */
export const LOAD_WAIT_MS = 6000

/**
 * An age (ms) past every beat of any reveal: what a page that missed the reveal is given instead of its real age.
 * A game's reveal may play a task in real time first (a roll of up to 8 s), so this is well past the longest.
 */
export const SETTLED_MS = 20_000

export interface Scene {
  key: string
  phase: Phase
  eligible: boolean | null
  /** Every painted file this scene needs has decoded. */
  ready: boolean
  /** One of them never will. */
  failed: boolean
}

export class LookLatch {
  private key: string | null = null
  private look: Look = 'pixel'
  private since = 0
  private came = false

  /** This page came to the scene when its result was already out: it never plays the sequence. */
  get cameLate(): boolean {
    return this.came
  }

  /** The wait is over without the art: the next look is the pixel stage's. */
  expired(now: number): boolean {
    return this.look === 'loading' && now - this.since >= LOAD_WAIT_MS
  }

  /** The look for this moment; `now` is the page's monotonic clock. */
  next(scene: Scene, now: number): Look {
    const can = scene.eligible === true && scene.ready && !scene.failed
    const hopeless = scene.eligible === false || scene.failed
    if (scene.key !== this.key) {
      this.came = this.key === null && OUT.has(scene.phase)
      this.key = scene.key
      this.since = now
      this.look = can ? 'painted' : this.came && !hopeless ? 'loading' : 'pixel'
    } else if (this.look === 'loading') {
      if (hopeless || this.expired(now)) this.look = 'pixel'
      else if (can) this.look = 'painted'
    } else if (this.look === 'pixel' && can && SAFE.has(scene.phase)) this.look = 'painted'
    return this.look
  }
}
