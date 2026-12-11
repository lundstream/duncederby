/**
 * A solo step (/solo/<game>/<step>): the step's task with the game's own input, no clock; once the
 * submission is locked, the result: the game's picture of the outcome and its own feedback, then
 * what comes next (the next step opens on the next calendar date, or at once after a practice).
 * The play itself is play.ts, shared with the admin's Try page.
 */
import '../profile/style.ts'
import './solo.css'
import { type SoloView, actStep, openStep, opensText, submitStep } from '../common/solo-api.ts'
import { loadGame } from '../kit/games.ts'
import { initTheme } from '../profile/theme.ts'
import { type SoloHosts, playSolo } from './play.ts'

initTheme()

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement
const where = $('where')
const hosts: SoloHosts = { play: $('play'), result: $('result'), after: $('after'), live: $('live') }

const [, , gameId = '', stepText = ''] = location.pathname.split('/')
const step = Number(stepText)

function message(text: string): void {
  hosts.after.hidden = false
  const p = document.createElement('p')
  p.className = 'solo-page__error'
  p.textContent = text
  hosts.after.replaceChildren(p)
}

/** What comes next: the next step (or when it opens), and the way back. */
function whatNext(view: SoloView): void {
  const after = hosts.after
  after.hidden = false
  after.replaceChildren()
  const line = document.createElement('p')
  const next = view.next
  if (!next) line.textContent = 'That was the last one.'
  else if (next.status === 'locked') line.textContent = `${next.label}: ${opensText(next, new Date().toISOString().slice(0, 10)).toLowerCase()}.`
  else {
    const a = document.createElement('a')
    a.className = 'btn'
    a.href = `/solo/${encodeURIComponent(view.game)}/${view.step + 1}`
    a.textContent = `${next.status === 'finished' ? 'See' : 'Play'} ${next.label}`
    line.append(a)
  }
  const back = document.createElement('a')
  back.className = 'btn btn--secondary'
  back.href = '/'
  back.textContent = 'All games'
  after.append(line, back)
}

async function start(): Promise<void> {
  if (!gameId || !Number.isInteger(step)) {
    message('This step does not exist.')
    return
  }
  let view: SoloView
  try {
    view = await openStep(gameId, step)
  } catch (e) {
    message((e as Error).message)
    return
  }
  const game = await loadGame(view.game)
  if (!game) {
    message('This game is not available here.')
    return
  }
  where.textContent = `${view.title} · ${view.label}`
  document.title = `${view.title} · Dunce Derby`
  playSolo(
    game,
    view,
    hosts,
    { act: (action) => actStep(view.game, view.step, action), submit: (submission) => submitStep(view.game, view.step, submission) },
    { whatNext, message },
  )
}

void start()
