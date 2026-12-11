/**
 * GET /api/stats: the statistics per game, computed from the event log (shared/src/stats.ts).
 * The log file on disk is the source; without one (tests) the in-memory copy is used.
 */
import { existsSync, readFileSync } from 'node:fs'
import { type LogLine, summarizeGames } from '@duncederby/shared/stats.ts'
import type { FastifyInstance } from 'fastify'
import type { MemoryEventLog } from './event-log.ts'

export function readLogLines(path: string | null, memory: MemoryEventLog): LogLine[] {
  if (path && existsSync(path)) {
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .flatMap((l) => {
        try {
          const v = JSON.parse(l) as unknown
          return typeof v === 'object' && v !== null && typeof (v as LogLine).type === 'string' ? [v as LogLine] : []
        } catch {
          return []
        }
      })
  }
  return memory.events
}

export function registerStats(app: FastifyInstance, logPath: () => string | null, memory: MemoryEventLog): void {
  app.get('/api/stats', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store')
    const events = readLogLines(logPath(), memory)
    // Newest game first on the page.
    return { generatedAt: new Date().toISOString(), events: events.length, games: summarizeGames(events).reverse() }
  })
}
