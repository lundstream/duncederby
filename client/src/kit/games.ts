/**
 * The games' browser parts, found by the build: every `games/<id>/client.ts` becomes a lazily
 * loaded chunk, so a page downloads a game's code only when it shows that game. Nothing here names
 * a game; a game whose folder is gone is simply not found (its id may still appear in history).
 *
 * Only `client.ts` and what it imports reach the browser. A game's `server.ts` (scoring, answer
 * keys) is never imported here; the build refuses it if a client file ever does (vite.config.ts).
 */
import type { GameClient } from './contract.ts'

const modules = import.meta.glob<{ default: GameClient }>('../../../games/*/client.ts')

const byId = new Map<string, () => Promise<{ default: GameClient }>>()
for (const [path, load] of Object.entries(modules)) {
  const id = path.split('/').at(-2)
  if (id) byId.set(id, load)
}

const loaded = new Map<string, GameClient>()
const pending = new Map<string, Promise<GameClient | null>>()

/** Ids of the games built into this client. */
export function builtGames(): string[] {
  return [...byId.keys()].sort()
}

/** The game's browser part, loading it on first use; null for a game this build does not have. */
export function loadGame(id: string): Promise<GameClient | null> {
  const ready = loaded.get(id)
  if (ready) return Promise.resolve(ready)
  let p = pending.get(id)
  if (!p) {
    const load = byId.get(id)
    p = load
      ? load().then((m) => {
          loaded.set(id, m.default)
          return m.default
        })
      : Promise.resolve(null)
    pending.set(id, p)
  }
  return p
}

/** The game's browser part if it is loaded already (for drawing in a frame), else null. */
export function gameNow(id: string | null | undefined): GameClient | null {
  return id ? (loaded.get(id) ?? null) : null
}
