/**
 * Draws the cast on a stage: the Host, the Judge and the plain Chat figure, standing with their
 * feet on a given row and centered on a given column, optionally wearing the dunce cap overlay.
 * All of them are role grids from the asset manifest.
 */
import { CAP_ANCHORS, CAST_CAP_BRIM } from '@duncederby/shared/profile/sprites/art/cast-extras.ts'
import { drawSprite, sprite } from '../profile/sprites/bank.ts'
import type { Pen } from './stage-draw.ts'

export type CastMember = 'host' | 'judge' | 'chat'

export const CAST_SPRITE: Record<CastMember, string> = {
  host: 'cast-host',
  judge: 'cast-judge',
  chat: 'cast-chat',
}

/** Top-left of a figure standing with its feet on `feetY`, centered on `centerX`. */
export function figureAt(who: CastMember, centerX: number, feetY: number, scale = 1): { x: number; y: number } {
  const g = sprite(CAST_SPRITE[who])
  return { x: centerX - Math.floor((g.width * scale) / 2), y: feetY - g.height * scale }
}

export function drawCastFigure(pen: Pen, who: CastMember, centerX: number, feetY: number, o: { cap?: boolean; scale?: number } = {}): void {
  const k = o.scale ?? 1
  const at = figureAt(who, centerX, feetY, k)
  drawSprite(pen.ctx, CAST_SPRITE[who], at.x, at.y, pen.palette, k)
  if (o.cap && who !== 'judge') drawCap(pen, who, at, k)
}

/** The cap on a figure whose top-left is `at`. */
export function drawCap(pen: Pen, who: 'host' | 'chat', at: { x: number; y: number }, scale = 1, lift = 0): void {
  const anchor = CAP_ANCHORS[who]
  drawSprite(pen.ctx, 'cast-cap', at.x + (anchor.x - CAST_CAP_BRIM.x) * scale, at.y + (anchor.y - CAST_CAP_BRIM.y) * scale - lift, pen.palette, scale)
}
