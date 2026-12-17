/**
 * Setting up a TV from a phone (/pair/<six digits>, or /pair and typing them). The code only says which
 * screen is meant. A phone that hosts for the first time is asked for the hosting key and gets a
 * grant for it; one that has it already goes straight to the set-up. Nothing here uses the code up
 * until "Open lobby" is pressed, and the server then takes it once.
 *
 * The key is sent once and the field is emptied at once; the page keeps neither the key nor the grant.
 */
import '../profile/style.ts'
import '../common/entry.css'
import { displayCodeText, isDisplayCode, paths } from '@duncederby/shared/protocol.ts'
import { cleanName } from '@duncederby/shared/names.ts'
import { type Answer, getJson, hostState, postJson, savedName, saveName } from '../common/site.ts'
import { initTheme } from '../profile/theme.ts'

initTheme()

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const STEPS = ['loading', 'code-step', 'guest-step', 'unlock-step', 'setup-step', 'message-step'] as const
type Step = (typeof STEPS)[number]

interface Lookup {
  status: 'waiting' | 'offline' | 'expired' | 'connected' | 'unknown'
  pack: { title: string; rounds: number; description: string } | null
  room: string | null
  /** Dev only: the games a test party may play in place of the pack. Play never sends it. */
  tests?: Array<{ id: string; title: string; hidden: boolean }>
}

let code = location.pathname.split('/')[2] ?? ''
let csrf: string | null = null
let trusted = false
/** The person said they are the host: the notice for guests is not shown to them again. */
let isHost = false

function show(step: Step): void {
  for (const s of STEPS) $(s).hidden = s !== step
  $('forget-row').hidden = !trusted || step === 'loading'
  const first = $(step).querySelector<HTMLElement>('input:not([type="checkbox"])')
  first?.focus()
}

function fail(id: string, text: string): void {
  const e = $(id)
  e.textContent = text
  e.hidden = text === ''
}

function message(title: string, text: string, again = false): void {
  $('message-title').textContent = title
  $('message-text').textContent = text
  $('message-text').hidden = text === ''
  $('message-again').hidden = !again
  show('message-step')
  $('live').textContent = `${title} ${text}`
}

const CONNECTED = 'This TV is already connected. Scan the join code to play.'

/** Where this phone and this code are now, and the screen for it. */
async function go(): Promise<void> {
  if (!code) {
    show('code-step')
    // A trusted phone can be forgotten from here, with no TV around.
    const state = await hostState().catch(() => null)
    trusted = state?.trusted === true
    $('forget-row').hidden = !trusted
    return
  }
  let found: Answer<Lookup> | null = null
  try {
    const state = await hostState()
    trusted = state.trusted
    csrf = state.csrf
    found = await getJson<Lookup>(`/api/pair/${encodeURIComponent(code)}`)
  } catch {
    message('No answer', 'Check the connection and try again.', true)
    return
  }
  if (!found.ok) {
    message('One moment', found.message, true)
    return
  }
  // The same phone, back after its answer was lost: the party is already there.
  if (found.room) {
    location.replace(paths.player(found.room))
    return
  }
  if (found.status === 'unknown') {
    show('code-step')
    $<HTMLInputElement>('code').value = isDisplayCode(code) ? displayCodeText(code) : ''
    fail('code-error', 'No screen shows that code. Check the TV.')
    return
  }
  if (found.status === 'connected') return message('Already connected', CONNECTED)
  if (found.status === 'expired') return message('This code expired.', 'Press "Get a new code" on the TV, then scan again.')
  if (trusted) {
    setUp(found.pack, found.tests ?? [])
    if (found.status === 'offline') fail('setup-error', 'That TV is not connected right now. Check its screen.')
    return
  }
  show(isHost ? 'unlock-step' : 'guest-step')
}

/* ---------- The code, typed ---------- */

$('code-step').addEventListener('submit', (e) => {
  e.preventDefault()
  const typed = $<HTMLInputElement>('code').value.replace(/\D/g, '')
  if (!isDisplayCode(typed)) return fail('code-error', 'The code has six digits.')
  fail('code-error', '')
  code = typed
  // Whoever types the code from the TV means to host.
  isHost = true
  history.replaceState(null, '', paths.pair(code))
  void go()
})

/* ---------- Unlock ---------- */

$('i-am-host').addEventListener('click', () => {
  isHost = true
  show('unlock-step')
})

$('unlock-step').addEventListener('submit', async (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>('key')
  const button = $<HTMLButtonElement>('unlock')
  const key = input.value
  fail('key-error', '')
  button.disabled = true
  const reply = await postJson<{ csrf: string }>('/api/host/unlock', { key, remember: $<HTMLInputElement>('remember').checked })
  button.disabled = false
  if (!reply.ok) {
    fail('key-error', reply.message)
    if (reply.error === 'bad-key') input.select()
    return
  }
  input.value = ''
  show('loading')
  void go()
})

/* ---------- Set up ---------- */

const nameInput = $<HTMLInputElement>('name')
const playing = $<HTMLInputElement>('playing')

function setUp(pack: Lookup['pack'], tests: NonNullable<Lookup['tests']>): void {
  $('tv-code').textContent = displayCodeText(code)
  $('pack-title').textContent = pack ? `${pack.title} · ${pack.rounds} ${pack.rounds === 1 ? 'round' : 'rounds'}` : ''
  $('pack-games').textContent = pack?.description ?? ''
  if (!nameInput.value) nameInput.value = savedName()
  offerTests(tests)
  fail('setup-error', '')
  show('setup-step')
}

/* ---------- Test a game (dev only: play has neither the markup nor the list) ---------- */

const testRow = document.getElementById('test-row')
const testSwitch = document.getElementById('test') as HTMLInputElement | null
const testGame = document.getElementById('test-game') as HTMLSelectElement | null

function offerTests(tests: NonNullable<Lookup['tests']>): void {
  if (!testRow || !testSwitch || !testGame) return
  testRow.hidden = tests.length === 0
  const chosen = testGame.value
  testGame.replaceChildren(
    ...tests.map((t) => {
      const o = document.createElement('option')
      o.value = t.id
      o.textContent = t.hidden ? `${t.title} (hidden)` : t.title
      return o
    }),
  )
  if (tests.some((t) => t.id === chosen)) testGame.value = chosen
  syncTest()
}

function syncTest(): void {
  const on = testSwitch?.checked === true && testRow?.hidden === false
  const pick = document.getElementById('test-pick')
  if (pick) pick.hidden = !on
  $('pack').hidden = on
}
testSwitch?.setAttribute('role', 'switch')
testSwitch?.addEventListener('change', syncTest)

/** The test party asked for, or null for the pack. */
function testChoice(): { game: string; rounds: number } | null {
  if (!testSwitch?.checked || testRow?.hidden !== false || !testGame?.value) return null
  const rounds = Number(document.querySelector<HTMLInputElement>('input[name="test-rounds"]:checked')?.value ?? 3)
  return { game: testGame.value, rounds }
}

function syncPlaying(): void {
  $('name-row').hidden = !playing.checked
  $('no-seat').hidden = playing.checked
  fail('setup-error', '')
}
// A native checkbox says whether it is checked; the role only names what it looks like.
playing.setAttribute('role', 'switch')
playing.addEventListener('change', syncPlaying)
// A browser that comes back to the page may keep the switch as it was left.
syncPlaying()

let opening = false
$('setup-step').addEventListener('submit', async (e) => {
  e.preventDefault()
  if (opening) return
  const name = playing.checked ? cleanName(nameInput.value) : null
  if (playing.checked && !name) {
    fail('setup-error', 'Type a name, up to 12 characters.')
    nameInput.focus()
    return
  }
  opening = true
  const button = $<HTMLButtonElement>('open')
  button.disabled = true
  button.textContent = 'Opening'
  fail('setup-error', '')
  const test = testChoice()
  const send = () => postJson<{ room: string }>(`/api/pair/${code}/open`, { playing: playing.checked, name, ...(test ? { test } : {}) }, csrf)
  let reply = await send()
  // An answer that got lost on the way: the server opens one party however often it is asked.
  for (let i = 0; i < 2 && !reply.ok && reply.error === 'no-answer'; i++) reply = await send()
  if (!reply.ok && reply.error === 'csrf') {
    // The server restarted since this page was opened: the grant still stands, its token is new.
    csrf = await hostState().then(
      (s) => s.csrf,
      () => null,
    )
    if (csrf) reply = await send()
  }
  opening = false
  button.disabled = false
  button.textContent = 'Open lobby'
  if (reply.ok) {
    if (name) saveName(name)
    location.replace(paths.player(reply.room))
    return
  }
  if (reply.error === 'already-connected') message('Already connected', CONNECTED)
  else if (reply.error === 'expired') message('This code expired.', 'Press "Get a new code" on the TV, then scan again.')
  else if (reply.error === 'not-trusted') {
    trusted = false
    isHost = true
    show('unlock-step')
  } else fail('setup-error', reply.message)
})

/* ---------- Forget, try again ---------- */

$('forget').addEventListener('click', async () => {
  // The token may be from before a server restart; a fresh one costs nothing.
  csrf = await hostState().then(
    (s) => s.csrf,
    () => csrf,
  )
  const reply = await postJson('/api/host/forget', {}, csrf)
  if (!reply.ok) return message('That did not work', reply.message, true)
  trusted = false
  csrf = null
  isHost = false
  message('Phone forgotten', 'This phone needs the hosting key again before it can open a party.')
})
$('message-again').addEventListener('click', () => {
  show('loading')
  void go()
})

void go()
