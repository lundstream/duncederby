/**
 * The painted reveal's own opening, in milliseconds from the release (DOM-free, so the capture script and
 * the tests can use it). What follows the roll and the pause is the studio's shared rhythm.
 */

/** The books slide away. */
export const BOOKS_MS = 700
/** Every chalk starts rolling. */
export const ROLL_AT = 800
/** A fallen chalk's drop from the edge to the floor. */
export const DROP_MS = 420
/** The unnamed pause after the roll, the same in every room. */
export const PAUSE_MS = 1000

/** When the last chalk has come to rest: the desk's whole roll and a drop, whatever anyone pressed. */
export const rollEndOf = (edgeMs: number, anyStop: boolean): number => (anyStop ? ROLL_AT + edgeMs + DROP_MS : BOOKS_MS)
