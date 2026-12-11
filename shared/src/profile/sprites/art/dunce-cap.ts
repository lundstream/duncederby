/** The dunce cap: logo, loser icon and the thing that lands on the host. */
import { gridFromRows } from '../grid.ts'

export const dunceCap16 = gridFromRows(
  [
    '.........##.....',
    '........#p#.....',
    '.......#pP#.....',
    '......#pP#......',
    '......#pP#......',
    '......#pP#......',
    '.....#pppP#.....',
    '.....#pppP#.....',
    '.....#pppP#.....',
    '....#ppppPP#....',
    '....#ppppPP#....',
    '....#ppppPP#....',
    '...#rrrrrrrr#...',
    '...#rrrrrrrr#...',
    '...##########...',
    '................',
  ],
  {},
  'dunce-cap-16',
)

export const dunceCap32 = gridFromRows(
  [
    '................................',
    '...................#............',
    '..................#p#...........',
    '.................#pP#...........',
    '................#pP#............',
    '...............#pP#.............',
    '..............#pP#..............',
    '..............#pP#..............',
    '..............#pP#..............',
    '.............#pppP#.............',
    '.............#pppP#.............',
    '.............#pppP#.............',
    '............#ppppPP#............',
    '............#ppppPP#............',
    '............#ppppPP#............',
    '...........#ppppppPP#...........',
    '...........#ppppppPP#...........',
    '...........#p####ppP#...........',
    '..........#pp#####pPP#..........',
    '..........#pp##p###PP#..........',
    '..........#pp##pp##PP#..........',
    '.........#ppp##pp##PPP#.........',
    '.........#ppp##p###PPP#.........',
    '.........#ppp#####pPPP#.........',
    '........#pppp####ppPPPP#........',
    '........#ppppppppppPPPP#........',
    '........#ppppppppppPPPP#........',
    '.......#rrrrrrrrrrrrrrrr#.......',
    '.......#rrrrrrrrrrrrrrrr#.......',
    '.......#rrrrrrrrrrrrrrrr#.......',
    '........################........',
    '................................',
  ],
  {},
  'dunce-cap-32',
)

/**
 * Where the cap sits on a head, in dunce-cap-32 pixels. Place the cap at
 * (headAnchor.x - CAP32_BRIM.x, headAnchor.y - CAP32_BRIM.y). y is three rows above the cap's
 * bottom edge (row 30), so the band sinks over the top of the head and overlaps the hair line by
 * about 2 px instead of balancing on the crown.
 */
export const CAP32_BRIM = { x: 16, y: 27 } as const
