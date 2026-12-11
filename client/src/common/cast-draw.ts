/**
 * Draws the cast on a stage: the Host, the Judge and the plain Chat figure, standing with their
 * feet on a given row and centered on a given column, optionally wearing the dunce cap.
 *
 * The sprites come from the asset manifest (role grids). A figure whose sprite is not in the
 * manifest is skipped, so the screens work while the cast is being drawn.
 */
import { SPRITE_IDS } from '@duncederby/shared/profile/sprites/manifest.ts'
import { drawSprite, sprite } from '../profile/sprites/bank.ts'
import type { Pen } from './stage-draw.ts'

export type CastMember = 'host' | 'judge' | 'chat'

export const CAST_SPRITE: Record<CastMember, string> = {
  host: 'cast-host',
  judge: 'cast-judge',
  chat: 'cast-chat',
}

/** Where the cap sits on each figure, in that figure's pixels; filled in by the cast art. */
export type CapAnchors = Partial<Record<CastMember, { x: number; y: number }>>

let capAnchors: CapAnchors = {}
let capSpriteId: string | null = null
let capBrim = { x: 0, y: 0 }

/** Registers the cap overlay and where it goes on each figure (called by the cast module). */
export function registerCap(id: string, brim: { x: number; y: number }, anchors: CapAnchors): void {
  capSpriteId = id
  capBrim = brim
  capAnchors = anchors
}

export function drawCastFigure(pen: Pen, who: CastMember, centerX: number, feetY: number, o: { cap?: boolean; scale?: number } = {}): void {
  const id = CAST_SPRITE[who]
  if (!SPRITE_IDS.includes(id)) return
  const k = o.scale ?? 1
  const g = sprite(id)
  const left = centerX - Math.floor((g.width * k) / 2)
  const top = feetY - g.height * k
  drawSprite(pen.ctx, id, left, top, pen.palette, k)
  const anchor = capAnchors[who]
  if (o.cap && capSpriteId && anchor) drawSprite(pen.ctx, capSpriteId, left + (anchor.x - capBrim.x) * k, top + (anchor.y - capBrim.y) * k, pen.palette, k)
}
