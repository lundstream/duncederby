/**
 * What the browser sees of Half Baked (shared by the server part and the screens). Nothing here is
 * secret: the cake is the puzzle, and every client generates it from the round's seed.
 */

/** The task as every role sees it while the round is open. */
export interface HalfBakedTask {
  cakeSeed: number
}

/** A locked cut: the column boundary and the cake pixels on each side, counted by the server. */
export interface CutView {
  position: number
  left: number
  right: number
}

/** The picture of a round at the reveal (and of a solo result). */
export interface HalfBakedShow {
  /** The best possible cut on this cake (a column boundary). */
  optimum: number
  /** How many cuts landed on each column boundary (index = position), the Stream Host's left out. */
  spread: number[]
}

export function isCutView(v: unknown): v is CutView {
  const c = v as Partial<CutView> | null
  return !!c && Number.isInteger(c.position) && Number.isInteger(c.left) && Number.isInteger(c.right)
}
