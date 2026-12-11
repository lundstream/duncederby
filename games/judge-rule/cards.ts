/**
 * The twelve cards. Every combination of shape (2), pattern (2) and dots (3) exists exactly once.
 * The letters are internal ids: they are never shown to the player.
 */

export type Shape = 'triangle' | 'square'
export type Pattern = 'striped' | 'plain'
export type Dots = 1 | 2 | 3

export interface Card {
  id: string
  shape: Shape
  pattern: Pattern
  dots: Dots
}

const card = (id: string, shape: Shape, pattern: Pattern, dots: Dots): Card => ({ id, shape, pattern, dots })

export const CARDS: Readonly<Record<string, Card>> = {
  A: card('A', 'square', 'plain', 2),
  B: card('B', 'triangle', 'striped', 3),
  C: card('C', 'triangle', 'plain', 3),
  D: card('D', 'square', 'plain', 3),
  E: card('E', 'square', 'striped', 1),
  F: card('F', 'square', 'plain', 1),
  G: card('G', 'square', 'striped', 3),
  H: card('H', 'triangle', 'striped', 1),
  I: card('I', 'triangle', 'striped', 2),
  J: card('J', 'triangle', 'plain', 1),
  K: card('K', 'triangle', 'plain', 2),
  L: card('L', 'square', 'striped', 2),
}

export function cardById(id: string): Card {
  const c = CARDS[id]
  if (!c) throw new Error(`Unknown card ${id}`)
  return c
}

/** Words for a card, for screen readers. */
export function cardLabel(c: Card): string {
  return `${c.pattern} ${c.shape}, ${c.dots} ${c.dots === 1 ? 'dot' : 'dots'}`
}

/** "one dot", "two dots", "three dots" */
export function dotsWords(dots: Dots): string {
  return `${['one', 'two', 'three'][dots - 1]} ${dots === 1 ? 'dot' : 'dots'}`
}

/** A card in a sentence: "striped triangle with one dot". */
export function cardPhrase(c: Card): string {
  return `${c.pattern} ${c.shape} with ${dotsWords(c.dots)}`
}
