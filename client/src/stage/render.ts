/**
 * The stage: a 320 x 180 view loaded as a browser source in streaming software. It takes no
 * input and draws only what may be on stream: the lobby with the join address and the room code,
 * the round's game, the clock, how many have entered, whether the Host has entered (a state, never
 * what), and every reveal. Every state is readable in a 320 x 180 thumbnail.
 *
 * Layout (the Elimination format): a left column (the Host and the round), the game in the middle,
 * a right column (Chat, the clock, the Judge). The game draws its own picture in the middle area
 * (`stagePicture`) and anything at device resolution (`stageOverlay`).
 */
import { showsCountdown } from '@duncederby/shared/game/contract.ts'
import { type PublicReveal, type StageSnapshot, roundTitle, tieLine } from '@duncederby/shared/protocol.ts'
import { drawCastFigure } from '../common/cast-draw.ts'
import type { QrMatrix } from '../common/qr.ts'
import { type Pen, fill, fitScale, label, stamp, text, textWidth } from '../common/stage-draw.ts'
import type { GameClient, Mark, Rect, RoundPicture } from '../kit/contract.ts'
import type { ScaleChoice } from '../profile/pixel-stage.ts'
import { drawSprite } from '../profile/sprites/bank.ts'
import { PARTY_AREA, type PartyView, partyRevealPicture, renderParty } from './party.ts'
import { pixelQr } from './party-start-pixel.ts'
import { STAMP_LINES, privilegeSequence, privilegeStep } from './privilege.ts'

export const STAGE_W = 320
export const STAGE_H = 180
/** Feet of the figures stand on this row; the floor starts below it. */
export const FLOOR_Y = 172
// Columns: left 0..100 (the Host), right 220..320 (Chat, the Judge); the game (at most 120 px wide) between.
const LEFT_X = 50 // center of the left column
const RIGHT_X = 270 // center of the right column
const COLUMN_W = 98

/** While a round is played: the game in the middle (centred at 160, 100). */
export const ROUND_AREA: Rect = { x: 100, y: 40, w: 120, h: 120 }
/** At a reveal: the game under the headline, with room for a spread above and a tie below (centred at 160, 94). */
export const REVEAL_AREA: Rect = { x: 100, y: 38, w: 120, h: 112 }
/** The final: the same place as a reveal. */
export const FINAL_AREA: Rect = REVEAL_AREA

export interface StageView {
  snap: StageSnapshot
  /** The round's game, once its browser part is loaded. */
  game: GameClient | null
  /** Milliseconds left on the clock. */
  timeLeft: number
  /** Locked entries so far (the live counter), the Host's included. */
  lockedCount: number
  hostLocked: boolean
  viewersJoined: number
  botsJoined: number
  /** e.g. "play.example.com/BCDF" */
  joinAddress: string
  /** A party opened from a TV: the address alone, and the join code once its encoder is here. */
  origin?: string
  qr?: QrMatrix | null
  /** Titles of the playlist's games, in order (Party's lobby). */
  titles?: string[]
  /** How long the current reveal has been showing, in ms (for the privilege sequence). */
  revealAge: number
}

/**
 * While a page that came to a released result waits for the painted art: the board's place, and no word of a
 * result. The words wait for their font, so they never show in another one first.
 */
export function renderLoading(pen: Pen, words: boolean): void {
  fill(pen, 0, 0, STAGE_W, STAGE_H, 'stage')
  fill(pen, 0, FLOOR_Y, STAGE_W, STAGE_H - FLOOR_Y, 'bg')
  fill(pen, 0, FLOOR_Y, STAGE_W, 1, 'outline')
  if (words) text(pen, 'Loading the stage', STAGE_W / 2, 70, { align: 'center', scale: 2, color: 'primary' })
}

export function renderStage(pen: Pen, v: StageView): void {
  if (v.snap.format === 'points') {
    renderParty(pen, partyView(v))
    return
  }
  fill(pen, 0, 0, STAGE_W, STAGE_H, 'stage')
  fill(pen, 0, FLOOR_Y, STAGE_W, STAGE_H - FLOOR_Y, 'bg')
  fill(pen, 0, FLOOR_Y, STAGE_W, 1, 'outline')
  switch (v.snap.phase) {
    case 'lobby':
      lobby(pen, v)
      break
    case 'round-open':
    case 'final-open':
    case 'round-closed':
    case 'final-closed':
      round(pen, v)
      break
    case 'revealed':
      reveal(pen, v)
      break
    case 'finished':
      finalReveal(pen, v)
      break
  }
}

/** `str` broken between words into lines no wider than `maxW` (a word wider than that keeps a line of its own). */
function wordsIn(pen: Pen, str: string, maxW: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of str.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && textWidth(pen, next) > maxW) {
      out.push(line)
      line = word
    } else line = next
  }
  if (line) out.push(line)
  return out
}

/** "7 test bots", or null without bots. */
function botsText(bots: number): string | null {
  return bots > 0 ? `${bots} test ${bots === 1 ? 'bot' : 'bots'}` : null
}

const capitalized = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/* ---------- Lobby ---------- */

/**
 * Rows of the lobby's right column (text tops). "N joined" (2x, with a descender) and "N test bots"
 * (1x) leave at least one free row between their visible pixels (lobby.test.ts checks the boxes).
 */
export const LOBBY_ROWS = { join: 4, address: 20, codeLabel: 58, code: 76, joined: 120, bots: 155 } as const

function lobby(pen: Pen, v: StageView): void {
  drawSprite(pen.ctx, 'logo-wordmark', LEFT_X - 41, 14, pen.palette, 2)
  const facts = v.game?.facts
  if (facts) {
    text(pen, facts.title, LEFT_X, 104, { align: 'center', scale: fitScale(pen, facts.title, COLUMN_W, [1]), color: 'primary' })
    // A longer instruction is broken between words to fit the column (a short one stays one line, as before).
    let y = 122
    for (const line of wordsIn(pen, facts.instruction, COLUMN_W).slice(0, 4)) y = text(pen, line, LEFT_X, y, { align: 'center', color: 'text-muted' })
  }

  const cx = 212
  const maxW = 196
  text(pen, 'Join on your phone', cx, LOBBY_ROWS.join, { align: 'center', scale: 1 })
  const addrScale = fitScale(pen, v.joinAddress, maxW, [2, 1])
  text(pen, v.joinAddress, cx, LOBBY_ROWS.address, { align: 'center', scale: addrScale, color: 'primary' })
  text(pen, 'Room code', cx, LOBBY_ROWS.codeLabel, { align: 'center', color: 'text-muted' })
  label(pen, v.snap.room, cx, LOBBY_ROWS.code, { scale: 3, fill: 'primary', ink: 'on-primary', padX: 8, padY: 6 })
  const n = v.viewersJoined
  text(pen, `${n} joined`, cx, LOBBY_ROWS.joined, { align: 'center', scale: 2, color: n > 0 ? 'success' : 'text-muted' })
  const bots = botsText(v.botsJoined)
  if (bots) text(pen, bots, cx, LOBBY_ROWS.bots, { align: 'center', color: 'accent' })
}

/* ---------- A round (open or closed) ---------- */

function picture(task: unknown, o: Partial<RoundPicture> = {}): RoundPicture {
  return { task, show: null, marks: [], others: null, stopAt: null, locked: null, winnerLabel: null, ...o }
}

function round(pen: Pen, v: StageView): void {
  const g = v.snap.game
  const r = g?.round
  if (!g || !r) return
  const final = r.kind === 'final'
  const w = v.game?.words

  // Title and what is at stake.
  text(pen, roundTitle(r), 6, 2, { scale: 2, color: 'primary' })
  const sub = final ? 'Host vs Challenger' : r.replay ? (w?.replayShort ?? 'New round') : `${r.places} advance`
  text(pen, sub, 6, 38, { color: 'text' })

  // The game's task. Nothing about where the Host aims is ever on stream.
  v.game?.stagePicture(pen, ROUND_AREA, picture(r.task, { progress: r.progress }))

  // The clock, or that the entries are in.
  if (r.open) {
    const secs = Math.ceil(v.timeLeft / 1000)
    if (showsCountdown(v.game?.facts)) text(pen, String(secs), STAGE_W - 8, 0, { scale: 3, align: 'right', color: secs <= 5 ? 'danger' : 'text' })
  } else {
    text(pen, `${capitalized(w?.entries ?? 'entries')} are in`, STAGE_W - 6, 6, { align: 'right', color: 'primary' })
    text(pen, 'Reveal next', STAGE_W - 6, 24, { align: 'right', color: 'text-muted' })
  }

  // Whether the Host has entered, as a state only.
  text(pen, 'Host', LEFT_X, 88, { align: 'center', color: 'primary' })
  const hostLine = v.hostLocked ? (w?.locked ?? 'Locked') : r.open ? (w?.playing ?? 'Playing') : (w?.none ?? 'No entry')
  text(pen, hostLine, LEFT_X, 104, { align: 'center', color: v.hostLocked ? 'success' : r.open ? 'text' : 'danger' })
  drawCastFigure(pen, 'host', LEFT_X, FLOOR_Y)

  const chatLocked = Math.max(0, v.lockedCount - (v.hostLocked ? 1 : 0))
  if (final) {
    text(pen, 'Challenger', RIGHT_X, 88, { align: 'center', color: 'secondary' })
    const done = chatLocked > 0
    text(pen, done ? (w?.locked ?? 'Locked') : r.open ? (w?.playing ?? 'Playing') : (w?.none ?? 'No entry'), RIGHT_X, 104, {
      align: 'center',
      color: done ? 'success' : r.open ? 'text' : 'danger',
    })
    drawCastFigure(pen, 'chat', RIGHT_X, FLOOR_Y)
  } else {
    text(pen, 'Chat', RIGHT_X, 92, { align: 'center', color: 'secondary' })
    const count = `${chatLocked} / ${r.playerCount - 1}`
    text(pen, count, RIGHT_X, 110, { align: 'center', scale: fitScale(pen, count, 88, [2, 1]) })
    text(pen, w?.entered ?? 'in', RIGHT_X, 144, { align: 'center', color: 'text-muted' })
    const bots = botsText(g.bots)
    if (bots) text(pen, bots, RIGHT_X, 158, { align: 'center', color: 'accent' })
  }
}

/* ---------- Reveal of a qualifying round ---------- */

/** In a reveal the Host stands at the left edge. */
const REVEAL_HOST_X = 22
/** The tie lines sit a little right of center. */
const TIE_X = 164

/** The privilege stamp's top row; drawing at device resolution stops above it once it shows. */
export const STAMP_TOP = 124

/** The game's picture of a qualifying reveal: every line in small rounds, the Host raised, the last in during a save. */
export function revealPicture(rv: PublicReveal, game: GameClient | null, revealAge: number): RoundPicture {
  const seq = privilegeSequence(rv, game)
  const step = privilegeStep(revealAge)
  const marks: Mark[] = []
  if (seq && rv.lastAdvancing && step >= 2 && !rv.lines) marks.push({ entry: rv.lastAdvancing, color: 'success', label: seq.lastIn.label })
  if (rv.host) marks.push({ entry: rv.host, color: 'primary', label: 'Host', raise: rv.lines ? 6 : 0 })
  return {
    task: rv.task,
    show: rv.show,
    marks,
    others: rv.lines,
    crowd: rv.lines === null,
    ageMs: revealAge,
    stopAt: seq && step >= 3 ? STAMP_TOP - 1 : null,
    locked: null,
    winnerLabel: !rv.tie && rv.lines && rv.next === 'final' ? 'Challenger' : null,
  }
}

function reveal(pen: Pen, v: StageView): void {
  const rv = v.snap.game?.reveal
  if (!rv) return
  const w = v.game?.words
  text(pen, roundTitle({ kind: 'qualifying', number: rv.number }), LEFT_X, 28, { align: 'center', color: 'text-muted' })
  const headline = rv.replay ? (w?.replay ?? 'Not enough entries · new round') : rv.next === 'final' ? 'Challenger found' : `${rv.advancing} advance`
  text(pen, headline, 160, 0, { align: 'center', scale: fitScale(pen, headline, 300, [2, 1]), color: 'primary' })

  const below = v.game ? v.game.stagePicture(pen, REVEAL_AREA, revealPicture(rv, v.game, v.revealAge)) : REVEAL_AREA.y + REVEAL_AREA.h
  drawCastFigure(pen, 'host', REVEAL_HOST_X, FLOOR_Y)
  drawCastFigure(pen, 'judge', RIGHT_X, FLOOR_Y)

  const seq = privilegeSequence(rv, v.game)
  if (seq) {
    savedReveal(pen, v, rv)
    return
  }

  hostResult(pen, v, 'Host', rv.host, 46)
  text(pen, 'Chat', RIGHT_X, 46, { align: 'center', color: 'secondary' })
  if (rv.replay) {
    text(pen, 'Nobody is out', RIGHT_X, 64, { align: 'center' })
    return
  }
  text(pen, `${rv.eliminated} out`, RIGHT_X, 64, { align: 'center' })
  let y = 82
  if (rv.missedCount > 0) {
    text(pen, `${rv.missedCount} missed`, RIGHT_X, y, { align: 'center', color: 'text-muted' })
    y += 18
  }
  const best = v.game?.entryShort(rv.best) ?? ''
  text(pen, `Best ${best}`, RIGHT_X, y, { align: 'center', color: 'text-muted' })

  // Below the game's picture: the tie at the line, if there was one.
  if (rv.tie) {
    const [count, method] = tieLine(rv.tie).split(' · ')
    text(pen, count ?? '', TIE_X, below, { align: 'center', color: 'accent' })
    text(pen, method ?? '', TIE_X, below + 14, { align: 'center', color: 'accent' })
  }
}

/**
 * The privilege reveal, in sequence: the Host's entry over the Host, then the last advancing viewer's
 * entry over the Judge, then the stamp across the bottom, then (first save only) what it changes.
 */
function savedReveal(pen: Pen, v: StageView, rv: PublicReveal): void {
  const seq = privilegeSequence(rv, v.game)
  if (!seq) return
  const step = privilegeStep(v.revealAge)

  // Step 1: the Host.
  text(pen, seq.host.label, LEFT_X, 46, { align: 'center', color: 'primary' })
  if (seq.host.missed) {
    // "Missed the cut": the first word large, the rest under it.
    const [first = '', ...rest] = seq.host.value.split(' ')
    text(pen, first, LEFT_X, 64, { align: 'center', scale: 2, color: 'danger' })
    text(pen, rest.join(' '), LEFT_X, 100, { align: 'center', color: 'danger' })
  } else {
    text(pen, seq.host.value, LEFT_X, 64, { align: 'center', scale: fitScale(pen, seq.host.value, COLUMN_W, [2, 1]), color: 'text' })
  }

  // Step 2: the last viewer who advanced (the Challenger, in the round that decides it).
  if (step >= 2) {
    const name = seq.lastIn.label
    text(pen, name, RIGHT_X, 46, { align: 'center', color: 'success' })
    text(pen, seq.lastIn.value, RIGHT_X, 64, { align: 'center', scale: fitScale(pen, seq.lastIn.value, COLUMN_W, [2, 1]), color: 'text' })
    const tie = rv.tie ? (rv.tie.method === 'random-draw' ? 'Tie: random draw' : 'Tie: earlier rounds') : `${rv.eliminated} out`
    text(pen, tie, RIGHT_X, 100, { align: 'center', color: rv.tie ? 'accent' : 'text-muted' })
  }

  // Step 3: the stamp, between the figures, under the game.
  if (step >= 3) stamp(pen, STAMP_LINES, 160, STAMP_TOP)

  // Step 4, first save only: what the save changes, on a caption band across the bottom.
  if (step >= 4 && seq.note) caption(pen, seq.note, 'accent')
}

/** The caption band across the bottom of the stage, in front of the figures' feet. */
const CAPTION_TOP = 162

/** One line on the caption band: what a save changes, or why the final went as it did. */
function caption(pen: Pen, line: string, color: 'accent' | 'text'): void {
  fill(pen, 0, CAPTION_TOP - 1, STAGE_W, 1, 'outline')
  fill(pen, 0, CAPTION_TOP, STAGE_W, STAGE_H - CAPTION_TOP, 'bg')
  text(pen, line, 160, CAPTION_TOP - 1, { align: 'center', color, halo: null })
}

/** "Host" and the entry's first line, centered over the left column. */
function hostResult(pen: Pen, v: StageView, name: string, entry: unknown | null, top: number): void {
  text(pen, name, LEFT_X, top, { align: 'center', color: 'primary' })
  const s = v.game?.entryLines(entry)[0] ?? ''
  text(pen, s, LEFT_X, top + 18, { align: 'center', scale: fitScale(pen, s, COLUMN_W, [2, 1]), color: entry ? 'text' : 'danger' })
}

/* ---------- The final ---------- */

const FINAL_TEXT: Record<string, string> = {
  host: 'Host wins',
  challenger: 'Challenger wins',
  shared: 'Shared win',
}

/** Why the final went as it did; `closer` is the game's word ("Closer to 50/50"). */
export function reasonText(reason: string, game: Pick<GameClient, 'words'> | null): string {
  switch (reason) {
    case 'closer':
      return game?.words.closer ?? 'Better entry'
    case 'tie-after-privilege':
      return 'Exact tie · the Host was saved before'
    case 'tie':
      return 'Exact tie'
    case 'both-missed':
      return 'Both missed'
    case 'host-missed':
      return 'The Host missed'
    case 'challenger-missed':
      return 'The Challenger missed'
    default:
      return ''
  }
}

const CHALLENGER_X = 294
const JUDGE_FINAL_X = 246

/**
 * The final's two columns in the same form: each side's lines from the game (for example a split,
 * then "Off by N px" under it, and "Almost 50/50" only as a third line), so the two compare.
 */
export function finalColumns(
  f: { host: unknown | null; challenger: unknown | null },
  game: Pick<GameClient, 'entryLines'> | null,
): { host: string[]; challenger: string[] } {
  return { host: game?.entryLines(f.host) ?? [], challenger: game?.entryLines(f.challenger) ?? [] }
}

export function finalPicture(f: NonNullable<NonNullable<StageSnapshot['game']>['final']>, ageMs = Number.POSITIVE_INFINITY): RoundPicture {
  const marks: Mark[] = []
  if (f.challenger) marks.push({ entry: f.challenger, color: 'secondary', label: 'Challenger' })
  if (f.host) marks.push({ entry: f.host, color: 'primary', label: 'Host', raise: 6 })
  return { task: f.task, show: f.show, marks, others: null, stopAt: null, locked: null, winnerLabel: null, ageMs }
}

function column(pen: Pen, x: number, lines: string[], missed: boolean): void {
  lines.forEach((l, i) => {
    if (i === 0) text(pen, l, x, 64, { align: 'center', scale: fitScale(pen, l, COLUMN_W, [2, 1]), color: missed ? 'danger' : 'text' })
    else text(pen, l, x, 82 + i * 14, { align: 'center', color: i === 1 ? 'text' : 'accent' })
  })
}

function finalReveal(pen: Pen, v: StageView): void {
  const f = v.snap.game?.final
  if (!f) return
  text(pen, 'Final', LEFT_X, 28, { align: 'center', color: 'text-muted' })
  const result = FINAL_TEXT[f.winner] ?? ''
  text(pen, result, 160, 0, { align: 'center', scale: fitScale(pen, result, 300, [2, 1]), color: f.winner === 'shared' ? 'accent' : 'primary' })

  v.game?.stagePicture(pen, FINAL_AREA, finalPicture(f, v.revealAge))
  const cols = finalColumns(f, v.game)

  text(pen, 'Host', LEFT_X, 46, { align: 'center', color: 'primary' })
  column(pen, LEFT_X, cols.host, !f.host)
  drawCastFigure(pen, 'host', LEFT_X, FLOOR_Y, { cap: f.capOn === 'host' })

  text(pen, 'Challenger', RIGHT_X, 46, { align: 'center', color: 'secondary' })
  column(pen, RIGHT_X, cols.challenger, !f.challenger)
  drawCastFigure(pen, 'judge', JUDGE_FINAL_X, FLOOR_Y)
  drawCastFigure(pen, 'chat', CHALLENGER_X, FLOOR_Y, { cap: f.capOn === 'challenger' })
  // Why: on the caption band across the bottom, in front of the figures, so it is never covered.
  caption(pen, reasonText(f.reason, v.game), 'text')
}

/* ---------- Device-resolution overlay: the game's lines (reveals only) ---------- */

export function stageOverlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, v: StageView, palette: Pen['palette']): void {
  if (v.snap.format === 'points') {
    partyOverlay(ctx, choice, v, palette)
    return
  }
  const s = v.snap
  const game = v.game
  if (!game?.stageOverlay) return
  if (s.phase === 'revealed') {
    const rv = s.game?.reveal
    if (!rv || rv.replay) return
    game.stageOverlay(ctx, choice, REVEAL_AREA, revealPicture(rv, game, v.revealAge), palette)
    return
  }
  if (s.phase === 'finished') {
    const f = s.game?.final
    if (f) game.stageOverlay(ctx, choice, FINAL_AREA, finalPicture(f, v.revealAge), palette)
  }
}

/* ---------- The Points format (Party) ---------- */

/** The Party stage's view of the stage view. */
export function partyView(v: StageView): PartyView {
  return {
    snap: v.snap,
    game: v.game,
    titles: v.titles ?? [],
    timeLeft: v.timeLeft,
    lockedCount: v.lockedCount,
    viewersJoined: v.viewersJoined,
    botsJoined: v.botsJoined,
    joinAddress: v.joinAddress,
    revealAge: v.revealAge,
    origin: v.origin ?? '',
    qr: v.qr ?? null,
  }
}

/** The game's lines at device resolution in a Party reveal (a spread of cuts, for example). */
function partyOverlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, v: StageView, palette: Pen['palette']): void {
  if (v.snap.phase === 'lobby' && v.snap.party) pixelQr(ctx, choice, v.qr ?? null, 'join')
  const rv = v.snap.game?.points?.reveal
  if (v.snap.phase !== 'revealed' || !rv || !v.game?.stageOverlay) return
  v.game.stageOverlay(ctx, choice, PARTY_AREA, partyRevealPicture(rv, v.revealAge), palette)
}
