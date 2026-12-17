/**
 * Hold My Chalk on the contract: a complete game, the same desk on the server and in the browser, the
 * same position for the same time on both, the outcome's total order (survivors above every fall, ties,
 * no entry), refused presses, and the words.
 */
import { gameProblems } from '@duncederby/shared/game/contract.ts'
import { describe, expect, it } from 'vitest'
import { generateDesk, MAX_PRESS_MS, positionAt } from './desk.ts'
import { deskOf } from './draw.ts'
import { facts } from './game.ts'
import { chalkAt } from './reveal.ts'
import game, { pressOf, rankOf, SOLO_STEPS } from './server.ts'
import type { ChalkShow, ChalkTask, StopView } from './view.ts'
import { compareStops, soloFeedback, stopLine, stopLines, stopShort, words } from './words.ts'

const ctx = { solo: false }
const press = (seed: number, elapsedMs: number): StopView => game.submission(game.task(seed), { elapsedMs }, null, ctx)

describe('Hold My Chalk', () => {
  it('is a complete game for the foundation, in solo and rooms, in both formats', () => {
    expect(gameProblems(game, 'hold-my-chalk')).toEqual([])
    expect(facts).toMatchObject({ modes: ['solo', 'room'], formats: ['elimination', 'points'], minEntries: 1 })
    expect(facts.instruction).toBe('Stop the chalk as close to the edge as you dare.')
    expect(SOLO_STEPS).toHaveLength(10)
    expect(new Set(SOLO_STEPS.map((s) => s.seed)).size).toBe(10)
  })

  it('gives the browser the seed alone, and the browser makes the same desk from it', () => {
    for (const seed of [1, 2, 3, 77, 123456, 4_000_000_000]) {
      const task = game.task(seed)
      const pub = game.publicTask(task) as ChalkTask
      expect(pub).toEqual({ deskSeed: seed })
      expect(deskOf(pub)).toEqual(task.desk)
      expect(game.task(seed)).toEqual(task)
    }
  })

  it('gives the same position for the same time on the server and in the browser, every millisecond', () => {
    for (const seed of [4, 8, 15, 16, 23, 42]) {
      const desk = deskOf({ deskSeed: seed })
      for (let t = 0; t <= desk.edgeMs + 1500; t++) {
        const s = press(seed, t)
        // The rolling chalk on the phone and the painted reveal draw from the same arithmetic.
        expect(s.positionMm).toBe(positionAt(desk, t))
        if (!s.fell) expect(chalkAt(desk, s, t).mm).toBe(s.positionMm)
      }
    }
  })

  it('takes a time, never a position, and refuses times outside the range', () => {
    const t = game.task(9)
    for (const input of [{ elapsedMs: -1 }, { elapsedMs: 2.5 }, { elapsedMs: MAX_PRESS_MS + 1 }, { elapsedMs: '3000' }, { positionMm: 5 }, null, {}]) {
      expect(() => game.submission(t, input, null, ctx)).toThrow('That is not a press on this desk.')
    }
    // A position sent along is ignored: the server computes its own.
    const s = game.submission(t, { elapsedMs: 3000, positionMm: t.desk.lengthMm, fell: false, distanceMm: 0 }, null, ctx)
    expect(s.positionMm).toBe(positionAt(t.desk, 3000))
    expect(pressOf({ elapsedMs: 0 })).toBe(0)
    expect(pressOf({ elapsedMs: MAX_PRESS_MS })).toBe(MAX_PRESS_MS)
  })

  it('ranks every chalk on the desk above every fall, by distance and by overshoot, and ties equal positions', () => {
    const seed = 31
    const t = game.task(seed)
    const d = t.desk
    const times = [0, 1000, d.booksMs, d.edgeMs - 200, d.edgeMs - 1, d.edgeMs, d.edgeMs + 1, d.edgeMs + 300, 9_999]
    const subs = new Map(times.map((ms, i) => [`p${i}`, press(seed, ms)] as const))
    const out = game.resolve(t, subs)
    const on = [...subs].filter(([, s]) => !s.fell)
    const off = [...subs].filter(([, s]) => s.fell)
    expect(on.length).toBeGreaterThan(2)
    expect(off.length).toBeGreaterThan(2)
    const rank = (id: string): number => out.get(id)?.rank as number
    for (const [a] of on) for (const [b] of off) expect(rank(a)).toBeLessThan(rank(b))
    // On the desk: nearer the edge is better. Over it: a smaller overshoot is better.
    for (const [a, sa] of on) for (const [b, sb] of on) if (sa.distanceMm < sb.distanceMm) expect(rank(a)).toBeLessThan(rank(b))
    for (const [a, sa] of off) for (const [b, sb] of off) if (sa.distanceMm < sb.distanceMm) expect(rank(a)).toBeLessThan(rank(b))
    // The measure orders the same way and compares across desks.
    for (const [id, s] of subs) expect(out.get(id)?.measure).toEqual({ num: rankOf(d, s), den: d.lengthMm })
  })

  it('ties two presses that stop the chalk at the same millimetre, whatever their times or order', () => {
    const seed = 6
    const d = generateDesk(seed)
    // Two different milliseconds at the same whole millimetre, early in the roll where it is slow.
    let t1 = 300
    while (positionAt(d, t1 + 1) !== positionAt(d, t1)) t1++
    const a = press(seed, t1)
    const b = press(seed, t1 + 1)
    expect(a.positionMm).toBe(b.positionMm)
    for (const order of [
      [
        ['a', a],
        ['b', b],
      ],
      [
        ['b', b],
        ['a', a],
      ],
    ] as const) {
      const out = game.resolve(game.task(seed), new Map(order))
      expect(out.get('a')?.rank).toBe(out.get('b')?.rank)
    }
    // Two falls with the same overshoot tie too.
    const x = press(seed, d.edgeMs + 50)
    const out = game.resolve(
      game.task(seed),
      new Map([
        ['x', x],
        ['y', { ...x, elapsedMs: x.elapsedMs }],
      ]),
    )
    expect(out.get('x')?.rank).toBe(out.get('y')?.rank)
  })

  it('gives "No entry" to a missing press', () => {
    const out = game.resolve(
      game.task(3),
      new Map([
        ['a', press(3, 2000)],
        ['b', null],
      ]),
    )
    expect(out.get('b')).toBeNull()
    expect(out.get('a')).not.toBeNull()
  })

  it('shows its owner only that the press is in, and everything at the reveal', () => {
    const t = game.task(12)
    const s = press(12, t.desk.edgeMs - 400)
    expect(game.lockedView(t, s)).toEqual({ stopped: true })
    expect(JSON.stringify(game.lockedView(t, s))).not.toMatch(/position|distance|elapsed|fell/)
    expect(game.entryView(t, s, new Map())).toEqual(s)
    const show = game.show(
      t,
      new Map([
        ['h', press(12, 100)],
        ['a', s],
        ['b', press(12, t.desk.edgeMs + 10)],
        ['c', null],
      ]),
      new Map(),
      {
        marked: new Set(),
        host: 'h',
      },
    ) as ChalkShow
    // The Host is left out of the crowd; the best stop is the desk's.
    expect(show.crowd.fell).toBe(1)
    expect(show.crowd.bins.reduce((n, b) => n + b, 0)).toBe(1)
    expect(show.best).toMatchObject({ elapsedMs: t.desk.edgeMs - 1, fell: false })
    expect(game.logEntry?.(t, s)).toEqual({ elapsedMs: s.elapsedMs, positionMm: s.positionMm, fell: false, distanceMm: s.distanceMm })
  })

  it('words every stop the same way on every screen, without en dashes', () => {
    const on: StopView = { elapsedMs: 5000, positionMm: 988, fell: false, distanceMm: 12 }
    const off: StopView = { elapsedMs: 7000, positionMm: 1030, fell: true, distanceMm: 30 }
    expect(stopLine(on)).toBe('12 mm from the edge')
    expect(stopLine(off)).toBe('Over the edge by 30 mm')
    expect(stopLine(null)).toBe('No stop')
    expect(stopShort(on)).toBe('12 mm')
    expect(stopShort(off)).toBe('Over 30 mm')
    expect(stopLines(on)).toEqual(['12 mm', 'from the edge'])
    expect(stopLines(off)).toEqual(['Over the edge', 'by 30 mm'])
    expect(compareStops(on, off)).toEqual({ a: '12 mm', b: 'Over 30 mm', exact: true })
    const best: StopView = { elapsedMs: 6213, positionMm: 1000, fell: false, distanceMm: 0 }
    expect(soloFeedback(on, { best })).toEqual(['Your stop: 12 mm from the edge at 5.00 s', 'Best possible: 0 mm from the edge at 6.21 s'])
    for (const w of [...Object.values(words), stopLine(on), stopLine(off), ...soloFeedback(off, { best })]) expect(w).not.toContain(String.fromCharCode(0x2013))
  })
})
