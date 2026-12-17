/**
 * The Stream setup (/stream, and /host on play): the organizer token, names or not, and a room. The token is
 * typed into the form, sent in the request body, never in a URL and never stored. The server picks the
 * game; a playlist and room types are developer tools (/host on dev).
 */
import '../profile/style.ts'
import './host.css'
import { initTheme } from '../profile/theme.ts'
import { type Created, showCreated } from './created.ts'

initTheme()

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const form = $<HTMLFormElement>('create')
const tokenInput = $<HTMLInputElement>('organizer-token')
const button = $<HTMLButtonElement>('create-button')
const errorEl = $('error')

function showError(msg: string): void {
  errorEl.textContent = msg
  errorEl.hidden = msg === ''
}

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  showError('')
  button.disabled = true
  try {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizerToken: tokenInput.value, names: $<HTMLInputElement>('names').checked }),
      cache: 'no-store',
    })
    const data = (await res.json().catch(() => null)) as (Created | { ok: false; message?: string }) | null
    if (!data?.ok) {
      showError(data && 'message' in data && data.message ? data.message : 'The room could not be created.')
      return
    }
    tokenInput.value = ''
    showCreated(data, form)
  } catch {
    showError('No answer from the server.')
  } finally {
    button.disabled = false
  }
})
