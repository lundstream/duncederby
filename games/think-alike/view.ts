/** What the browser sees of Think Like Everyone Else (shared by the server part and the screens). */

export interface PictureRef {
  id: string
  label: string
}

/** The task: nine pictures in the round's order. */
export interface ThinkTask {
  pictures: PictureRef[]
}

/** The owner's locked vote. */
export interface LockedVote {
  picture: string
  label: string
}

/** A vote at the reveal. */
export interface VoteView extends LockedVote {
  /** How many others picked the same picture. */
  same: number
}

/** The room at the reveal: the counts per picture in the round's order. */
export interface ThinkShow {
  pictures: Array<PictureRef & { votes: number }>
  /** The most picked; several share the top; empty when nobody voted. */
  top: string[]
}
