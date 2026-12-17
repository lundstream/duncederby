/**
 * The statistics page (/stats, behind the admin token), from one event log, in three views:
 * - rounds per mini-game, across the sessions shown;
 * - solo, per mini-game and step: started, finished, and of those who finished a step, who came
 *   back on a later date, started the next step and finished it;
 * - sessions, newest first: one start of a room's playlist with its final or final standings and
 *   its one rematch opportunity, which belong to the session, not to each mini-game in it.
 * Rehearsal rooms (Try rooms and test bots with them) are left out unless the switch is on, which only dev
 * has; play has one kind of room and names none. Solo Try runs are never counted. Built with DOM nodes and textContent only (no HTML strings).
 *
 * Every number has a `data-stat` attribute, so a check can read it without parsing prose.
 */
import '../profile/style.ts'
import './stats.css'
import { type GameStats, type MiniGameRounds, type Ratio, type SoloGameStats, formatSeconds, formatShare } from '@duncederby/shared/stats.ts'
import { initTheme } from '../profile/theme.ts'

initTheme()

const root = document.getElementById('games') as HTMLElement
const roundsRoot = document.getElementById('rounds') as HTMLElement
const soloRoot = document.getElementById('solo') as HTMLElement
const status = document.getElementById('status') as HTMLElement
/** The switch, on dev only. */
const rehearsal = document.getElementById('rehearsal') as HTMLInputElement | null

interface StatsData {
  games: GameStats[]
  rounds: MiniGameRounds[]
  solo: SoloGameStats[]
  titles: Record<string, string>
  steps: Record<string, number>
  events: number
  rehearsalGames: number
  includeRehearsal: boolean
}

let titles: Record<string, string> = {}
/** A mini-game's title, or its id when it is no longer on the server. */
const title = (id: string): string => titles[id] ?? id

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (text !== undefined) e.textContent = text
  if (className) e.className = className
  return e
}

/** A table with a header row and rows of cells; `keys` puts a data-stat on each column's cells. */
function table(head: string[], rows: string[][], keys: string[] = []): HTMLTableElement {
  const t = el('table', undefined, 'stats__table')
  const headRow = el('tr')
  for (const h of head) headRow.append(el('th', h))
  t.append(el('thead'), el('tbody'))
  t.tHead?.append(headRow)
  for (const r of rows) {
    const row = el('tr')
    r.forEach((v, i) => {
      const td = el('td', v)
      if (keys[i]) td.dataset.stat = keys[i]
      row.append(td)
    })
    t.tBodies[0]?.append(row)
  }
  return t
}

const WINNER: Record<string, string> = { host: 'Host wins', challenger: 'Challenger wins', shared: 'Shared win' }

/** A ratio with both counts: "3 / 5", or "N/A (0 / 0)" when there is nothing to count. */
function ratio(r: Ratio | null, na: string): string {
  if (!r) return `N/A (${na})`
  if (r.of === 0) return 'N/A (0 / 0)'
  return `${r.count} / ${r.of} (${Math.round((r.count / r.of) * 100)}%)`
}

/** The result of a session: the final (Elimination) or the final standings (Points). Never who. */
function result(g: GameStats): string {
  if (g.format === 'points') {
    const s = g.standing
    if (!s) return 'Not finished'
    const win = s.winners > 1 ? `${s.winners} joint winners` : 'One winner'
    const cap = s.capped ? 'cap on a clear last place' : s.allEqual ? 'everyone tied, nobody wears the cap' : 'shared last place, nobody wears the cap'
    return `${win} · ${cap}`
  }
  if (!g.final) return 'Not finished'
  return `${WINNER[g.final.winner] ?? g.final.winner}${g.final.capOn ? ` · cap on the ${g.final.capOn === 'host' ? 'Host' : 'Challenger'}` : ''}`
}

function game(g: GameStats): HTMLElement {
  const points = g.format === 'points'
  const card = el('section', undefined, 'panel stats__game')
  card.dataset.game = g.game
  const started = g.startedAt ? new Date(g.startedAt).toLocaleString() : ''
  const head = el('h2', `Game ${g.game}${g.rematchOf ? ' (rematch)' : ''} `)
  // The mode badge comes first (checks read it).
  if (rehearsal)
    head.append(el('span', g.mode === 'rehearsal' ? 'Rehearsal' : 'Measured', `badge ${g.mode === 'rehearsal' ? 'badge--accent' : 'badge--success'}`))
  if (g.trial) head.append(' ', el('span', 'Try', 'badge'))
  card.append(head, el('p', `Room ${g.room} · ${started}`, 'stats__muted'))

  const facts = el('dl', undefined, 'stats__facts')
  const fact = (label: string, value: string, key: string): void => {
    const dd = el('dd', value)
    dd.dataset.stat = key
    facts.append(el('dt', label), dd)
  }
  fact('Format', points ? 'Party, Points' : 'Stream, Elimination', 'format')
  fact('Playlist', g.playlist.length ? g.playlist.map(title).join(', ') : 'N/A', 'playlist')
  fact('N (enrolled viewers)', String(g.n), 'n')
  fact('Absent (never connected during the game)', String(g.absent), 'absent')
  if (rehearsal) fact('Test bots', String(g.bots), 'bots')
  fact('Median time to an entry', formatSeconds(g.medianCutMs), 'median-cut')
  if (!points) fact('Privilege saves', String(g.privilegeSaves), 'saves')
  fact('Play again pressed', g.playAgain ? 'Yes' : 'No', 'play-again')
  fact('Late joiners (spectated)', String(g.lateJoiners), 'late')
  fact('Result', result(g), 'result')
  if (g.rematchOf) fact('Rematch of', g.rematchOf, 'rematch-of')
  card.append(facts)

  // The two connection measures, with both counts. They count connections and entries, nothing more.
  card.append(el('h3', 'Connection measures'))
  card.append(
    el(
      'p',
      'Both count connections and entries. A connected phone can lie in a pocket, so neither says whether anyone watched or cared.',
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
  if (points) {
    measure(
      'Still connected at the final standings',
      ratio(g.stillConnectedAtFinal, 'the standings were not shown'),
      'still-connected',
      g.stillConnectedAtFinal,
      'Viewers connected when the final standings were shown / viewers who were not absent.',
    )
    measure(
      'Rematch participation',
      ratio(g.rematchParticipation, g.rematchNote ?? ''),
      'rematch',
      g.rematchParticipation,
      'Viewers of this session who made an entry in the first round of the next / viewers of this session who were not absent.',
    )
  } else {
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
  }
  card.append(measures)

  if (!points) {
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
  } else {
    // Kept for the checks that read every card the same way.
    const none = el('dd', 'N/A')
    none.dataset.stat = 'elimination-to-final'
    none.hidden = true
    card.append(none)
  }

  // Duration stays the last column (checks read it).
  card.append(
    table(
      ['Round', 'Viewers', 'Connected', 'Entered', 'Share who entered', 'Duration'],
      g.rounds.map((r) => [
        r.kind === 'final' ? 'Final' : `Round ${r.number}${r.replay ? ' · nobody entered' : ''}`,
        String(r.viewers),
        String(r.connected),
        String(r.cuts),
        formatShare(r.share),
        r.durationMs === null ? 'N/A' : `${formatSeconds(r.durationMs)}${r.early ? ' (everyone entered)' : ''}`,
      ]),
    ),
  )
  return card
}

/** Rounds per mini-game, over the sessions shown. */
function rounds(list: MiniGameRounds[]): HTMLElement[] {
  if (list.length === 0) return [el('p', 'No rounds yet.', 'stats__muted')]
  const t = table(
    ['Game', 'Rounds', 'Sessions', 'Entered', 'Median time to an entry', 'Median round', 'Replayed', 'No points'],
    list.map((r) => [
      title(r.minigame),
      String(r.rounds),
      String(r.sessions),
      `${r.entries} / ${r.connected} (${formatShare(r.share)})`,
      formatSeconds(r.medianEntryMs),
      formatSeconds(r.medianDurationMs),
      String(r.replays),
      String(r.notCounted),
    ]),
    ['minigame', 'rounds', 'sessions', 'entered', 'median-entry', 'median-round', 'replays', 'not-counted'],
  )
  for (const [i, r] of list.entries()) {
    const row = t.tBodies[0]?.rows[i]
    if (row) row.dataset.minigame = r.minigame
  }
  return [
    t,
    el(
      'p',
      'Entered: viewers who made an entry / viewers in the round who were connected when it opened or entered anyway. Replayed: Elimination rounds nobody entered. No points: Points rounds with fewer valid entries than the game needs.',
      'stats__muted text-small',
    ),
  ]
}

/** Solo, per mini-game and step. */
function solo(list: SoloGameStats[], steps: Record<string, number>): HTMLElement[] {
  if (list.length === 0) return [el('p', 'Nobody has played solo yet.', 'stats__muted')]
  const out: HTMLElement[] = []
  for (const g of list) {
    const section = el('section', undefined, 'stats__solo')
    section.dataset.minigame = g.minigame
    section.append(el('h3', `${title(g.minigame)} · ${g.players} ${g.players === 1 ? 'player' : 'players'}`))
    const total = steps[g.minigame]
    const t = table(
      ['Step', 'Started', 'Finished', 'Of those: back on a later date', 'Started the next step', 'Finished the next step'],
      g.steps.map((s) => {
        const last = total !== undefined && s.step >= total - 1
        return [
          String(s.step + 1),
          String(s.started),
          String(s.finished),
          String(s.returnedLater),
          last ? 'N/A (last step)' : String(s.startedNext),
          last ? 'N/A (last step)' : String(s.finishedNext),
        ]
      }),
      ['step', 'started', 'finished', 'returned-later', 'started-next', 'finished-next'],
    )
    section.append(t)
    out.push(section)
  }
  out.push(
    el(
      'p',
      'The last three columns count, among the players who finished the step: who used solo again on a later calendar date, who started the next step, who finished it. Dates are in the server time zone.',
      'stats__muted text-small',
    ),
  )
  return out
}

async function load(): Promise<void> {
  try {
    const res = await fetch(`/api/stats${rehearsal?.checked ? '?rehearsal=1' : ''}`, { cache: 'no-store' })
    if (res.status === 401) {
      status.textContent = 'Signed out. Reload the page to sign in again.'
      root.replaceChildren()
      return
    }
    const data = (await res.json()) as StatsData
    titles = data.titles ?? {}
    roundsRoot.replaceChildren(...rounds(data.rounds ?? []))
    soloRoot.replaceChildren(...solo(data.solo ?? [], data.steps ?? {}))
    root.replaceChildren(...data.games.map(game))
    const hidden =
      !rehearsal || data.includeRehearsal || data.rehearsalGames === 0
        ? ''
        : ` ${data.rehearsalGames} rehearsal ${data.rehearsalGames === 1 ? 'game is' : 'games are'} hidden.`
    status.textContent = `${data.games.length} ${data.games.length === 1 ? 'game' : 'games'}, ${data.events} events in the log.${hidden}`
  } catch {
    status.textContent = 'Could not read the statistics.'
  }
}

rehearsal?.addEventListener('change', () => void load())
void load()
