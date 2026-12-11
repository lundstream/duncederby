/**
 * Solo attempts: one per player, game and step, kept in memory and appended as snapshots to
 * `<LOG_DIR>/solo.jsonl` (the last line for a key wins when the file is read back at start). The
 * statistics are computed from the event log, not from this file; this file is what lets a player
 * resume a step and see their results on another day.
 *
 * Player ids are anonymous: 32 random hex characters made by the server, kept by the browser. The
 * raw id is a credential (it lets a browser act as that player), so it is never written to the
 * event log; the log gets `playerKey(id)`, a one-way digest.
 */
import { createHash, randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const SOLO_FILE_NAME = 'solo.jsonl'

export interface SoloAttempt {
  player: string
  game: string
  step: number
  seed: number
  startedAt: string
  startedDate: string
  finishedAt: string | null
  finishedDate: string | null
  /** The game's private state of the attempt (actions so far), or null for games without actions. */
  state: unknown
  /** The locked submission (the game's stored form), once finished. */
  sub: unknown | null
}

/** A solo player id: 32 lowercase hex characters (128 random bits). */
export function isPlayerId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
}

export function newPlayerId(): string {
  return randomBytes(16).toString('hex')
}

/** What the event log records instead of the id: a one-way digest, stable across restarts. */
export function playerKey(id: string): string {
  return createHash('sha256').update(`solo|${id}`, 'utf8').digest('hex').slice(0, 16)
}

const key = (player: string, game: string, step: number): string => `${player}|${game}|${step}`

export class SoloStore {
  private readonly attempts = new Map<string, SoloAttempt>()
  private readonly players = new Set<string>()
  private readonly path: string | null

  constructor(dir: string | null) {
    this.path = dir ? join(dir, SOLO_FILE_NAME) : null
    if (dir) mkdirSync(dir, { recursive: true })
    if (this.path && existsSync(this.path)) {
      for (const line of readFileSync(this.path, 'utf8').split('\n')) {
        if (!line.trim()) continue
        try {
          const v = JSON.parse(line) as { kind?: string; id?: string; attempt?: SoloAttempt }
          if (v.kind === 'player' && isPlayerId(v.id)) this.players.add(v.id)
          else if (v.kind === 'attempt' && v.attempt) this.attempts.set(key(v.attempt.player, v.attempt.game, v.attempt.step), v.attempt)
        } catch {
          // A torn last line after a crash: skip it.
        }
      }
    }
  }

  private append(line: unknown): void {
    if (this.path) appendFileSync(this.path, `${JSON.stringify(line)}\n`, 'utf8')
  }

  hasPlayer(id: string): boolean {
    return this.players.has(id)
  }

  addPlayer(id: string): void {
    if (this.players.has(id)) return
    this.players.add(id)
    this.append({ kind: 'player', id })
  }

  get(player: string, game: string, step: number): SoloAttempt | undefined {
    return this.attempts.get(key(player, game, step))
  }

  /** The player's attempts at a game, by step index. */
  forGame(player: string, game: string, steps: number): Map<number, SoloAttempt> {
    const out = new Map<number, SoloAttempt>()
    for (let i = 0; i < steps; i++) {
      const a = this.attempts.get(key(player, game, i))
      if (a) out.set(i, a)
    }
    return out
  }

  put(a: SoloAttempt): void {
    this.attempts.set(key(a.player, a.game, a.step), a)
    this.append({ kind: 'attempt', attempt: a })
  }
}
