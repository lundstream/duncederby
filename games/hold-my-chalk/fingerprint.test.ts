/**
 * The rules, the ranking and the generator stay as they are: one fingerprint over 1,000 seeds of every desk,
 * the position at a spread of milliseconds and the ranks of eight presses per desk. The expected value was
 * taken from the code as it was deployed (c966d4e) before the polish of the presentation; it must never move.
 */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { hashSeed } from '@duncederby/shared/profile/rng.ts'
import { generateDesk, positionAt } from './desk.ts'
import game from './server.ts'
import type { StopView } from './view.ts'

/** The fingerprint of 1,000 seeds: tasks, positions and ranks, as canonical JSON, hashed with SHA-256. */
function fingerprint(): string {
  const h = createHash('sha256')
  for (let i = 1; i <= 1000; i++) {
    const seed = hashSeed(`fingerprint|${i}`)
    const task = game.task(seed)
    const desk = generateDesk(seed)
    const positions: number[] = []
    for (let t = 0; t <= desk.edgeMs + 3000; t += 97) positions.push(positionAt(desk, t))
    positions.push(positionAt(desk, desk.edgeMs - 1), positionAt(desk, desk.edgeMs), positionAt(desk, 60_000))
    const presses = Array.from({ length: 8 }, (_, k) => hashSeed(`press|${i}|${k}`) % (desk.edgeMs + 1500))
    const subs = new Map<string, StopView | null>(presses.map((ms, k) => [`p${k}`, game.submission(task, { elapsedMs: ms }, null, { solo: false })]))
    subs.set('none', null)
    const outcomes = [...game.resolve(task, subs)].map(([id, o]) => [id, o])
    h.update(JSON.stringify({ seed, task: { seed: task.seed, desk: task.desk }, pub: game.publicTask(task), positions, subs: [...subs], outcomes }))
    h.update('\n')
  }
  return h.digest('hex')
}

describe('Hold My Chalk keeps its rules', () => {
  it('gives byte-identical tasks, positions and ranks for 1,000 seeds', () => {
    expect(fingerprint()).toBe('897d0f12d308d47f3bc0844fcdbef362b97b7327694fde4b988802c4ca3a9e67')
  })
})
