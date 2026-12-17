/** "Join a party" without a QR code: the room code from the TV, checked before the phone goes there. */
import '../profile/style.ts'
import '../common/entry.css'
import { getJson } from '../common/site.ts'
import { initTheme } from '../profile/theme.ts'

initTheme()

const form = document.getElementById('join') as HTMLFormElement
const input = document.getElementById('code') as HTMLInputElement
const button = document.getElementById('continue') as HTMLButtonElement
const error = document.getElementById('error') as HTMLElement

const say = (text: string): void => {
  error.textContent = text
  error.hidden = text === ''
}

input.addEventListener('input', () => {
  say('')
  const clean = input.value
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4)
  if (clean !== input.value) input.value = clean
})

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  say('')
  button.disabled = true
  const code = input.value.trim().toUpperCase()
  // Four letters that cannot be a code get the same answer as a wrong one, from the server.
  const reply = await getJson<{ room: string }>(`/api/party/${encodeURIComponent(code || '-')}`)
  button.disabled = false
  if (reply.ok) location.assign(`/${reply.room}`)
  else say(reply.message)
})

input.focus()
