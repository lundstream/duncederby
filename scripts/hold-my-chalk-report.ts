/**
 * Hold My Chalk over 1,000 desks: how long the roll is, how much of the way the books hide, and how a set of
 * simple strategies would do, so that one can see whether the task is trivial or a lottery.
 *
 *   npm run report:hold-my-chalk            (1,000 seeds)
 *   node --experimental-strip-types --no-warnings scripts/hold-my-chalk-report.ts seeds=5000
 *
 * A strategy turns a desk into a press time, the way a player could: from what is seen before the books
 * (the chalk's speed as it disappears), from knowing the motion exactly, or not at all. "Human timing" adds a
 * seeded error of the given spread to the press. Each strategy is scored with the game's own outcome: kept on
 * the desk and how far from the edge, or over it and by how much. Head to head, two strategies meet on the
 * same desk; the better rank wins, equal ranks tie. Prints a plain report; writes nothing.
 */
import { createRng } from '../shared/src/profile/rng.ts'
import { botPress } from '../games/hold-my-chalk/aim.ts'
import { type Desk, firstMsAt, generateDesk, positionAt, stopAt } from '../games/hold-my-chalk/desk.ts'
import { facts } from '../games/hold-my-chalk/game.ts'
import { rankOf } from '../games/hold-my-chalk/server.ts'

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=') as [string, string]))
const SEEDS = Number(args.seeds ?? 1000)
const desks: Desk[] = Array.from({ length: SEEDS }, (_, i) => generateDesk(i + 1))

const q = (xs: readonly number[], p: number): number => {
  if (!xs.length) return Number.NaN
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))] as number
}
const pct = (n: number, of: number): string => `${((100 * n) / Math.max(1, of)).toFixed(0)}%`
const pad = (s: string | number, n: number): string => String(s).padStart(n)

/** About normally distributed noise from the seeded generator (the bot's own kind). */
function noise(seed: number): number {
  const r = createRng(seed >>> 0)
  return (r.next() + r.next() + r.next() + r.next() - 2) * 1.7320508
}

/** The speed the chalk is seen to have as it reaches the books (mm/s), from the last 200 ms on view. */
const seenSpeed = (d: Desk): number => ((positionAt(d, d.booksMs) - positionAt(d, Math.max(0, d.booksMs - 200))) * 1000) / 200

interface Strategy {
  name: string
  press(d: Desk, i: number): number
}

const human = (base: (d: Desk) => number, spreadMs: number, salt: string) => (d: Desk, i: number) =>
  Math.max(0, Math.round(base(d) + noise(i * 7919 + salt.length * 104729) * spreadMs))
const edgeAt = (d: Desk): number => d.edgeMs - 1
const shortOf =
  (mm: number) =>
  (d: Desk): number =>
    firstMsAt(d, d.lengthMm - mm) ?? edgeAt(d)

const STRATEGIES: Strategy[] = [
  { name: 'Press as it disappears', press: (d) => d.booksMs },
  {
    name: 'Constant speed from the last look',
    press: (d) => Math.round(d.booksMs + ((d.lengthMm - d.booksMm) * 1000) / Math.max(1, seenSpeed(d))),
  },
  {
    name: 'Half of that wait',
    press: (d) => Math.round(d.booksMs + ((d.lengthMm - d.booksMm) * 500) / Math.max(1, seenSpeed(d))),
  },
  { name: 'Press at random', press: (_d, i) => createRng(i * 31337).int(0, facts.roundMs) },
  { name: 'Knows the motion, aims at the edge, 60 ms timing', press: human(edgeAt, 60, 'a') },
  { name: 'Knows the motion, aims at the edge, 120 ms timing', press: human(edgeAt, 120, 'bb') },
  { name: 'Knows the motion, aims 40 mm short, 60 ms timing', press: human(shortOf(40), 60, 'ccc') },
  { name: 'Knows the motion, aims 40 mm short, 120 ms timing', press: human(shortOf(40), 120, 'dddd') },
  { name: 'Knows the motion, aims 100 mm short, 120 ms timing', press: human(shortOf(100), 120, 'eeeee') },
  { name: 'Bot, skill 1', press: (d, i) => botPress(d.seed, i * 13 + 1, 1) },
  { name: 'Bot, skill 0.5', press: (d, i) => botPress(d.seed, i * 13 + 2, 0.5) },
  { name: 'Bot, skill 0', press: (d, i) => botPress(d.seed, i * 13 + 3, 0) },
]

/* ---------- The desks ---------- */

const rolls = desks.map((d) => d.edgeMs)
const hiddenShare = desks.map((d) => (d.lengthMm - d.booksMm) / d.lengthMm)
const hiddenMs = desks.map((d) => d.edgeMs - d.booksMs)
const endSpeed = desks.map((d) => (positionAt(d, d.edgeMs) - positionAt(d, d.edgeMs - 100)) * 10)
const changes = desks.filter((d) => d.change).length
console.log(`Hold My Chalk over ${SEEDS} desks\n`)
console.log('The desks                                   min   median    max')
console.log(
  `  roll from the start to the edge (s)    ${pad((q(rolls, 0) / 1000).toFixed(2), 6)} ${pad((q(rolls, 0.5) / 1000).toFixed(2), 8)} ${pad((q(rolls, 1) / 1000).toFixed(2), 6)}`,
)
console.log(
  `  share of the way behind the books      ${pad(q(hiddenShare, 0).toFixed(3), 6)} ${pad(q(hiddenShare, 0.5).toFixed(3), 8)} ${pad(q(hiddenShare, 1).toFixed(3), 6)}`,
)
console.log(
  `  time behind the books (s)              ${pad((q(hiddenMs, 0) / 1000).toFixed(2), 6)} ${pad((q(hiddenMs, 0.5) / 1000).toFixed(2), 8)} ${pad((q(hiddenMs, 1) / 1000).toFixed(2), 6)}`,
)
console.log(`  speed at the edge (mm/s)               ${pad(q(endSpeed, 0), 6)} ${pad(q(endSpeed, 0.5), 8)} ${pad(q(endSpeed, 1), 6)}`)
console.log(
  `  desk length (mm)                       ${pad(
    q(
      desks.map((d) => d.lengthMm),
      0,
    ),
    6,
  )} ${pad(
    q(
      desks.map((d) => d.lengthMm),
      0.5,
    ),
    8,
  )} ${pad(
    q(
      desks.map((d) => d.lengthMm),
      1,
    ),
    6,
  )}`,
)
console.log(`  desks with a change of pace            ${changes} of ${SEEDS} (${pct(changes, SEEDS)})`)

/* ---------- The strategies ---------- */

const outcomes = STRATEGIES.map((s) => desks.map((d, i) => ({ ...stopAt(d, s.press(d, i)), rank: rankOf(d, stopAt(d, s.press(d, i))) })))
console.log('\nStrategies                                           on the desk   median mm from the edge   falls: median mm over')
STRATEGIES.forEach((s, k) => {
  const all = outcomes[k] as Array<ReturnType<typeof stopAt> & { rank: number }>
  const on = all.filter((o) => !o.fell).map((o) => o.distanceMm)
  const off = all.filter((o) => o.fell).map((o) => o.distanceMm)
  console.log(
    `  ${s.name.padEnd(52)}${pad(pct(on.length, all.length), 6)}   ${pad(on.length ? q(on, 0.5) : '-', 10)} (p90 ${pad(on.length ? q(on, 0.9) : '-', 4)})   ${pad(off.length ? q(off, 0.5) : '-', 8)}`,
  )
})

/* ---------- Head to head ---------- */

const H2H: Array<[number, number]> = [
  [9, 11],
  [9, 10],
  [10, 11],
  [4, 5],
  [6, 4],
  [7, 5],
  [1, 0],
  [9, 3],
]
console.log('\nHead to head on the same desk                                              wins   ties  losses')
for (const [a, b] of H2H) {
  let win = 0
  let tie = 0
  for (let i = 0; i < SEEDS; i++) {
    const x = (outcomes[a] as Array<{ rank: number }>)[i]?.rank as number
    const y = (outcomes[b] as Array<{ rank: number }>)[i]?.rank as number
    if (x < y) win++
    else if (x === y) tie++
  }
  const name = `${STRATEGIES[a]?.name} vs ${STRATEGIES[b]?.name}`
  console.log(`  ${name.padEnd(72)} ${pad(pct(win, SEEDS), 5)} ${pad(pct(tie, SEEDS), 6)} ${pad(pct(SEEDS - win - tie, SEEDS), 7)}`)
}
console.log('\nRead: a strategy that keeps the chalk on the desk and close is skill; a lottery would let random presses or')
console.log('the naive guesses win often against the careful ones, and a trivial task would let a known rule land on the edge.')
