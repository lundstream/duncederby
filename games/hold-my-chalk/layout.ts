/**
 * Where things are on the input's surfaces, in virtual pixels (DOM-free, so tests and the capture script
 * can use them): the phone and solo (180 x 320) and the organizer's pad (180 x 230).
 */
/** A rectangle in virtual pixels (the same shape as the contract's Rect). */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** A tap sooner than this after the input appears is not a decision. */
export const PRESS_GUARD_MS = 400

export const PHONE_W = 180
export const PHONE_H = 320
export const DESK_AREA: Rect = { x: 0, y: 70, w: 180, h: 104 }
/** The Stop control: the lower part of the screen, for a thumb. */
export const STOP: Rect = { x: 8, y: 194, w: 164, h: 118 }
export const CLOCK_Y = 180

export const PAD_W = 180
export const PAD_H = 230
export const PAD_DESK: Rect = { x: 0, y: 30, w: 180, h: 96 }
export const PAD_STOP: Rect = { x: 8, y: 148, w: 164, h: 78 }
export const PAD_CLOCK_Y = 134

export function inside(b: Rect, vx: number, vy: number): boolean {
  return vx >= b.x && vx < b.x + b.w && vy >= b.y && vy < b.y + b.h
}
