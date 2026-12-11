/**
 * The statistics page (/stats): per game, newest first, the numbers the live test is for. Built
 * with DOM nodes and textContent only (no HTML strings), styled by the profile's CSS.
 */
import '../profile/style.ts'
import './stats.css'
import { type GameStats, formatRatio, formatShare } from '@duncederby/shared/stats.ts'
import { initTheme } from '../profile/theme.ts'

initTheme()

const root = document.getElementById('games') as HTMLElement
const status = document.getElementById('status') as HTMLElement

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (text !== undefined) e.textContent = text
  if (className) e.className = className
  return e
}

const WINNER: Record<string, string> = { host: 'Host wins', challenger: 'Challenger wins', shared: 'Shared win' }

function seconds(ms: number | null): string {
  return ms === null ? 'N/A' : `${(ms / 1000).toFixed(1)} s`
}

function game(g: GameStats): HTMLElement {
  const card = el('section', undefined, 'panel stats__game')
  const started = g.startedAt ? new Date(g.startedAt).toLocaleString() : ''
  card.append(el('h2', `Game ${g.game}${g.rematchOf ? ' (rematch)' : ''}`), el('p', `Room ${g.room} · ${started}`, 'stats__muted'))

  const facts = el('dl', undefined, 'stats__facts')
  const fact = (label: string, value: string): void => {
    facts.append(el('dt', label), el('dd', value))
  }
  fact('N', String(g.n))
  fact('Median time to cut', seconds(g.medianCutMs))
  fact('Privilege saves', String(g.privilegeSaves))
  fact('Still connected at the final', formatRatio(g.stillConnectedAtFinal))
  fact('Play again pressed', g.playAgain ? 'Yes' : 'No')
  fact('Rematch participation', formatRatio(g.rematchParticipation))
  fact('Late joiners (spectated)', String(g.lateJoiners))
  fact(
    'Result',
    g.final
      ? `${WINNER[g.final.winner] ?? g.final.winner}${g.final.capOn ? ` · cap on the ${g.final.capOn === 'host' ? 'Host' : 'Challenger'}` : ''}`
      : 'Not finished',
  )
  if (g.rematchOf) fact('Rematch of', g.rematchOf)
  card.append(facts)

  const table = el('table', undefined, 'stats__table')
  const head = el('tr')
  for (const h of ['Round', 'Viewers', 'Connected', 'Cut', 'Share who cut']) head.append(el('th', h))
  table.append(el('thead'), el('tbody'))
  table.tHead?.append(head)
  for (const r of g.rounds) {
    const row = el('tr')
    const name = r.kind === 'final' ? 'Final' : `Round ${r.number}${r.replay ? ' · nobody cut' : ''}`
    for (const v of [name, String(r.viewers), String(r.connected), String(r.cuts), formatShare(r.share)]) row.append(el('td', v))
    table.tBodies[0]?.append(row)
  }
  card.append(table)
  return card
}

async function load(): Promise<void> {
  try {
    const res = await fetch('/api/stats', { cache: 'no-store' })
    const data = (await res.json()) as { games: GameStats[]; events: number }
    root.replaceChildren(...data.games.map(game))
    status.textContent = data.games.length ? `${data.games.length} games, ${data.events} events in the log.` : 'No games in the log yet.'
  } catch {
    status.textContent = 'Could not read the statistics.'
  }
}

void load()
