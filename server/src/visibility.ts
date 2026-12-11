/**
 * Visibility: the games ordinary visitors see. A hidden game is not listed on the home page or on
 * /host, no new room session and no new solo step can start it, and the admin's Try page still
 * opens it. Hiding takes effect at once; a session already running finishes, and the game's
 * history stays in the log.
 *
 * The setting lists the visible games and is kept in `<LOG_DIR>/visibility.json`, next to the event
 * log, so it survives a redeploy. When the file does not exist yet, every game found at that start
 * is visible and the file is written: a game added to the repository later starts hidden until the
 * admin shows it on the Try page. Without a data folder (tests) the setting lives in memory and
 * starts with every game visible.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const VISIBILITY_FILE_NAME = 'visibility.json'

export class Visibility {
  private readonly shown: Set<string>
  private readonly file: string | null

  /** `games`: the ids found at start; `dir`: the data folder, or null to keep the setting in memory. */
  constructor(dir: string | null, games: readonly string[]) {
    this.file = dir ? join(dir, VISIBILITY_FILE_NAME) : null
    const stored = this.file ? read(this.file) : null
    this.shown = new Set(stored ?? games)
    if (this.file && stored === null) this.save()
  }

  isVisible(id: string): boolean {
    return this.shown.has(id)
  }

  /** The visible game ids, sorted (ids of games no longer on the server included). */
  list(): string[] {
    return [...this.shown].sort()
  }

  set(id: string, visible: boolean): void {
    if (visible) this.shown.add(id)
    else this.shown.delete(id)
    this.save()
  }

  private save(): void {
    if (!this.file) return
    const dir = join(this.file, '..')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    // Written whole, then renamed over the old file: a crash never leaves half a setting.
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, `${JSON.stringify({ visible: this.list() }, null, 2)}\n`)
    renameSync(tmp, this.file)
  }
}

function read(file: string): string[] | null {
  if (!existsSync(file)) return null
  try {
    const v = JSON.parse(readFileSync(file, 'utf8')) as { visible?: unknown }
    if (Array.isArray(v.visible) && v.visible.every((x) => typeof x === 'string')) return v.visible as string[]
  } catch {
    // A broken file: treated below.
  }
  // Unreadable: show nothing rather than everything, and say so; the admin sets it again.
  console.warn(`[visibility] ${file} is not readable: every game is hidden until it is set again on the Try page.`)
  return []
}
