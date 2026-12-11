/**
 * Solo play's HTTP calls. The anonymous player id is made by the server on the first visit and kept
 * in this browser's storage; it travels in the `X-Solo-Player` header only (never in a URL).
 */

const KEY = 'duncederby-solo'

export interface SoloStepView {
  label: string
  practice: boolean
  status: 'open' | 'started' | 'finished' | 'locked'
  opensOn: string | null
}

export interface SoloGameView {
  id: string
  title: string
  instruction: string
  steps: SoloStepView[]
}

export interface SoloView {
  game: string
  title: string
  step: number
  label: string
  practice: boolean
  task: unknown
  locked: unknown | null
  mine: unknown | null
  finished: boolean
  result: { entry: unknown; show: unknown } | null
  next: SoloStepView | null
}

export type LockState = 'none' | 'sending' | 'locked' | 'failed'

export class SoloError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

let pending: Promise<string> | null = null

/** This browser's solo player id, asking the server for one on first use. */
export function playerId(): Promise<string> {
  try {
    const id = localStorage.getItem(KEY)
    if (id && /^[0-9a-f]{32}$/.test(id)) return Promise.resolve(id)
  } catch {
    // Storage blocked: a new id per page load.
  }
  if (!pending) {
    pending = fetch('/api/solo/player', { method: 'POST' })
      .then((r) => r.json() as Promise<{ ok: boolean; id?: string; message?: string }>)
      .then((b) => {
        if (!b.ok || !b.id) throw new SoloError('no-player', b.message ?? 'The server did not answer.')
        try {
          localStorage.setItem(KEY, b.id)
        } catch {
          // See above.
        }
        return b.id
      })
  }
  return pending
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const id = await playerId()
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'X-Solo-Player': id, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const b = (await r.json().catch(() => null)) as ({ ok: boolean; error?: string; message?: string } & T) | null
  if (!b?.ok) throw new SoloError(b?.error ?? 'failed', b?.message ?? 'Something went wrong. Try again.')
  return b
}

export async function soloGames(): Promise<{ today: string; games: SoloGameView[] }> {
  return call<{ today: string; games: SoloGameView[] }>('/api/solo')
}

export async function openStep(game: string, step: number): Promise<SoloView> {
  return (await call<{ view: SoloView }>(`/api/solo/${encodeURIComponent(game)}/${step}`, {})).view
}

export async function actStep(game: string, step: number, action: unknown): Promise<{ view: SoloView; reply: unknown }> {
  const r = await call<{ view: SoloView; reply: unknown }>(`/api/solo/${encodeURIComponent(game)}/${step}/act`, { action })
  return { view: r.view, reply: r.reply }
}

export async function submitStep(game: string, step: number, submission: unknown): Promise<SoloView> {
  return (await call<{ view: SoloView }>(`/api/solo/${encodeURIComponent(game)}/${step}/submit`, { submission })).view
}

/** "Opens tomorrow" or "Opens on 2026-12-14", for a locked step. */
export function opensText(s: SoloStepView, today: string): string {
  if (!s.opensOn) return 'Locked'
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
  return s.opensOn === tomorrow ? 'Opens tomorrow' : `Opens on ${s.opensOn}`
}
