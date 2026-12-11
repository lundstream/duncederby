/**
 * The statistics page (/stats, behind the admin token): per game, newest first, the numbers the
 * live test is for. Rehearsal games are left out unless the switch is on. Built with DOM nodes and
 * textContent only (no HTML strings), styled by the profile's CSS.
 *
 * Every number has a `data-stat` attribute, so a check can read it without parsing prose.
 */
import '../profile/style.ts'
import './stats.css'
import { type GameStats, type Ratio, formatSeconds, formatShare } from '@duncederby/shared/stats.ts'
import { initTheme } from '../profile/theme.ts'

initTheme()

const root = document.getElementById('games') as HTMLElement
const status = document.getElementById('status') as HTMLElement
const rehearsal = document.getElementById('rehearsal') as HTMLInputElement

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (text !== undefined) e.textContent = text
  if (className) e.className = className
  return e
}

const WINNER: Record<string, string> = { host: 'Host wins', challenger: 'Challenger wins', shared: 'Shared win' }

/** A ratio with both counts: "3 / 5", or "N/A (0 / 0)" when there is nothing to count. */
function ratio(r: Ratio | null, na: string): string {
  if (!r) return `N/A (${na})`
  if (r.of === 0) return 'N/A (0 / 0)'
  return `${r.count} / ${r.of} (${Math.round((r.count / r.of) * 100)}%)`
}

function game(g: GameStats): HTMLElement {
  const card = el('section', undefined, 'panel stats__game')
  card.dataset.game = g.game
  const started = g.startedAt ? new Date(g.startedAt).toLocaleString() : ''
  const head = el('h2', `Game ${g.game}${g.rematchOf ? ' (rematch)' : ''} `)
  const badge = el('span', g.mode === 'rehearsal' ? 'Rehearsal' : 'Measured', `badge ${g.mode === 'rehearsal' ? 'badge--accent' : 'badge--success'}`)
  head.append(badge)
  card.append(head, el('p', `Room ${g.room} · ${started}`, 'stats__muted'))

  const facts = el('dl', undefined, 'stats__facts')
  const fact = (label: string, value: string, key: string): void => {
    const dd = el('dd', value)
    dd.dataset.stat = key
    facts.append(el('dt', label), dd)
  }
  fact('N (enrolled viewers)', String(g.n), 'n')
  fact('Absent (never connected during the game)', String(g.absent), 'absent')
  fact('Test bots', String(g.bots), 'bots')
  fact('Median time to cut', formatSeconds(g.medianCutMs), 'median-cut')
  fact('Privilege saves', String(g.privilegeSaves), 'saves')
  fact('Play again pressed', g.playAgain ? 'Yes' : 'No', 'play-again')
  fact('Late joiners (spectated)', String(g.lateJoiners), 'late')
  fact(
    'Result',
    g.final
      ? `${WINNER[g.final.winner] ?? g.final.winner}${g.final.capOn ? ` · cap on the ${g.final.capOn === 'host' ? 'Host' : 'Challenger'}` : ''}`
      : 'Not finished',
    'result',
  )
  if (g.rematchOf) fact('Rematch of', g.rematchOf, 'rematch-of')
  card.append(facts)

  // The two connection measures, with both counts. They count connections and cuts, nothing more.
  card.append(el('h3', 'Connection measures'))
  card.append(
    el(
      'p',
      'Both count connections and cuts. A connected phone can lie in a pocket, so neither says whether anyone watched or cared.',
      'stats__muted text-small',
    ),
  )
  const measures = el('dl', undefined, 'stats__facts')
  const measure = (label: string, value: string, key: string, r: Ratio | null, note: string): void => {
    const dd = el('dd', value)
    dd.dataset.stat = key
    if (r) {
      dd.dataset.count = String(r.count)
      dd.dataset.of = String(r.of)
    }
    measures.append(el('dt', label), dd, el('dd', note, 'stats__note text-small'))
  }
  measure(
    'Still connected at the final',
    ratio(g.stillConnectedAtFinal, 'the final did not open'),
    'still-connected',
    g.stillConnectedAtFinal,
    'Eliminated viewers connected when the final opened / eliminated viewers who were not absent.',
  )
  measure(
    'Rematch participation',
    ratio(g.rematchParticipation, g.rematchNote ?? ''),
    'rematch',
    g.rematchParticipation,
    'Viewers eliminated in this game who confirmed a cut in the opening round of the next / viewers eliminated in this game who were not absent.',
  )
  card.append(measures)

  const waits = g.eliminationToFinal
  const timing = el('dl', undefined, 'stats__facts')
  const waitDd = el(
    'dd',
    waits
      ? `median ${formatSeconds(waits.medianMs)}, ${formatSeconds(waits.minMs)} to ${formatSeconds(waits.maxMs)} (${waits.count} ${waits.count === 1 ? 'viewer' : 'viewers'})`
      : 'N/A',
  )
  waitDd.dataset.stat = 'elimination-to-final'
  timing.append(el('dt', 'From elimination to the final'), waitDd)
  card.append(timing)

  const table = el('table', undefined, 'stats__table')
  const headRow = el('tr')
  for (const h of ['Round', 'Viewers', 'Connected', 'Cut', 'Share who cut', 'Duration']) headRow.append(el('th', h))
  table.append(el('thead'), el('tbody'))
  table.tHead?.append(headRow)
  for (const r of g.rounds) {
    const row = el('tr')
    const name = r.kind === 'final' ? 'Final' : `Round ${r.number}${r.replay ? ' · nobody cut' : ''}`
    const duration = r.durationMs === null ? 'N/A' : `${formatSeconds(r.durationMs)}${r.early ? ' (everyone cut)' : ''}`
    for (const v of [name, String(r.viewers), String(r.connected), String(r.cuts), formatShare(r.share), duration]) row.append(el('td', v))
    table.tBodies[0]?.append(row)
  }
  card.append(table)
  return card
}

async function load(): Promise<void> {
  try {
    const res = await fetch(`/api/stats${rehearsal.checked ? '?rehearsal=1' : ''}`, { cache: 'no-store' })
    if (res.status === 401) {
      status.textContent = 'Signed out. Reload the page to sign in again.'
      root.replaceChildren()
      return
    }
    const data = (await res.json()) as { games: GameStats[]; events: number; rehearsalGames: number; includeRehearsal: boolean }
    root.replaceChildren(...data.games.map(game))
    const hidden =
      data.includeRehearsal || data.rehearsalGames === 0
        ? ''
        : ` ${data.rehearsalGames} rehearsal ${data.rehearsalGames === 1 ? 'game is' : 'games are'} hidden.`
    status.textContent = `${data.games.length} ${data.games.length === 1 ? 'game' : 'games'}, ${data.events} events in the log.${hidden}`
  } catch {
    status.textContent = 'Could not read the statistics.'
  }
}

rehearsal.addEventListener('change', () => void load())
void load()
