/**
 * The stage in the Points format (the Party preset, usually on a TV): 320 x 180 like the stream
 * stage, with a wider area for the game (the right two thirds) and the standings on the left.
 *
 * - Lobby: the playlist, the join address and the room code, and who has joined, by name.
 * - A round: its number and game, the clock, how many have locked, the standings so far, and the
 *   game's picture (its progress words too, for games that have them).
 * - A reveal: the round's places and points (or how many entries there were and that the round gave
 *   no points), and the game's picture of the round.
 * - The end: the winner first (joint winners for a shared first place), then the cap on a clear last
 *   place. A shared last place draws nobody, and when everyone has the same total nobody wears it.
 */
import { showsCountdown } from '@duncederby/shared/game/contract.ts'
import type { PointsView, StageSnapshot } from '@duncederby/shared/protocol.ts'
import { drawCastFigure } from '../common/cast-draw.ts'
import type { QrMatrix } from '../common/qr.ts'
import { type Pen, fill, fitScale, label, text, textWidth } from '../common/stage-draw.ts'
import type { GameClient, Rect, RoundPicture } from '../kit/contract.ts'
import { drawSprite } from '../profile/sprites/bank.ts'
import { describeLobby } from './party-start.ts'
import { renderPartyLobby } from './party-start-pixel.ts'

const W = 320
const H = 180
const FLOOR_Y = 172
const LEFT_W = 98

/** The game's area in a Party round and reveal: wider than the stream stage's middle column. */
export const PARTY_AREA: Rect = { x: 104, y: 48, w: 210, h: 120 }

/** At the end: the winner shows first, the cap after this long. */
export const CAP_AFTER_MS = 2000

export interface PartyView {
  snap: StageSnapshot
  game: GameClient | null
  /** Titles of the playlist's games (loaded clients), in order. */
  titles: string[]
  timeLeft: number
  lockedCount: number
  viewersJoined: number
  botsJoined: number
  joinAddress: string
  revealAge: number
  /** A party opened from a TV: the public address without its scheme, and the join code once its encoder is here. */
  origin: string
  qr: QrMatrix | null
}

/** Shortens `s` to `maxW` (as `width` measures it) with a dot, keeping a label's number at the end. */
export function shorten(width: (s: string) => number, s: string, maxW: number): string {
  if (width(s) <= maxW) return s
  // A label's number ("Lurker #4", "Anna (2)") tells players apart: it stays, the words before it are shortened.
  const m = /^(.*?)( #\d+| \(\d+\))$/.exec(s)
  const head = m ? (m[1] as string) : s
  const tail = m ? (m[2] as string) : ''
  let t = head
  while (t.length > 1 && width(`${t}.${tail}`) > maxW) t = t.slice(0, -1).trimEnd()
  return `${t}.${tail}`
}

function cut(pen: Pen, s: string, maxW: number): string {
  return shorten((x) => textWidth(pen, x), s, maxW)
}

/** Rows of a label on the left and a value on the right, in the left column. */
function rows(pen: Pen, list: Array<{ left: string; right: string; color?: 'text' | 'primary' | 'text-muted' | 'success' }>, top: number, max: number): number {
  let y = top
  for (const r of list.slice(0, max)) {
    // The label gets what the value leaves, with a gap of 4.
    const room = LEFT_W - 6 - (r.right ? textWidth(pen, r.right) + 4 : 0)
    text(pen, cut(pen, r.left, room), 6, y, { color: r.color ?? 'text' })
    text(pen, r.right, LEFT_W, y, { align: 'right', color: r.color ?? 'text' })
    y += 13
  }
  if (list.length > max) text(pen, `+${list.length - max} more`, 6, y, { color: 'text-muted' })
  return y
}

export function renderParty(pen: Pen, v: PartyView): void {
  fill(pen, 0, 0, W, H, 'stage')
  fill(pen, 0, FLOOR_Y, W, H - FLOOR_Y, 'bg')
  fill(pen, 0, FLOOR_Y, W, 1, 'outline')
  const pv = v.snap.game?.points ?? null
  switch (v.snap.phase) {
    case 'lobby':
      if (v.snap.party) renderPartyLobby(pen, v.snap.party, v.snap.room, v.origin)
      else lobby(pen, v)
      break
    case 'round-open':
    case 'round-closed':
    case 'final-open':
    case 'final-closed':
      if (pv) round(pen, v, pv)
      break
    case 'revealed':
      if (pv) reveal(pen, v, pv)
      break
    case 'finished':
      if (pv) end(pen, v, pv)
      break
  }
}

function lobby(pen: Pen, v: PartyView): void {
  drawSprite(pen.ctx, 'logo-wordmark', 50 - 41, 6, pen.palette, 2)
  let y = 84
  text(pen, 'Tonight', 6, y, { color: 'text-muted' })
  y += 12
  // Each title in full, broken between words to fit the column.
  v.titles.forEach((t, i) => {
    const words = `${i + 1}. ${t}`.split(' ')
    let line = ''
    for (const w of words) {
      const next = line ? `${line} ${w}` : w
      if (line && textWidth(pen, next) > LEFT_W - 4) {
        if (y <= 160) text(pen, line, 6, y, { color: 'primary' })
        y += 11
        line = `  ${w}`
      } else line = next
    }
    if (y <= 160) text(pen, line, 6, y, { color: 'primary' })
    y += 12
  })
  const cx = 212
  text(pen, 'Join on your phone', cx, 2, { align: 'center' })
  text(pen, v.joinAddress, cx, 16, { align: 'center', scale: fitScale(pen, v.joinAddress, 200, [2, 1]), color: 'primary' })
  label(pen, v.snap.room, cx, 50, { scale: 2, fill: 'primary', ink: 'on-primary', padX: 6, padY: 4 })
  const names = v.snap.names ?? []
  text(pen, `${v.viewersJoined} joined${v.botsJoined ? ` · ${v.botsJoined} test ${v.botsJoined === 1 ? 'bot' : 'bots'}` : ''}`, cx, 84, {
    align: 'center',
    color: v.viewersJoined ? 'success' : 'text-muted',
  })
  // Who has joined, by name, in two columns.
  const col = (i: number): number => (i < 6 ? 120 : 220)
  names.slice(0, 12).forEach((n, i) => {
    text(pen, cut(pen, n, 94), col(i), 104 + (i % 6) * 12, { color: 'text' })
  })
  if (names.length > 12) text(pen, `+${names.length - 12} more`, 220, 104 + 6 * 12, { color: 'text-muted' })
}

/**
 * The game's picture of a Party reveal: every entry one by one (the round's winners marked) in a room
 * of up to 8 entries, as the stream stage does for a small round; the crowd's picture otherwise.
 */
export function partyRevealPicture(rv: NonNullable<PointsView['reveal']>, ageMs: number): RoundPicture {
  const entries = rv.rows.filter((r) => r.entry !== null)
  const few = entries.length <= 8
  return picture(rv.task, {
    show: rv.show,
    ageMs,
    others: few ? entries.map((r) => ({ entry: r.entry, advanced: r.place === 1 })) : null,
    crowd: !few,
  })
}

function picture(task: unknown, o: Partial<RoundPicture> = {}): RoundPicture {
  return { task, show: null, marks: [], others: null, stopAt: null, locked: null, winnerLabel: null, ...o }
}

function round(pen: Pen, v: PartyView, pv: PointsView): void {
  const r = v.snap.game?.round
  if (!r) return
  const w = v.game?.words
  text(pen, `Round ${r.number}`, 6, 0, { scale: 2, color: 'primary' })
  text(pen, cut(pen, `of ${pv.rounds} · ${v.game?.facts.title ?? ''}`, 200), 6, 30, { color: 'text-muted' })
  if (r.open) {
    const secs = Math.ceil(v.timeLeft / 1000)
    if (showsCountdown(v.game?.facts)) text(pen, String(secs), W - 6, 0, { scale: 2, align: 'right', color: secs <= 5 ? 'danger' : 'text' })
  } else text(pen, `${(w?.entries ?? 'entries').replace(/^./, (c) => c.toUpperCase())} are in`, W - 6, 4, { align: 'right', color: 'primary' })
  text(pen, `${v.lockedCount} of ${r.playerCount} ${w?.entered ?? 'in'}`, W - 6, 30, { align: 'right', color: 'text-muted' })
  text(pen, 'Standings', 6, 48, { color: 'text-muted' })
  rows(
    pen,
    pv.standings.map((s) => ({ left: s.label, right: s.total })),
    62,
    8,
  )
  v.game?.stagePicture(pen, PARTY_AREA, picture(r.task, { progress: r.progress }))
}

function reveal(pen: Pen, v: PartyView, pv: PointsView): void {
  const rv = pv.reveal
  if (!rv) return
  const head = rv.counted ? `Round ${rv.number}` : `${rv.entries} ${rv.entries === 1 ? 'entry' : 'entries'} · no points`
  text(pen, head, W / 2, 0, { align: 'center', scale: fitScale(pen, head, 300, [2, 1]), color: rv.counted ? 'primary' : 'accent' })
  const sub = rv.counted ? (v.game?.facts.title ?? '') : `The round needs ${rv.minEntries}.`
  text(pen, cut(pen, sub, 300), W / 2, 30, { align: 'center', color: 'text-muted' })
  rows(
    pen,
    rv.rows.map((r) => ({
      left: r.place === null ? `- ${r.label}` : `${r.place}. ${r.label}`,
      right: rv.counted ? `+${r.points}` : '',
      color: r.place === 1 && rv.counted ? 'success' : r.place === null ? 'text-muted' : 'text',
    })),
    48,
    9,
  )
  v.game?.stagePicture(pen, PARTY_AREA, partyRevealPicture(rv, v.revealAge))
}

function ordinal(n: number): string {
  const m = n % 100
  return `${n}${m >= 11 && m <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`
}

function end(pen: Pen, v: PartyView, pv: PointsView): void {
  const e = pv.end
  if (!e) return
  const head = e.winners.length > 1 ? 'Joint winners' : `${e.winners[0] ?? ''} wins`
  text(pen, head, W / 2, 0, { align: 'center', scale: fitScale(pen, head, 300, [2, 1]), color: 'primary' })
  if (e.winners.length > 1) text(pen, cut(pen, e.winners.join(', '), 300), W / 2, 30, { align: 'center', color: 'success' })
  // The standings, in the middle.
  let y = 48
  for (const s of pv.standings.slice(0, 8)) {
    const win = e.winners.includes(s.label)
    text(pen, ordinal(s.place), 132, y, { align: 'right', color: win ? 'success' : 'text-muted' })
    text(pen, cut(pen, s.label, 110), 140, y, { color: win ? 'success' : 'text' })
    text(pen, s.total, 270, y, { align: 'right', color: win ? 'success' : 'text' })
    y += 13
  }
  if (pv.standings.length > 8) text(pen, `+${pv.standings.length - 8} more`, 140, y, { color: 'text-muted' })
  drawCastFigure(pen, 'judge', 296, FLOOR_Y)
  // Then the cap: on a clear last place only.
  if (v.revealAge < CAP_AFTER_MS) return
  if (e.cap) {
    text(pen, 'The cap', 50, 52, { align: 'center', color: 'text-muted' })
    text(pen, cut(pen, e.cap, LEFT_W), 50, 66, { align: 'center', color: 'danger' })
    drawCastFigure(pen, 'chat', 50, FLOOR_Y, { cap: true })
  } else {
    const [l1, l2] = e.allEqual ? ['Everyone', 'tied'] : ['Shared', 'last place']
    text(pen, l1, 50, 62, { align: 'center', color: 'accent' })
    text(pen, l2, 50, 76, { align: 'center', color: 'accent' })
    text(pen, 'Nobody wears', 50, 96, { align: 'center', color: 'text-muted' })
    text(pen, 'the cap', 50, 110, { align: 'center', color: 'text-muted' })
  }
}

/** Words for the screen reader and the browser checks. */
export function describeParty(v: PartyView): string {
  const s = v.snap
  const pv = s.game?.points
  switch (s.phase) {
    case 'lobby':
      if (s.party) return describeLobby(s.party, v.origin, s.room)
      return `Lobby. Join at ${v.joinAddress}. Room ${s.room}. ${v.viewersJoined} joined${(s.names ?? []).length ? `: ${(s.names ?? []).join(', ')}` : ''}.`
    case 'round-open':
    case 'round-closed':
    case 'final-open':
    case 'final-closed': {
      const r = s.game?.round
      if (!r || !pv) return ''
      const state = r.open ? (showsCountdown(v.game?.facts) ? `${Math.ceil(v.timeLeft / 1000)} s left` : 'Open') : 'Closed'
      return `Round ${r.number} of ${pv.rounds}: ${v.game?.facts.title ?? ''}. ${state}. ${v.lockedCount} of ${r.playerCount} ${v.game?.words.entered ?? 'in'}.`
    }
    case 'revealed': {
      const rv = pv?.reveal
      if (!rv) return ''
      if (!rv.counted) return `Round ${rv.number}: ${rv.entries} ${rv.entries === 1 ? 'entry' : 'entries'}, no points. The round needs ${rv.minEntries}.`
      return `Round ${rv.number}: ${rv.rows.map((r) => `${r.label} ${r.place === null ? 'no entry' : `+${r.points}`}`).join(', ')}.`
    }
    case 'finished': {
      const e = pv?.end
      if (!e) return ''
      const win = e.winners.length > 1 ? `Joint winners: ${e.winners.join(', ')}.` : `${e.winners[0]} wins.`
      const cap = e.cap ? `${e.cap} wears the cap.` : e.allEqual ? 'Everyone tied. Nobody wears the cap.' : 'Shared last place. Nobody wears the cap.'
      return `${win} ${v.revealAge >= CAP_AFTER_MS ? cap : ''}`.trim()
    }
  }
}
