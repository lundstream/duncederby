/**
 * The 27 pictures: nine plain everyday things per test day, original pixel art, 24 x 24 in palette
 * roles, each with a one-word label. Day 1: things on a desk. Day 2: things in a kitchen.
 * Day 3: animals. Within a day no picture is meant to stand out alone; a few are plausible
 * favourites.
 */
import type { PixelGrid } from '@duncederby/shared/profile/sprites/grid.ts'
import { draw, type Pen } from './pen.ts'

export interface Picture {
  id: string
  label: string
  grid: PixelGrid
}

const pic = (id: string, label: string, paint: (p: Pen) => void): Picture => ({ id, label, grid: draw(paint) })

/* ---------------- Day 1: things on a desk ---------------- */

const pencil = pic('pencil', 'Pencil', (p) => {
  p.each((x, y) => {
    const d = x + y - 21
    const t = x - y
    if (t < -19 || t > 18) return undefined
    if (t <= -13) {
      const half = Math.floor((t + 19) / 3)
      if (Math.abs(d) > half) return undefined
      return t <= -17 ? 'outline' : 'paper'
    }
    if (Math.abs(d) > 2) return undefined
    if (t <= 9) return d === -2 ? 'paper' : d === 2 ? 'cake' : 'primary'
    if (t <= 12) return t === 11 ? 'muted' : 'plate'
    return 'frosting'
  })
})

const mug = pic('mug', 'Mug', (p) => {
  p.rect(15, 9, 5, 8, 'secondary')
  p.rect(15, 11, 3, 4, null)
  p.rect(2, 6, 14, 15, 'secondary')
  p.rect(3, 7, 12, 2, 'cake-shade')
  p.rect(3, 10, 2, 9, 'ink')
  p.rect(13, 10, 2, 10, 'accent')
  for (const [x, y] of [
    [6, 1],
    [7, 2],
    [6, 3],
    [7, 4],
    [10, 0],
    [11, 1],
    [10, 2],
    [11, 3],
  ] as const)
    p.over(x + 1, y + 1, 'plate')
})

const lamp = pic('lamp', 'Lamp', (p) => {
  p.rect(4, 18, 14, 3, 'cake-shade')
  p.rect(5, 18, 11, 1, 'cake')
  p.rect(10, 11, 2, 7, 'cake-shade')
  p.poly(
    [
      [6, 1],
      [16, 1],
      [20, 11],
      [2, 11],
    ],
    'paper',
  )
  p.poly(
    [
      [13, 1],
      [16, 1],
      [20, 11],
      [16, 11],
    ],
    'paper-shade',
  )
  p.rect(2, 10, 18, 1, 'primary')
})

const calculator = pic('calculator', 'Calculator', (p) => {
  p.rect(3, 0, 16, 22, 'muted')
  p.rect(3, 0, 1, 1, null)
  p.rect(18, 0, 1, 1, null)
  p.rect(3, 21, 1, 1, null)
  p.rect(18, 21, 1, 1, null)
  p.rect(5, 2, 12, 5, 'success')
  for (const x of [8, 11, 14]) p.rect(x, 3, 2, 3, 'surface')
  for (const y of [9, 12, 15, 18]) for (const x of [5, 9, 13]) p.rect(x, y, 3, 2, y === 18 && x === 13 ? 'primary' : 'paper')
  p.rect(18, 1, 1, 20, 'paper-shade')
})

const scissors = pic('scissors', 'Scissors', (p) => {
  p.line(17, 0, 6, 13, 'plate', 2)
  p.line(4, 0, 15, 13, 'plate', 2)
  p.ring(5, 17, 4.5, 4.5, 2, 'accent')
  p.ring(17, 17, 4.5, 4.5, 2, 'accent')
  p.rect(10, 7, 2, 2, 'outline')
})

const clock = pic('clock', 'Clock', (p) => {
  p.ellipse(11, 11, 11, 11, 'plate')
  p.ellipse(11, 11, 8.6, 8.6, 'paper')
  for (const [x, y] of [
    [10, 3],
    [10, 17],
    [3, 10],
    [17, 10],
  ] as const)
    p.rect(x, y, 2, 2, 'outline')
  p.rect(10, 6, 2, 6, 'outline')
  p.rect(10, 10, 6, 2, 'outline')
  p.rect(10, 10, 2, 2, 'danger')
  p.ellipse(7, 6, 1.5, 1.5, 'ink')
})

const plant = pic('plant', 'Plant', (p) => {
  p.tilted(6, 8, 2.8, 6, -35, 'success')
  p.tilted(16, 8, 2.8, 6, 35, 'success')
  p.ellipse(11, 6, 3, 6.5, 'success')
  p.line(11, 2, 11, 12, 'surface')
  p.line(8, 5, 6, 11, 'surface')
  p.line(14, 5, 16, 11, 'surface')
  p.poly(
    [
      [5, 14],
      [17, 14],
      [15, 22],
      [7, 22],
    ],
    'cake',
  )
  p.poly(
    [
      [13, 14],
      [17, 14],
      [15, 22],
      [13, 22],
    ],
    'cake-shade',
  )
  p.rect(4, 12, 14, 3, 'cake')
  p.rect(14, 12, 4, 3, 'cake-shade')
})

const book = pic('book', 'Book', (p) => {
  p.rect(5, 2, 15, 18, 'paper')
  p.rect(6, 19, 14, 2, 'paper-shade')
  p.rect(3, 1, 15, 19, 'danger')
  p.rect(3, 1, 2, 19, 'cake-shade')
  p.rect(7, 5, 8, 4, 'paper')
  p.rect(8, 6, 6, 1, 'cake-shade')
  p.rect(8, 7, 4, 1, 'cake-shade')
  p.rect(12, 19, 2, 3, 'primary')
})

const glasses = pic('glasses', 'Glasses', (p) => {
  p.ellipse(5.5, 12, 5.5, 4.6, 'cake-shade')
  p.ellipse(16.5, 12, 5.5, 4.6, 'cake-shade')
  p.ellipse(5.5, 12, 3.6, 2.8, 'plate')
  p.ellipse(16.5, 12, 3.6, 2.8, 'plate')
  p.rect(4, 10, 2, 1, 'ink')
  p.rect(15, 10, 2, 1, 'ink')
  p.rect(10, 10, 2, 2, 'cake-shade')
  p.rect(0, 9, 1, 2, 'cake-shade')
  p.rect(21, 9, 1, 2, 'cake-shade')
})

/* ---------------- Day 2: things in a kitchen ---------------- */

const kettle = pic('kettle', 'Kettle', (p) => {
  p.ring(12, 9, 7, 6, 2, 'outline', (_x, y) => y <= 8)
  p.poly(
    [
      [5, 13],
      [0, 7],
      [2, 6],
      [7, 11],
    ],
    'danger',
  )
  p.ellipse(12, 15, 9, 7.5, 'danger', (_x, y) => y <= 20)
  p.rect(5, 20, 14, 2, 'plate')
  p.ellipse(12, 8.5, 5, 1.6, 'plate')
  p.rect(11, 6, 2, 2, 'plate')
  p.ellipse(8, 13, 1.4, 2.4, 'ink')
  p.rect(17, 12, 2, 6, 'cake-shade')
})

const pan = pic('pan', 'Pan', (p) => {
  p.rect(15, 10, 7, 3, 'cake-shade')
  p.rect(16, 10, 5, 1, 'cake')
  p.ellipse(8.5, 11.5, 8.5, 8.5, 'plate')
  p.ellipse(8.5, 11.5, 6.6, 6.6, 'muted')
  p.ellipse(8, 11, 4, 3.4, 'ink')
  p.ellipse(8, 11, 1.8, 1.8, 'primary')
})

const spoon = pic('spoon', 'Spoon', (p) => {
  p.line(12, 10, 2, 20, 'cake', 3)
  p.tilted(15.5, 6, 4.2, 5.8, 45, 'cake')
  p.tilted(16.3, 6.6, 2.2, 3.6, 45, 'cake-shade')
  p.line(5, 18, 13, 10, 'cake-shade', 1)
})

const fork = pic('fork', 'Fork', (p) => {
  for (const x of [7, 9, 11, 13]) p.rect(x, 0, 1, 8, 'plate')
  p.rect(7, 7, 7, 3, 'plate')
  p.rect(9, 10, 3, 2, 'plate')
  p.rect(9, 12, 3, 10, 'plate')
  p.rect(11, 12, 1, 10, 'muted')
})

const bowl = pic('bowl', 'Bowl', (p) => {
  p.rect(7, 18, 8, 3, 'secondary')
  p.ellipse(11, 7, 11, 12, 'secondary', (_x, y) => y >= 7)
  p.ellipse(11, 7, 11, 4, 'plate')
  p.ellipse(11, 7.5, 9, 2.8, 'outline')
  p.ellipse(11, 8.5, 7, 1.6, 'surface')
  p.rect(3, 13, 16, 1, 'ink')
  p.rect(16, 10, 2, 7, 'accent')
})

const toaster = pic('toaster', 'Toaster', (p) => {
  p.rect(4, 2, 6, 8, 'cake')
  p.rect(12, 2, 6, 8, 'cake')
  p.rect(4, 2, 6, 1, 'cake-shade')
  p.rect(12, 2, 6, 1, 'cake-shade')
  p.rect(1, 8, 20, 13, 'plate')
  p.rect(1, 8, 1, 1, null)
  p.rect(20, 8, 1, 1, null)
  p.rect(4, 8, 6, 1, 'outline')
  p.rect(12, 8, 6, 1, 'outline')
  p.rect(17, 10, 3, 10, 'muted')
  p.rect(21, 11, 1, 3, 'outline')
  p.rect(3, 11, 10, 1, 'ink')
  p.rect(6, 15, 3, 3, 'danger')
})

const whisk = pic('whisk', 'Whisk', (p) => {
  p.ring(11, 7.5, 6, 7.5, 1, 'plate')
  p.ring(11, 7.5, 3.2, 7.5, 1, 'plate')
  p.rect(10, 1, 2, 13, 'plate')
  p.rect(9, 13, 4, 9, 'accent')
  p.rect(9, 13, 4, 1, 'plate')
  p.rect(12, 14, 1, 8, 'frosting')
})

const jar = pic('jar', 'Jar', (p) => {
  p.rect(5, 1, 12, 3, 'primary')
  p.rect(5, 3, 12, 1, 'cake')
  p.rect(6, 4, 10, 2, 'plate')
  p.rect(4, 6, 14, 15, 'plate')
  p.rect(4, 20, 1, 1, null)
  p.rect(17, 20, 1, 1, null)
  p.rect(5, 9, 12, 11, 'danger')
  p.rect(6, 12, 10, 5, 'paper')
  p.rect(8, 14, 6, 1, 'cake-shade')
  p.rect(5, 7, 1, 12, 'ink')
})

const mitt = pic('mitt', 'Mitt', (p) => {
  p.tilted(5, 11, 2.6, 5, -35, 'frosting')
  p.ellipse(13, 9, 6.5, 9, 'frosting')
  p.line(8, 8, 8, 14, 'outline')
  p.rect(7, 16, 13, 6, 'paper')
  p.rect(7, 16, 13, 1, 'paper-shade')
  p.rect(17, 3, 2, 11, 'accent')
  p.rect(10, 4, 2, 2, 'ink')
})

/* ---------------- Day 3: animals ---------------- */

const cat = pic('cat', 'Cat', (p) => {
  p.line(18, 21, 21, 14, 'cake', 2)
  p.ellipse(11.5, 16, 7, 6.5, 'cake', (_x, y) => y <= 21)
  p.poly(
    [
      [5, 6],
      [6, 0],
      [10, 3],
    ],
    'cake',
  )
  p.poly(
    [
      [13, 3],
      [17, 0],
      [18, 6],
    ],
    'cake',
  )
  p.ellipse(11.5, 7, 6.5, 5, 'cake')
  p.rect(6, 2, 1, 2, 'frosting')
  p.rect(16, 2, 1, 2, 'frosting')
  p.rect(8, 6, 2, 2, 'outline')
  p.rect(14, 6, 2, 2, 'outline')
  p.rect(11, 9, 2, 1, 'frosting')
  p.rect(11, 3, 2, 1, 'cake-shade')
  p.rect(10, 4, 1, 1, 'cake-shade')
  p.rect(13, 4, 1, 1, 'cake-shade')
  p.ellipse(11.5, 16, 2.8, 4, 'paper')
  p.rect(7, 20, 3, 2, 'paper')
  p.rect(14, 20, 3, 2, 'paper')
})

const dog = pic('dog', 'Dog', (p) => {
  p.line(18, 10, 21, 5, 'paper-shade', 2)
  p.rect(7, 10, 12, 7, 'paper-shade')
  for (const x of [7, 10, 15, 18]) p.rect(x, 16, 2, 6, 'paper-shade')
  p.rect(1, 4, 8, 7, 'paper-shade')
  p.rect(0, 7, 3, 4, 'paper-shade')
  p.rect(6, 4, 3, 8, 'cake-shade')
  p.rect(3, 6, 1, 2, 'outline')
  p.rect(0, 7, 1, 2, 'outline')
  p.rect(0, 10, 3, 1, 'cake-shade')
  p.rect(9, 9, 2, 4, 'danger')
  p.rect(12, 10, 6, 1, 'cake')
})

const fish = pic('fish', 'Fish', (p) => {
  p.poly(
    [
      [15, 11],
      [22, 4],
      [22, 18],
    ],
    'secondary',
  )
  p.poly(
    [
      [7, 6],
      [13, 1],
      [14, 6],
    ],
    'accent',
  )
  p.ellipse(9, 11, 9, 6.2, 'secondary')
  p.ellipse(8, 13.5, 6, 2.4, 'ink')
  p.rect(4, 8, 2, 2, 'outline')
  p.rect(0, 12, 2, 1, 'outline')
  p.rect(10, 8, 1, 6, 'accent')
  p.rect(13, 9, 1, 4, 'accent')
})

const bird = pic('bird', 'Bird', (p) => {
  p.poly(
    [
      [15, 12],
      [22, 8],
      [22, 12],
      [17, 16],
    ],
    'cake-shade',
  )
  p.ellipse(11, 12.5, 7.5, 6.2, 'cake-shade')
  p.ellipse(6, 7, 4.2, 4.2, 'cake-shade')
  p.ellipse(7.5, 13, 4.2, 4.8, 'danger')
  p.tilted(13, 11, 4.5, 2.6, 15, 'paper-shade')
  p.poly(
    [
      [0, 7],
      [3, 5.5],
      [3, 8.5],
    ],
    'primary',
  )
  p.rect(4, 5, 2, 2, 'outline')
  p.rect(9, 18, 1, 4, 'outline')
  p.rect(12, 18, 1, 4, 'outline')
})

const mouse = pic('mouse', 'Mouse', (p) => {
  p.line(18, 19, 21, 16, 'frosting')
  p.line(21, 16, 21, 11, 'frosting')
  p.ellipse(12.5, 14.5, 8, 5.8, 'plate')
  p.poly(
    [
      [0, 15],
      [6, 9],
      [9, 12],
      [8, 18],
    ],
    'plate',
  )
  p.ellipse(8, 7, 3.5, 3.5, 'plate')
  p.ellipse(8, 7, 2, 2, 'frosting')
  p.rect(4, 12, 2, 2, 'outline')
  p.rect(0, 14, 2, 2, 'frosting')
  p.rect(6, 20, 3, 1, 'frosting')
  p.rect(14, 20, 3, 1, 'frosting')
  p.rect(16, 11, 3, 6, 'muted')
})

const turtle = pic('turtle', 'Turtle', (p) => {
  p.rect(4, 16, 4, 4, 'muted')
  p.rect(15, 16, 4, 4, 'muted')
  p.rect(20, 14, 2, 2, 'muted')
  p.ellipse(3, 12, 3, 3, 'muted')
  p.rect(1, 11, 1, 2, 'outline')
  p.ellipse(12, 15, 9, 10, 'success', (_x, y) => y <= 15)
  p.rect(4, 15, 17, 2, 'paper-shade')
  p.line(9, 6, 7, 14, 'surface')
  p.line(15, 6, 17, 14, 'surface')
  p.rect(8, 10, 9, 1, 'surface')
})

const snail = pic('snail', 'Snail', (p) => {
  p.line(2, 13, 0, 6, 'paper-shade')
  p.line(5, 13, 6, 6, 'paper-shade')
  p.rect(0, 5, 2, 2, 'outline')
  p.rect(6, 5, 2, 2, 'outline')
  p.rect(1, 13, 6, 6, 'paper-shade')
  p.rect(1, 17, 21, 4, 'paper-shade')
  p.ellipse(13.5, 10.5, 8, 8, 'cake')
  const spiral: Array<[number, number]> = []
  for (let a = 0; a < Math.PI * 4.2; a += 0.15) {
    const r = 0.9 + a * 0.47
    spiral.push([Math.round(13.5 + r * Math.cos(a) - 0.5), Math.round(10.5 + r * Math.sin(a) - 0.5)])
  }
  for (const [x, y] of spiral) p.set(x, y, 'cake-shade')
  p.rect(3, 14, 1, 2, 'outline')
})

const rabbit = pic('rabbit', 'Rabbit', (p) => {
  p.ellipse(20, 15, 2, 2, 'ink')
  p.ellipse(12.5, 15, 7.5, 6.5, 'ink', (_x, y) => y <= 21)
  p.tilted(7, 4.5, 1.8, 5.2, -12, 'ink')
  p.tilted(10.5, 4.5, 1.8, 5.2, 12, 'ink')
  p.rect(7, 2, 1, 5, 'frosting')
  p.rect(10, 2, 1, 5, 'frosting')
  p.ellipse(6, 11, 4.5, 3.8, 'ink')
  p.rect(4, 10, 2, 2, 'outline')
  p.rect(1, 12, 2, 1, 'frosting')
  p.rect(3, 20, 5, 2, 'ink')
  p.rect(15, 12, 4, 6, 'plate')
})

const owl = pic('owl', 'Owl', (p) => {
  p.poly(
    [
      [3, 0],
      [8, 4],
      [4, 6],
    ],
    'cake-shade',
  )
  p.poly(
    [
      [19, 0],
      [14, 4],
      [18, 6],
    ],
    'cake-shade',
  )
  p.ellipse(11, 12, 8.5, 10, 'cake-shade')
  p.ellipse(11, 15.5, 5.5, 5.5, 'paper-shade')
  for (const [x, y] of [
    [9, 13],
    [12, 13],
    [7, 16],
    [10, 16],
    [13, 16],
    [9, 19],
    [12, 19],
  ] as const)
    p.rect(x, y, 1, 1, 'cake-shade')
  p.ellipse(7.5, 8, 3.6, 3.6, 'paper')
  p.ellipse(14.5, 8, 3.6, 3.6, 'paper')
  p.rect(7, 7, 2, 2, 'outline')
  p.rect(14, 7, 2, 2, 'outline')
  p.rect(10, 10, 2, 3, 'primary')
  p.rect(7, 21, 3, 1, 'primary')
  p.rect(12, 21, 3, 1, 'primary')
})

/** The three sets of nine pictures (the lab's three days), in grid order. */
export const PICTURE_DAYS: Readonly<Record<number, readonly Picture[]>> = {
  1: [pencil, mug, lamp, calculator, scissors, clock, plant, book, glasses],
  2: [kettle, pan, spoon, fork, bowl, toaster, whisk, jar, mitt],
  3: [cat, dog, fish, bird, mouse, turtle, snail, rabbit, owl],
}

const BY_ID = new Map(Object.values(PICTURE_DAYS).flatMap((list) => list.map((p) => [p.id, p] as const)))

export function pictureById(id: string): Picture | undefined {
  return BY_ID.get(id)
}
