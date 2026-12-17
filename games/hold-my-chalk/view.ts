/**
 * What the browser sees of Hold My Chalk (shared by the server part, the screens and the bot). The desk
 * is the puzzle and is public: every client generates it from the round's seed. A press is the
 * player's own; before the release nobody else, not even the stage, learns when it came or where the
 * chalk stopped, and its owner learns only that it is in.
 */

/** The task as every role sees it while the round is open. */
export interface ChalkTask {
  deskSeed: number
}

/** The owner's locked press while the round is open: that it is in, and nothing about where. */
export interface LockedStop {
  stopped: true
}

/** A press at the reveal: when it came on the player's own clock, where the chalk was, and how that went. */
export interface StopView {
  elapsedMs: number
  positionMm: number
  /** The chalk's middle was past the edge: it fell. */
  fell: boolean
  /** On the desk: mm from the edge. Fallen: mm over the edge. */
  distanceMm: number
}

/** The round's picture at the reveal (and of a solo result). */
export interface ChalkShow {
  /** The best possible stop on this desk: the last whole millisecond before the chalk falls. */
  best: StopView
  /** Where the stops landed, the Stream Host's left out: counts in BINS equal stretches of the desk, and the falls. */
  crowd: { bins: number[]; fell: number }
}

/** The stretches of the desk the crowd picture counts in. */
export const BINS = 40

export function isStopView(v: unknown): v is StopView {
  const s = v as Partial<StopView> | null
  return !!s && Number.isInteger(s.elapsedMs) && Number.isInteger(s.positionMm) && typeof s.fell === 'boolean' && Number.isInteger(s.distanceMm)
}
