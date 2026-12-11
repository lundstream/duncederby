/**
 * The cast's additions, drawn in code in the style of the hand-drawn 48 px sprites (1 px outline,
 * flat fills, light from the top left, shade on the right):
 *
 * - The dunce cap overlay for 48 px figures. Skin and cap share the `paper` color in Chalkboard, so
 *   the two rows where the cap meets the head are `paper-shade`: the cap's edge never melts into
 *   the forehead. The D is drawn in `outline`, like the landing page's cap.
 * - The plain Chat figure: a generic stand-in for Chat (the Challenger on the host screen), not a
 *   character. Chat's color is `secondary`.
 *
 * Anchors: the cap is placed with its brim center (CAST_CAP_BRIM) on a figure's head anchor
 * (CAP_ANCHORS), both in their own sprite's pixels.
 */
import { gridFromRows } from '../grid.ts'

export const castCap = gridFromRows(
  [
    '........#........',
    '.......#p#.......',
    '.......#p#.......',
    '......#ppP#......',
    '......#ppP#......',
    '......#ppP#......',
    '.....#pppPP#.....',
    '.....#pppPP#.....',
    '.....#pppPP#.....',
    '....#ppppPPP#....',
    '....#ppppPPP#....',
    '....#p##pPPP#....',
    '...#pp#p#PPPP#...',
    '...#pp#p#PPPP#...',
    '...#pp#p#PPPP#...',
    '..#ppp##pPPPPP#..',
    '..#ppppppPPPPP#..',
    '..#ppppppPPPPP#..',
    '.#PPPPPPPPPPPPP#.',
    '.#PPPPPPPPPPPPP#.',
    '..#############..',
  ],
  {},
  'cast-cap',
)

/** Center of the cap's brim (the paper-shade edge), in cast-cap pixels. */
export const CAST_CAP_BRIM = { x: 8, y: 19 } as const

export const castChat = gridFromRows(
  [
    '.......########.......',
    '......#pppppppP#......',
    '.....#ppppppppPP#.....',
    '.....#ppppppppPP#.....',
    '.....#pp##pp##PP#.....',
    '.....#pp##pp##PP#.....',
    '.....#ppppppppPP#.....',
    '.....#ppp####pPP#.....',
    '.....#ppppppppPP#.....',
    '......#ppppppPP#......',
    '.......#ppppPP#.......',
    '........######........',
    '.........#pP#.........',
    '.....############.....',
    '....#bbbbbbbbbbbb#....',
    '...#bbbbbbbbbbbbbb#...',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#bbb#bbbbbbbb#bbb#..',
    '..#pp##bbbbbbbb##pp#..',
    '..#pp#bbbbbbbbbb#pp#..',
    '...##############.....',
    '.....#mmmmmmmmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '.....#mmmm##mmmm#.....',
    '....#mmmm#..#mmmm#....',
    '...#######..#######...',
    '...#######..#######...',
  ],
  {},
  'cast-chat',
)

/** Where the cap's brim center goes on each figure that can wear it, in that figure's pixels. */
export const CAP_ANCHORS = {
  host: { x: 14, y: 3 },
  chat: { x: 11, y: 2 },
} as const
