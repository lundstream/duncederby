import { PlayerError } from '@duncederby/shared/game/contract.ts'
import { describe, expect, it } from 'vitest'
import bot, { FAVOURITES } from './bot.ts'
import { facts } from './game.ts'
import { PICTURE_DAYS } from './pictures.ts'
import think, { thinkTask } from './server.ts'
import type { ThinkShow, ThinkTask, VoteView } from './view.ts'

const subs = (o: Record<string, string | null>) => new Map(Object.entries(o).map(([k, v]) => [k, v === null ? null : { picture: v }]))

describe('Think Like Everyone Else', () => {
  it('is a room game for the Points format only, and needs three valid votes', () => {
    expect(facts).toMatchObject({ modes: ['room'], formats: ['points'], minEntries: 3 })
  })

  it('gives the same pictures in the same order for the same seed, one of the three sets', () => {
    const a = thinkTask(42).pictures.map((p) => p.id)
    expect(thinkTask(42).pictures.map((p) => p.id)).toEqual(a)
    expect(a).toHaveLength(9)
    const sets = [1, 2, 3].map((d) => (PICTURE_DAYS[d] ?? []).map((p) => p.id).sort())
    expect(sets).toContainEqual([...a].sort())
    // Another seed of the same set shuffles the order.
    expect(thinkTask(42 + 3).pictures.map((p) => p.id)).not.toEqual(a)
  })

  it('orders players by how many others picked the same picture, ties as they fall', () => {
    const t = thinkTask(1)
    const [p0, p1, p2] = t.pictures.map((p) => p.id) as [string, string, string]
    const s = subs({ a: p0, b: p0, c: p0, d: p1, e: p1, f: p2, g: null })
    const out = think.resolve(t, s)
    const rank = (id: string) => out.get(id)?.rank as number
    expect(rank('a')).toBe(rank('b'))
    expect(rank('a')).toBeLessThan(rank('d'))
    expect(rank('d')).toBe(rank('e'))
    expect(rank('d')).toBeLessThan(rank('f'))
    expect(out.get('g')).toBeNull()
    const v = think.entryView(t, { picture: p0 }, s) as VoteView
    expect(v.same).toBe(2)
    const show = think.show(t, s, out, { marked: new Set(), host: null }) as ThinkShow
    expect(show.pictures.find((p) => p.id === p0)?.votes).toBe(3)
    expect(show.top).toEqual([p0])
  })

  it('refuses a picture that is not in the round', () => {
    expect(() => think.submission(thinkTask(1), { picture: 'not-a-picture' }, null, { solo: false })).toThrowError(PlayerError)
  })

  it('has a bot that votes from the pictures alone, the same way for the same seed', async () => {
    const task = think.publicTask(thinkTask(5)) as ThinkTask
    const round = (seed: number, skill: number) => ({ task, seed, skill, view: () => null, act: async () => null })
    const a = await bot.play(round(9, 1))
    expect(await bot.play(round(9, 1))).toEqual(a)
    expect(FAVOURITES).toContain((a as { picture: string }).picture)
    expect(task.pictures.map((p) => p.id)).toContain(((await bot.play(round(9, 0))) as { picture: string }).picture)
  })
})
