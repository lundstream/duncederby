/**
 * The painted reveal's beats, in milliseconds from the release (DOM-free, so the capture script and the
 * tests can use them). The roll is replayed at SPEED times real speed, the same for every desk, and lasts
 * the desk's own roll whatever anyone pressed, so its length tells nothing. After the roll and a short
 * pause, the names, the verdict and the gavel follow the studio's shared rhythm at this game's PACE, so
 * that eight players' reveal fits in eight seconds even on the slowest desk the generator makes.
 */

/** The books slide away over this long. */
export const BOOKS_MS = 400
/** Every chalk starts rolling (while the books are still going). */
export const ROLL_AT = 250
/** The roll is shown this many times faster than real time. */
export const SPEED = 1.5
/** A fallen chalk's drop from the edge to the floor, in the desk's own time (shown SPEED times faster too). */
export const DROP_MS = 420
/** The unnamed pause after the roll, the same in every room; the close-up comes in during it. */
export const PAUSE_MS = 350
/** The close-up's fade in. */
export const CLOSEUP_MS = 250
/** The desk makes room for the table in one movement, from the verdict on. */
export const TRANSITION_MS = 450
/** The names, the verdict and the gavel: the studio's rhythm, quicker than its own default. */
export const PACE = { batch: 300, verdict: 400, gavel: 400 } as const

/** How long the roll takes on the TV: the desk's roll to the edge and a drop, at SPEED. */
export const rollShownMs = (edgeMs: number): number => Math.ceil((edgeMs + DROP_MS) / SPEED)

/** When the last chalk has come to rest: the desk's whole roll and a drop, whatever anyone pressed. */
export const rollEndOf = (edgeMs: number, anyStop: boolean): number => (anyStop ? ROLL_AT + rollShownMs(edgeMs) : BOOKS_MS)

/** The longest a reveal of `players` can take on a desk whose roll is `edgeMs`: the beats' own sum. */
export function longestReveal(edgeMs: number, players: number): number {
  const batches = Math.min(3, Math.max(0, players - 2))
  return rollEndOf(edgeMs, true) + PAUSE_MS + batches * PACE.batch + PACE.verdict + Math.max(PACE.gavel, TRANSITION_MS)
}
