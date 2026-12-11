/**
 * The organizer's page (/host): create a room with the organizer token (typed into a form, sent in
 * the request body, never in a URL, never stored), choose Rehearsal or Measured, then get three
 * separate things, in this order: the player link (safe to share), the private controls, and the
 * stage URL for streaming software.
 *
 * Addresses are built from the server's PUBLIC_URL when it has one, otherwise from this page's own
 * address.
 */
import '../profile/style.ts'
import './host.css'
import { paths } from '@duncederby/shared/protocol.ts'
import { copyText } from '../common/copy.ts'
import { initTheme } from '../profile/theme.ts'

initTheme()

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const form = $<HTMLFormElement>('create')
const tokenInput = $<HTMLInputElement>('organizer-token')
const button = $<HTMLButtonElement>('create-button')
const errorEl = $('error')
const created = $('created')

interface Created {
  ok: true
  room: string
  mode: 'rehearsal' | 'measured'
  secret: string
  publicUrl: string | null
}

function showError(msg: string): void {
  errorEl.textContent = msg
  errorEl.hidden = msg === ''
}

/** The games a room can play, from the server (their facts only). */
const gameSelect = document.getElementById('game') as HTMLSelectElement
void fetch('/api/games', { cache: 'no-store' })
  .then((r) => r.json() as Promise<{ games: Array<{ id: string; title: string; modes: string[]; formats: string[] }> }>)
  .then(({ games }) => {
    for (const g of games.filter((x) => x.modes.includes('room') && x.formats.includes('elimination'))) {
      const o = document.createElement('option')
      o.value = g.id
      o.textContent = g.title
      gameSelect.append(o)
    }
  })
  .catch(() => showError('The list of games did not load. Reload the page.'))

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  showError('')
  const mode = (new FormData(form).get('mode') as string | null) ?? 'rehearsal'
  const game = gameSelect.value || undefined
  button.disabled = true
  try {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizerToken: tokenInput.value, mode, ...(game ? { game } : {}) }),
      cache: 'no-store',
    })
    const data = (await res.json().catch(() => null)) as (Created | { ok: false; message?: string }) | null
    if (!data?.ok) {
      showError(data && 'message' in data && data.message ? data.message : 'The room could not be created.')
      return
    }
    tokenInput.value = ''
    show(data)
  } catch {
    showError('No answer from the server.')
  } finally {
    button.disabled = false
  }
})

function show(c: Created): void {
  const base = c.publicUrl ?? location.origin
  const player = `${base}${paths.player(c.room)}`
  const stage = `${base}${paths.stage(c.room)}`
  const control = `${base}${paths.control(c.room)}#k=${c.secret}`
  $('room-code').textContent = c.room
  const modeEl = $('room-mode')
  modeEl.textContent = c.mode === 'rehearsal' ? 'Rehearsal' : 'Measured'
  modeEl.className = `badge ${c.mode === 'rehearsal' ? 'badge--accent' : 'badge--success'}`
  $<HTMLInputElement>('player-link').value = player
  $<HTMLInputElement>('stage-link').value = stage
  $<HTMLAnchorElement>('open-control').href = control
  form.hidden = true
  created.hidden = false
  $('copy-player').focus()
}

$('copy-player').addEventListener('click', (e) => void copyText($<HTMLInputElement>('player-link').value, e.currentTarget as HTMLElement))
$('copy-stage').addEventListener('click', (e) => void copyText($<HTMLInputElement>('stage-link').value, e.currentTarget as HTMLElement))
