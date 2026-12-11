/**
 * The event log: one JSON object per line, appended to `<LOG_DIR>/events.jsonl`.
 *
 * Every line has `t` (ISO time) and `type`. No personal data: player ids are random per room, and
 * nothing that identifies a device or a person (names, IP addresses, tokens, user agents) is ever
 * written, and no control secret or session either. The statistics page reads this file (shared/src/stats.ts).
 */
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs'
import { join } from 'node:path'

export interface LogEvent {
  type: string
  [key: string]: unknown
}

export interface LoggedEvent extends LogEvent {
  t: string
}

export interface EventSink {
  write(event: LogEvent): void
  close(): Promise<void>
}

/** Keys that must never appear in a log line. A test checks every event the server writes. */
export const FORBIDDEN_LOG_KEYS = ['token', 'secret', 'session', 'ip', 'address', 'userAgent', 'name', 'email'] as const

export const LOG_FILE_NAME = 'events.jsonl'

export function logFilePath(dir: string): string {
  return join(dir, LOG_FILE_NAME)
}

export class FileEventLog implements EventSink {
  private readonly stream: WriteStream
  private readonly clock: () => number
  readonly path: string

  constructor(dir: string, clock: () => number = Date.now) {
    this.clock = clock
    mkdirSync(dir, { recursive: true })
    this.path = logFilePath(dir)
    this.stream = createWriteStream(this.path, { flags: 'a', encoding: 'utf8' })
  }

  write(event: LogEvent): void {
    this.stream.write(`${JSON.stringify({ t: new Date(this.clock()).toISOString(), ...event })}\n`)
  }

  close(): Promise<void> {
    return new Promise((resolve) => this.stream.end(resolve))
  }
}

/** In-memory log for tests and the simulation. */
export class MemoryEventLog implements EventSink {
  readonly events: LoggedEvent[] = []
  private readonly clock: () => number

  constructor(clock: () => number = Date.now) {
    this.clock = clock
  }

  write(event: LogEvent): void {
    this.events.push({ t: new Date(this.clock()).toISOString(), ...event })
  }

  async close(): Promise<void> {}
}

/** Writes to several sinks (the file and memory, in the simulation). */
export class TeeEventLog implements EventSink {
  private readonly sinks: EventSink[]

  constructor(sinks: EventSink[]) {
    this.sinks = sinks
  }

  write(event: LogEvent): void {
    for (const s of this.sinks) s.write(event)
  }

  async close(): Promise<void> {
    await Promise.all(this.sinks.map((s) => s.close()))
  }
}
