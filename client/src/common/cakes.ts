/**
 * Cakes by seed, generated once and prepared for a stage layout. Every client generates the same
 * cake from the round's seed that the server scores against.
 */
import { generateCake } from '@duncederby/shared/half-baked/cake.ts'
import { type PreparedCake, type StageLayout, prepareCake } from '../half-baked/scene.ts'

const cache = new Map<string, PreparedCake>()

export function preparedCake(seed: number, layout: StageLayout): PreparedCake {
  const key = `${seed}|${layout.width}x${layout.height}|${layout.cakeCenter.x},${layout.cakeCenter.y}`
  let p = cache.get(key)
  if (!p) {
    if (cache.size > 24) cache.clear()
    p = prepareCake(generateCake(seed), layout)
    cache.set(key, p)
  }
  return p
}

/** The column boundary nearest to a virtual x position, clamped to the cake. */
export function boundaryAt(p: PreparedCake, virtualX: number): number {
  return Math.max(0, Math.min(p.cake.width, Math.round(virtualX - p.origin.x)))
}
