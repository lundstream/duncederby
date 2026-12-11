/**
 * The Try page (/try, behind the admin token): every game on the server, hidden ones too, with its
 * visibility switch. Pick a step or type a seed, then:
 * - "Try solo" plays it on this page with the game's own input and result (solo/play.ts), and
 *   "Play this round again" plays the same task again from the start;
 * - "Try in a room" opens a private Rehearsal room on that seed with server-run test bots; its
 *   controls start, reveal and play the round again with the bots making the same choices.
 * Built with DOM nodes and textContent only (no HTML strings).
 */
import '../profile/style.ts'
import '../solo/solo.css'
import './try.css'
import { paths } from '@duncederby/shared/protocol.ts'
import type { SoloView } from '../common/solo-api.ts'
import { loadGame } from '../kit/games.ts'
import { initTheme } from '../profile/theme.ts'
import { type SoloHosts, playSolo, resetSolo } from '../solo/play.ts'

initTheme()

interface TryGame {
  id: string
  title: string
  instruction: string
  modes: string[]
  formats: string[]
  minEntries: number
  roundMs: number
  steps: Array<{ label: string; practice: boolean }>
  visible: boolean
}

interface TryView extends SoloView {
  seed: number
}

/** A step (its index) or a seed; neither means a new random seed. */
interface Choice {
  step?: number
  seed?: number
}

const MAX_BOTS = 50

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const home = $('home')
const list = $('games')
const errorEl = $('error')
const roomEl = $('room')
const soloEl = $('solo')
const where = $('where')
const hosts: SoloHosts = { play: $('play'), result: $('result'), after: $('after'), live: $('live') }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (text !== undefined) e.textContent = text
  if (className) e.className = className
  return e
}

function showError(text: string): void {
  errorEl.textContent = text
  errorEl.hidden = text === ''
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (r.status === 401) throw new Error('The admin session has ended. Reload the page and sign in again.')
  const b = (await r.json().catch(() => null)) as ({ ok: boolean; message?: string } & T) | null
  if (!b?.ok) throw new Error(b?.message ?? 'Something went wrong. Try again.')
  return b
}

/** "Solo and rooms · Points or Elimination · 3 entries needed" */
function factsLine(g: TryGame): string {
  const modes = g.modes.includes('solo') && g.modes.includes('room') ? 'Solo and rooms' : g.modes.includes('solo') ? 'Solo only' : 'Rooms only'
  const formats = g.formats.map((f) => (f === 'points' ? 'Points' : 'Elimination')).join(' or ')
  const room = g.modes.includes('room') ? ` · ${formats} · ${g.minEntries} ${g.minEntries === 1 ? 'entry' : 'entries'} needed · ${g.roundMs / 1000} s` : ''
  return `${g.id} · ${modes}${room}`
}

function panel(g: TryGame): HTMLElement {
  const card = el('section', undefined, 'panel stack try__game')
  card.dataset.game = g.id
  const head = el('h2', `${g.title} `)
  head.append(el('span', g.visible ? 'Visible' : 'Hidden', `badge ${g.visible ? 'badge--success' : 'badge--accent'}`))
  card.append(head, el('p', g.instruction), el('p', factsLine(g), 'try__muted text-small'))

  // Visibility: what ordinary visitors and organizers see.
  const vis = el('label', undefined, 'try__check')
  const box = el('input')
  box.type = 'checkbox'
  box.checked = g.visible
  box.dataset.role = 'visible'
  vis.append(box, el('span', 'Visible to everyone'))
  box.addEventListener('change', () => void setVisible(g, box.checked))
  card.append(vis)

  // The task: a step, or a seed.
  const taskRow = el('p', undefined, 'try__row')
  const seed = el('input', undefined, 'try__input try__number')
  seed.type = 'text'
  seed.inputMode = 'numeric'
  seed.placeholder = 'Random'
  seed.dataset.role = 'seed'
  seed.setAttribute('aria-label', `Seed for ${g.title}`)
  let stepSelect: HTMLSelectElement | null = null
  if (g.steps.length > 0) {
    stepSelect = el('select', undefined, 'try__input')
    stepSelect.dataset.role = 'step'
    stepSelect.setAttribute('aria-label', `Task for ${g.title}`)
    g.steps.forEach((s, i) => {
      const o = el('option', s.label)
      o.value = String(i)
      stepSelect?.append(o)
    })
    const o = el('option', 'A seed')
    o.value = 'seed'
    stepSelect.append(o)
    seed.hidden = true
    const sel = stepSelect
    sel.addEventListener('change', () => {
      seed.hidden = sel.value !== 'seed'
    })
    taskRow.append(el('span', 'Task'), stepSelect, seed)
  } else taskRow.append(el('span', 'Seed'), seed)
  card.append(taskRow)

  const choice = (): Choice | null => {
    if (stepSelect && stepSelect.value !== 'seed') return { step: Number(stepSelect.value) }
    const t = seed.value.trim()
    if (t === '') return {}
    const n = Number(t)
    if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) {
      showError('A seed is a whole number from 0 to 4294967295.')
      return null
    }
    return { seed: n }
  }

  const actions = el('p', undefined, 'try__row')
  let bots: HTMLInputElement | null = null
  if (g.modes.includes('room')) {
    // How many server-run bots join a Try room: enough for a counted round with you in it.
    const least = Math.max(1, g.minEntries - 1)
    bots = el('input', undefined, 'try__input try__count')
    bots.type = 'number'
    bots.min = String(least)
    bots.max = String(MAX_BOTS)
    bots.value = String(Math.max(3, least))
    bots.dataset.role = 'bots'
    bots.id = `bots-${g.id}`
    const row = el('p', undefined, 'try__row')
    const label = el('label', 'Test bots in a room')
    label.htmlFor = bots.id
    row.append(label, bots)
    card.append(row)
  }
  if (g.modes.includes('solo')) {
    const b = el('button', 'Try solo', 'btn')
    b.type = 'button'
    b.dataset.role = 'try-solo'
    b.addEventListener('click', () => {
      const c = choice()
      if (c) void trySolo(g, c)
    })
    actions.append(b)
  }
  if (bots) {
    const count = bots
    const b = el('button', 'Try in a room', g.modes.includes('solo') ? 'btn btn--secondary' : 'btn')
    b.type = 'button'
    b.dataset.role = 'try-room'
    b.addEventListener('click', () => {
      const c = choice()
      if (c) void tryRoom(g, c, Number(count.value))
    })
    actions.append(b)
  }
  card.append(actions)
  return card
}

function render(games: TryGame[]): void {
  list.replaceChildren(...(games.length ? games.map(panel) : [el('p', 'There are no games on this server.', 'try__muted')]))
}

async function load(): Promise<void> {
  try {
    render((await api<{ games: TryGame[] }>('/api/admin/games')).games)
  } catch (e) {
    showError((e as Error).message)
  }
}

async function setVisible(g: TryGame, visible: boolean): Promise<void> {
  showError('')
  try {
    render((await api<{ games: TryGame[] }>('/api/admin/visibility', { game: g.id, visible })).games)
  } catch (e) {
    showError((e as Error).message)
    void load()
  }
}

function backHome(): void {
  soloEl.hidden = true
  roomEl.hidden = true
  home.hidden = false
  resetSolo(hosts)
  void load()
}
$('back').addEventListener('click', backHome)

/* ---------- Solo ---------- */

function message(text: string): void {
  hosts.after.hidden = false
  hosts.after.replaceChildren(el('p', text, 'solo-page__error'))
}

async function trySolo(g: TryGame, c: Choice): Promise<void> {
  showError('')
  let run: { run: string; view: TryView }
  try {
    run = await api<{ run: string; view: TryView }>('/api/admin/try/solo', { game: g.id, ...c })
  } catch (e) {
    showError((e as Error).message)
    return
  }
  const client = await loadGame(g.id)
  if (!client) {
    showError(`${g.title} has no browser part in this build. Rebuild the client.`)
    return
  }
  home.hidden = true
  roomEl.hidden = true
  soloEl.hidden = false
  resetSolo(hosts)
  where.textContent = `${g.title} · ${run.view.label}`
  const id = run.run
  playSolo(
    client,
    run.view,
    hosts,
    {
      act: (action) => api<{ view: TryView; reply: unknown }>(`/api/admin/try/solo/${id}/act`, { action }),
      submit: async (submission) => (await api<{ view: TryView }>(`/api/admin/try/solo/${id}/submit`, { submission })).view,
    },
    {
      message,
      whatNext: (view) => {
        const v = view as TryView
        hosts.after.hidden = false
        const again = el('button', 'Play this round again', 'btn')
        again.type = 'button'
        again.dataset.role = 'again'
        // The same task from the start: the same step, or the same seed.
        again.addEventListener('click', () => void trySolo(g, v.step >= 0 ? { step: v.step } : { seed: v.seed }))
        const back = el('button', 'Back to the games', 'btn btn--secondary')
        back.type = 'button'
        back.addEventListener('click', backHome)
        hosts.after.replaceChildren(el('p', `Seed ${v.seed}`, 'try__muted'), el('p', undefined, 'try__row'))
        hosts.after.lastElementChild?.append(again, back)
      },
    },
  )
}

/* ---------- Rooms ---------- */

interface TryRoom {
  room: string
  secret: string
  preset: 'party' | 'stream'
  seed: number
  label: string
  bots: number
  publicUrl: string | null
}

async function tryRoom(g: TryGame, c: Choice, bots: number): Promise<void> {
  showError('')
  let r: TryRoom
  try {
    r = await api<TryRoom>('/api/admin/try/room', { game: g.id, ...c, bots })
  } catch (e) {
    showError((e as Error).message)
    return
  }
  const base = r.publicUrl ?? location.origin
  const link = (text: string, href: string, cls: string, role: string): HTMLAnchorElement => {
    const a = el('a', text, cls)
    a.href = href
    a.target = '_blank'
    a.rel = 'noopener'
    a.dataset.role = role
    return a
  }
  const links = el('p', undefined, 'try__row')
  links.append(
    link('Open the controls', `${paths.control(r.room)}#k=${r.secret}`, 'btn', 'controls'),
    link('Open the stage', paths.stage(r.room), 'btn btn--secondary', 'stage'),
    link('Play on this device', paths.player(r.room), 'btn btn--secondary', 'player'),
  )
  const player = el('input', undefined, 'try__input')
  player.type = 'text'
  player.readOnly = true
  player.value = `${base}${paths.player(r.room)}`
  player.setAttribute('aria-label', 'Player link')
  const back = el('button', 'Back to the games', 'btn btn--secondary')
  back.type = 'button'
  back.addEventListener('click', backHome)
  roomEl.dataset.room = r.room
  roomEl.replaceChildren(
    el('h2', `Room ${r.room}`),
    el('p', `${g.title}, ${r.label}, ${r.bots} test bots, ${r.preset === 'party' ? 'the Points format' : 'the Elimination format'}. A private Rehearsal room.`),
    links,
    el(
      'p',
      'Start, reveal and Play this round again are on the controls; the bots play by themselves and make the same choices each time. Play on a phone with the player link, or play too from the controls.',
      'try__muted text-small',
    ),
    player,
    back,
  )
  home.hidden = true
  soloEl.hidden = true
  roomEl.hidden = false
}

void load()
