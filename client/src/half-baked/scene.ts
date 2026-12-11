/**
 * Half Baked scene layout and drawing for every stage. Browser only (draws on a canvas).
 *
 * Phone stage (180 x 320): plate and cake in the upper half, the scale at the bottom.
 * Host stage (320 x 180): the scale fills the stage under a text area.
 * Demo stage (180 x 148): plate and scale share one space; the scale takes the plate's place once
 * the pieces leave it, so the result appears where the player is already looking.
 */
import type { Palette } from '@duncederby/shared/profile/palettes.ts'
import { resolveColor } from '@duncederby/shared/profile/palettes.ts'
import { drawGrid, drawSprite, sprite } from '../profile/sprites/bank.ts'
import { KNIFE_SEAM_X, KNIFE_TIP_Y } from '@duncederby/shared/profile/sprites/art/knife.ts'
import { BASE_ANCHOR, BEAM_HALF_LENGTH, PAN_ANCHOR, PIVOT_IN_BEAM, beamOffset, beamSpriteId } from '@duncederby/shared/profile/sprites/art/scale.ts'
import type { PixelGrid } from '@duncederby/shared/profile/sprites/grid.ts'
import { splitAt, type Cake } from '@duncederby/shared/half-baked/cake.ts'
import { cakeGrid, cutPieces, plateGrid, shadowGrid, type Piece } from '@duncederby/shared/half-baked/render.ts'
import { judgeCut, type CutResult } from '@duncederby/shared/half-baked/scoring.ts'

export interface Point {
  x: number
  y: number
}

export interface StageLayout {
  width: number
  height: number
  /** Center of the cake's bounding box. */
  cakeCenter: Point
  /** The scale's pivot. */
  pivot: Point
  /**
   * The plate and the scale share one space: the plate is shown while aiming and cutting, the
   * scale from the moment the pieces leave the plate. Otherwise both are always shown.
   */
  shared?: boolean
}

export const PHONE_LAYOUT: StageLayout = { width: 180, height: 320, cakeCenter: { x: 90, y: 110 }, pivot: { x: 90, y: 288 } }
export const HOST_LAYOUT: StageLayout = { width: 320, height: 180, cakeCenter: { x: 160, y: 90 }, pivot: { x: 160, y: 150 } }
/**
 * The largest plate reaches 61 px above and below the cake's center and the knife rests 19 px
 * above the plate; pieces on the pans reach at most 110 px above the pivot and the base 29 px
 * below it. With the pivot 30 px below the cake's center both scenes fit the same 3..144 rows.
 */
export const DEMO_LAYOUT: StageLayout = { width: 180, height: 148, cakeCenter: { x: 90, y: 83 }, pivot: { x: 90, y: 113 }, shared: true }

export interface PreparedCake {
  cake: Cake
  seed: number
  cakeGrid: PixelGrid
  plate: PixelGrid
  shadow: PixelGrid
  /** Top-left of the cake's bounding box on the stage. */
  origin: Point
  /** Top-left of the plate on the stage. */
  plateAt: Point
}

export function prepareCake(cake: Cake, layout: StageLayout): PreparedCake {
  const origin = { x: layout.cakeCenter.x - Math.floor(cake.width / 2), y: layout.cakeCenter.y - Math.floor(cake.height / 2) }
  const plate = plateGrid(cake)
  return {
    cake,
    seed: cake.seed,
    cakeGrid: cakeGrid(cake),
    plate: plate.grid,
    shadow: shadowGrid(cake, plate),
    origin,
    plateAt: { x: origin.x + plate.offsetX, y: origin.y + plate.offsetY },
  }
}

export interface PreparedCut {
  cut: number
  result: CutResult
  /** The pieces, trimmed to their own pixels; null when the cut leaves nothing on that side. */
  left: Piece | null
  right: Piece | null
}

/** Everything about one cut: the counts, the verdict (from judgeCut) and the two pieces. */
export function prepareCut(p: PreparedCake, cut: number): PreparedCut {
  const counts = splitAt(p.cake, cut)
  const { left, right } = cutPieces(p.cake, cut, p.cakeGrid)
  return { cut, result: judgeCut(counts.left, counts.right), left, right }
}

export interface PanPlacement {
  /** Top-left of the pan sprite. */
  at: Point
  /** Center column of the pan. */
  centerX: number
  /** Row just above the pan's rim, where a piece's bottom row goes. */
  restY: number
}

export function pans(layout: StageLayout, tilt: number): { left: PanPlacement; right: PanPlacement } {
  const place = (dx: number): PanPlacement => {
    const coreTop = layout.pivot.y + beamOffset(dx, tilt)
    const centerX = layout.pivot.x + dx
    const top = coreTop - 1 - PAN_ANCHOR.y
    return { at: { x: centerX - PAN_ANCHOR.x, y: top }, centerX, restY: top - 1 }
  }
  return { left: place(-BEAM_HALF_LENGTH), right: place(BEAM_HALF_LENGTH) }
}

/** Where each piece rests on its pan: centered on the pan, its lowest row on the dish, kept inside the stage. */
export function piecesOnPans(layout: StageLayout, tilt: number, c: PreparedCut): { left: Point; right: Point } {
  const p = pans(layout, tilt)
  const put = (pan: PanPlacement, piece: Piece | null): Point => {
    if (!piece) return { x: pan.centerX, y: pan.restY }
    const { width: w, height: h } = piece.grid
    const x = Math.max(2, Math.min(layout.width - 2 - w, pan.centerX - Math.floor(w / 2)))
    return { x, y: pan.restY - h + 1 }
  }
  return { left: put(p.left, c.left), right: put(p.right, c.right) }
}

/** Where each piece sits while still on the plate: its place in the whole cake. */
export function piecesOnPlate(p: PreparedCake, c: PreparedCut): { left: Point; right: Point } {
  const at = (piece: Piece | null): Point => (piece ? { x: p.origin.x + piece.dx, y: p.origin.y + piece.dy } : { x: p.origin.x, y: p.origin.y })
  return { left: at(c.left), right: at(c.right) }
}

export function drawPieces(ctx: CanvasRenderingContext2D, c: PreparedCut, at: { left: Point; right: Point }, palette: Palette): void {
  if (c.left) drawGrid(ctx, c.left.grid, at.left.x, at.left.y, palette)
  if (c.right) drawGrid(ctx, c.right.grid, at.right.x, at.right.y, palette)
}

export function fillStage(ctx: CanvasRenderingContext2D, layout: StageLayout, palette: Palette): void {
  ctx.fillStyle = resolveColor(palette, 'stage')
  ctx.fillRect(0, 0, layout.width, layout.height)
}

export function drawPlate(ctx: CanvasRenderingContext2D, p: PreparedCake, palette: Palette, shadow: boolean): void {
  drawGrid(ctx, p.plate, p.plateAt.x, p.plateAt.y, palette)
  if (shadow) drawGrid(ctx, p.shadow, p.plateAt.x, p.plateAt.y, palette)
}

export function drawScale(ctx: CanvasRenderingContext2D, layout: StageLayout, tilt: number, palette: Palette): void {
  drawSprite(ctx, 'scale-base', layout.pivot.x - BASE_ANCHOR.x, layout.pivot.y - BASE_ANCHOR.y, palette)
  drawSprite(ctx, beamSpriteId(tilt), layout.pivot.x - PIVOT_IN_BEAM.x, layout.pivot.y - PIVOT_IN_BEAM.y, palette)
  const p = pans(layout, tilt)
  drawSprite(ctx, 'scale-pan', p.left.at.x, p.left.at.y, palette)
  drawSprite(ctx, 'scale-pan', p.right.at.x, p.right.at.y, palette)
}

/** The knife with its blade seam on the cut boundary and its tip at `tipY`. */
export function drawKnife(ctx: CanvasRenderingContext2D, boundaryX: number, tipY: number, palette: Palette): void {
  drawSprite(ctx, 'knife', boundaryX - KNIFE_SEAM_X, tipY - KNIFE_TIP_Y, palette)
}

/** A settled reveal: the scale at the cut's tilt with both pieces resting on the pans. */
export function drawSettledReveal(ctx: CanvasRenderingContext2D, layout: StageLayout, c: PreparedCut, palette: Palette): void {
  drawScale(ctx, layout, c.result.tilt, palette)
  drawPieces(ctx, c, piecesOnPans(layout, c.result.tilt, c), palette)
}

/**
 * Rows covered by the settled reveal (both pieces on the tipped scale, down to the scale's foot),
 * as [top, bottom) in virtual pixels. Lets a page check that the whole result is in view.
 */
export function revealRows(layout: StageLayout, c: PreparedCut): { top: number; bottom: number } {
  const at = piecesOnPans(layout, c.result.tilt, c)
  const panTop = Math.min(...Object.values(pans(layout, c.result.tilt)).map((p) => p.at.y))
  const top = Math.min(panTop, c.left ? at.left.y : panTop, c.right ? at.right.y : panTop)
  const base = sprite('scale-base')
  return { top, bottom: layout.pivot.y - BASE_ANCHOR.y + base.height }
}

/** The first column boundary whose displayed split is exactly `leftPct`/`100 - leftPct`, or null. */
export function findCutWithLeftPercent(p: PreparedCake, leftPct: number): number | null {
  for (let c = 0; c <= p.cake.width; c++) {
    const { left, right } = splitAt(p.cake, c)
    if (judgeCut(left, right).leftPct === leftPct) return c
  }
  return null
}

/** The row where the knife tip rests while aiming: just above the plate. */
export function knifeRestY(p: PreparedCake): number {
  return p.plateAt.y - 1
}

/**
 * The cut line, drawn at device resolution exactly on the column boundary (a boundary has no width
 * in virtual pixels). Two device pixels or more, centered on the boundary, across the plate.
 */
export function drawCutLine(ctx: CanvasRenderingContext2D, p: PreparedCake, cut: number, deviceScale: number, palette: Palette): void {
  const x = (p.origin.x + cut) * deviceScale
  const half = Math.max(1, Math.floor(deviceScale / 3))
  const top = (p.plateAt.y + 1) * deviceScale
  const bottom = (p.plateAt.y + p.plate.height - 1) * deviceScale
  ctx.fillStyle = resolveColor(palette, 'outline')
  ctx.fillRect(Math.round(x - half), top, half * 2, bottom - top)
}

/** How far above the fingertip the touch marker sits, and how long it is, in virtual pixels. */
export const TOUCH_MARKER = { gap: 8, length: 26 } as const

/**
 * While a finger aims, the cut line just above the fingertip is drawn wider with light edges, so
 * the player sees exactly where the cut is although the finger covers the touch point. Device
 * resolution, centered on the boundary; it never hides more than the boundary itself.
 */
export function drawTouchMarker(ctx: CanvasRenderingContext2D, p: PreparedCake, cut: number, touchY: number, deviceScale: number, palette: Palette): void {
  const x = (p.origin.x + cut) * deviceScale
  const core = Math.max(1, Math.floor(deviceScale / 3)) + 1
  const edge = Math.max(1, Math.floor(deviceScale / 2))
  const bottomV = Math.max(p.plateAt.y + TOUCH_MARKER.length, Math.round(touchY) - TOUCH_MARKER.gap)
  const top = (bottomV - TOUCH_MARKER.length) * deviceScale
  const height = TOUCH_MARKER.length * deviceScale
  ctx.fillStyle = resolveColor(palette, 'paper')
  ctx.fillRect(Math.round(x - core - edge), top, (core + edge) * 2, height)
  ctx.fillStyle = resolveColor(palette, 'outline')
  ctx.fillRect(Math.round(x - core), top, core * 2, height)
}
