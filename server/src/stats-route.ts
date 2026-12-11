/**
 * GET /api/stats: the statistics computed from the event log. Filled in with item 8; until then it
 * returns the raw event count, so the route exists for the health of the deployment.
 */
import { existsSync, readFileSync } from 'node:fs'
import type { FastifyInstance } from 'fastify'
import type { MemoryEventLog } from './event-log.ts'

export function readLogLines(path: string | null, memory: MemoryEventLog): unknown[] {
  if (path && existsSync(path)) {
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as unknown]
        } catch {
          return []
        }
      })
  }
  return memory.events
}

export function registerStats(app: FastifyInstance, logPath: () => string | null, memory: MemoryEventLog): void {
  app.get('/api/stats', async () => ({ events: readLogLines(logPath(), memory).length }))
}
