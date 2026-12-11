/**
 * The cards as pixel art, 22 x 30 virtual pixels: a cream card with a notched outline, the shape
 * (14 x 14) and one to three dots below it. The two patterns differ in colour and in stripes, so
 * either is enough to tell them apart: a plain shape is solid blue (`secondary`), a striped shape
 * is yellow (`primary`) with 2-pixel dark stripes (`outline`), a yellow band at its top and bottom.
 * Drawn from the card's properties, so the art and the rules can never disagree.
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { colorIndex, emptyGrid, type PixelGrid, TRANSPARENT } from '@duncederby/shared/profile/sprites/grid.ts'
import type { Card } from './cards.ts'

export const CARD_W = 22
export const CARD_H = 30
const SHAPE_TOP = 4
const SHAPE_LEFT = 4
const SHAPE_SIZE = 14

/** Whether (x, y) is inside the shape. */
function inShape(card: Card, x: number, y: number): boolean {
  const r = y - SHAPE_TOP
  if (r < 0 || r >= SHAPE_SIZE) return false
  if (card.shape === 'square') return x >= SHAPE_LEFT && x < SHAPE_LEFT + SHAPE_SIZE
  // Triangle with a two-pixel apex, widening by one pixel on each side every second row.
  const half = 1 + Math.floor(r / 2)
  const centre = SHAPE_LEFT + SHAPE_SIZE / 2 // between two pixels: the card is an even width
  return x >= centre - half && x < centre + half
}

const DOTS_TOP = 21
const DOT_X: Record<Card['dots'], number[]> = { 1: [9], 2: [5, 13], 3: [3, 9, 15] }

function setPixel(grid: PixelGrid, x: number, y: number, color: ColorName | null): void {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return
  grid.data[y * grid.width + x] = color === null ? TRANSPARENT : colorIndex(color)
}

const cache = new Map<string, PixelGrid>()

export function cardGrid(card: Card): PixelGrid {
  const key = `${card.shape}/${card.pattern}/${card.dots}`
  const hit = cache.get(key)
  if (hit) return hit
  const g = emptyGrid(CARD_W, CARD_H)
  for (let y = 0; y < CARD_H; y++) {
    for (let x = 0; x < CARD_W; x++) {
      const edgeX = x === 0 || x === CARD_W - 1
      const edgeY = y === 0 || y === CARD_H - 1
      if (edgeX && edgeY) continue // notched corner
      setPixel(g, x, y, edgeX || edgeY ? 'outline' : 'paper')
    }
  }
  for (let y = SHAPE_TOP; y < SHAPE_TOP + SHAPE_SIZE; y++) {
    for (let x = SHAPE_LEFT - 1; x <= SHAPE_LEFT + SHAPE_SIZE; x++) {
      if (!inShape(card, x, y)) continue
      const edge = !inShape(card, x - 1, y) || !inShape(card, x + 1, y) || !inShape(card, x, y - 1) || !inShape(card, x, y + 1)
      if (edge) setPixel(g, x, y, 'outline')
      else if (card.pattern === 'plain') setPixel(g, x, y, 'secondary')
      else setPixel(g, x, y, Math.floor((y - SHAPE_TOP) / 2) % 2 === 0 ? 'primary' : 'outline')
    }
  }
  for (const left of DOT_X[card.dots]) {
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const corner = (dx === 0 || dx === 3) && (dy === 0 || dy === 3)
        if (!corner) setPixel(g, left + dx, DOTS_TOP + dy, 'outline')
      }
    }
  }
  cache.set(key, g)
  return g
}
