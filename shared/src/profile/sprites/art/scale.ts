/**
 * The balance scale for Half Baked: a base, a beam drawn once per tilt step and two pans.
 *
 * The beam is never rotated. Each tilt step is its own sprite, drawn as an integer staircase, so
 * the scale tips in fixed steps exactly like the rest of the art. Step 0 is level; a positive
 * step lowers the right end, a negative step the left end.
 */
import { BASE_LEGEND, blit, colorIndex, emptyGrid, gridFromRows, outlined, type PixelGrid } from '../grid.ts'

/** Largest tilt step either way. Steps run from -MAX_TILT_STEP to MAX_TILT_STEP. */
export const MAX_TILT_STEP = 3
/** How far each step moves a beam end, in virtual pixels. */
export const TILT_DROP_PER_STEP = 4
/** Distance from the pivot to each pan's center. */
export const BEAM_HALF_LENGTH = 56

const CORE_HALF = 60 // beam core runs from pivot - 60 to pivot + 60
const CORE_W = CORE_HALF * 2 + 1
const MAX_DROP = MAX_TILT_STEP * TILT_DROP_PER_STEP
const CORE_H = MAX_DROP * 2 + 2 // two-pixel core plus room for the largest tilt either way

/** Vertical offset of the beam at horizontal distance dx from the pivot, for a tilt step. Symmetric integer math. */
export function beamOffset(dx: number, step: number): number {
  const mag = Math.floor((Math.abs(dx) * Math.abs(step) * TILT_DROP_PER_STEP + CORE_HALF / 2) / CORE_HALF)
  return Math.sign(dx) * Math.sign(step) * mag
}

const HUB = gridFromRows(['.####.', '#mmmm#', '#mllm#', '#mllm#', '#mmmm#', '.####.'], {}, 'scale-hub')

function beam(step: number): PixelGrid {
  const core = emptyGrid(CORE_W, CORE_H)
  const plate = colorIndex('plate')
  for (let x = 0; x < CORE_W; x++) {
    const y = MAX_DROP + beamOffset(x - CORE_HALF, step)
    core.data[y * CORE_W + x] = plate
    core.data[(y + 1) * CORE_W + x] = plate
  }
  const out = outlined(core, 'outline', true)
  // The hub sits on the pivot, the same in every step.
  blit(out, HUB, PIVOT_IN_BEAM.x - 3, PIVOT_IN_BEAM.y - 2)
  return out
}

/** The pivot inside every beam sprite (the top-left pixel of the two-pixel core at the center). */
export const PIVOT_IN_BEAM = { x: CORE_HALF + 1, y: MAX_DROP + 1 } as const

/** Beam sprites by step, index 0 is step -MAX_TILT_STEP. */
export const SCALE_BEAMS: readonly PixelGrid[] = Array.from({ length: MAX_TILT_STEP * 2 + 1 }, (_, i) => beam(i - MAX_TILT_STEP))

export function beamSpriteId(step: number): string {
  if (step === 0) return 'scale-beam-0'
  return `scale-beam-${step < 0 ? 'l' : 'r'}${Math.abs(step)}`
}

/** A pan: a flat dish on a short stem. Its anchor is the bottom of the stem. */
const PAN_ROWS = [
  '..##################################################..',
  '.#llllllllllllllllllllllllllllllllllllllllllllllllll#.',
  '#llllllllllllllllllllllllllllllllllllllllllllllllllll#',
  '#mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm#',
  '.#mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm#.',
  '..##################################################..',
  '.........................#ll#.........................',
  '.........................#lm#.........................',
  '.........................#lm#.........................',
  '........................######........................',
]
export const scalePan = gridFromRows(PAN_ROWS, BASE_LEGEND, 'scale-pan')
/** Where a pan meets the beam (bottom center of the stem), in scale-pan pixels. */
export const PAN_ANCHOR = { x: 27, y: 9 } as const
/** The top surface of the dish, where cake pieces rest (row above the rim), in scale-pan pixels. */
export const PAN_SURFACE_Y = 0

/** The base: a post from the pivot down to a foot. Its anchor is the top center of the post. */
const BASE_ROWS: string[] = []
for (let y = 0; y < 22; y++) BASE_ROWS.push(`${'.'.repeat(17)}#llm#${'.'.repeat(17)}`)
BASE_ROWS.push(`${'.'.repeat(13)}#############${'.'.repeat(13)}`)
BASE_ROWS.push(`${'.'.repeat(12)}#lllllllllllll#${'.'.repeat(12)}`)
BASE_ROWS.push(`${'.'.repeat(10)}##lllllllllllllll##${'.'.repeat(10)}`)
BASE_ROWS.push(`${'.'.repeat(6)}####lllllllllllllllllll####${'.'.repeat(6)}`)
BASE_ROWS.push(`${'.'.repeat(3)}###lllllllllllllllllllllllllll###${'.'.repeat(3)}`)
BASE_ROWS.push(`.##${'l'.repeat(33)}##.`)
BASE_ROWS.push(`#${'m'.repeat(37)}#`)
BASE_ROWS.push(`.${'#'.repeat(37)}.`)
export const scaleBase = gridFromRows(BASE_ROWS, BASE_LEGEND, 'scale-base')
/** Top center of the post, in scale-base pixels. Put it on the pivot. */
export const BASE_ANCHOR = { x: 19, y: 0 } as const
