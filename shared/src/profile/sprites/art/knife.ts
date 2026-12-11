/**
 * The knife that marks the cut. The blade is two pixels wide and its center seam is the boundary
 * between knife columns 2 and 3, so drawing the knife at x = cut - KNIFE_SEAM_X puts the seam
 * exactly on the cut. The knife is drawn outside the cake and never covers a cake pixel.
 */
import { gridFromRows } from '../grid.ts'

export const knife = gridFromRows(
  [
    '.####.',
    '#CCCC#',
    '#cCCC#',
    '#cCCC#',
    '#cCCC#',
    '#cCCC#',
    '#CCCC#',
    '.####.',
    '#mmmm#',
    '.####.',
    '.#ll#.',
    '.#ll#.',
    '.#ll#.',
    '.#ll#.',
    '.#ll#.',
    '.#ll#.',
    '.#ll#.',
    '.#ll#.',
    '..##..',
  ],
  {},
  'knife',
)

export const KNIFE_SEAM_X = 3
/** The tip of the blade, in knife pixels (bottom row). */
export const KNIFE_TIP_Y = 18
