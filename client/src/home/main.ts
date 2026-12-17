/**
 * The home page: "Start a party" on a big screen, "Join a party" on a phone, the solo games with their
 * steps (each player goes at their own pace; a finished step opens the next one the next day), and
 * the entry to the Stream setup. Which of the two party blocks shows is layout (home.css) and no
 * more: both lead to pages that check for themselves.
 */
import '../profile/style.ts'
import './home.css'
import { shownOrigin } from '../common/site.ts'
import { opensText, type SoloGameView, type SoloStepView, soloGames } from '../common/solo-api.ts'
import { mountSprite } from '../profile/sprite-view.ts'
import { initTheme } from '../profile/theme.ts'

initTheme()
mountSprite(document.getElementById('logo') as HTMLElement, 'logo-wordmark', { mode: { kind: 'fixed', cssScale: 3 }, label: 'Dunce Derby' })

// On a TV a remote's OK or Enter presses what has the focus: "Start a party" is one press away.
const startLink = document.getElementById('start') as HTMLElement
if (startLink.offsetParent !== null) startLink.focus({ preventScroll: true })

void shownOrigin().then((o) => {
  const el = document.getElementById('origin')
  if (el) el.textContent = o
})

const list = document.getElementById('solo') as HTMLElement

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string | null, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

const STATUS: Record<SoloStepView['status'], string> = { open: 'Play', started: 'Resume', finished: 'Done', locked: 'Locked' }

function stepItem(g: SoloGameView, s: SoloStepView, i: number, today: string): HTMLElement {
  const li = el('li', 'solo__step')
  const name = el('span', 'solo__label', s.label)
  if (s.status === 'open' || s.status === 'started' || s.status === 'finished') {
    const a = el('a', `btn ${s.status === 'finished' ? 'btn--secondary' : ''} solo__go`, s.status === 'finished' ? 'Result' : STATUS[s.status])
    a.href = `/solo/${encodeURIComponent(g.id)}/${i}`
    a.setAttribute('aria-label', `${g.title}, ${s.label}: ${a.textContent}`)
    li.append(name, a)
    if (s.status === 'finished') li.append(el('span', 'badge badge--success', 'Done'))
  } else {
    li.append(name, el('span', 'badge', opensText(s, today)))
  }
  return li
}

async function show(): Promise<void> {
  try {
    const { today, games } = await soloGames()
    list.replaceChildren()
    if (games.length === 0) {
      list.append(el('p', 'home__small', 'No solo games right now.'))
      return
    }
    for (const g of games) {
      const box = el('section', 'panel solo stack')
      box.append(el('h2', 'solo__title', g.title), el('p', 'home__small', g.instruction))
      const ol = el('ol', 'solo__steps')
      g.steps.forEach((s, i) => ol.append(stepItem(g, s, i, today)))
      box.append(ol)
      list.append(box)
    }
  } catch (e) {
    list.replaceChildren(el('p', 'home__small', (e as Error).message))
  }
}

void show()
