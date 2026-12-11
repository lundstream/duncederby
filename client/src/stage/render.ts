/**
 * The stage: a 320 x 180 view loaded as a browser source in streaming software. It takes no
 * input and draws only what may be on stream: the lobby with the join address and the room code,
 * the cake, the clock, how many have cut, whether the Host has cut (a state, never where), and
 * every reveal. Every state is readable in a 320 x 180 thumbnail.
 *
 * Layout: a left column (the Host and the round), the cake in the middle, a right column (Chat, the
 * clock, the Judge). Lines that mark column boundaries (cuts) are drawn by `stageOverlay` at device
 * resolution after the virtual frame is scaled.
 */
import { type CutView, type PublicReveal, type StageSnapshot, roundTitle, tieLine } from '@duncederby/shared/protocol.ts'
import { resolveColor } from '@duncederby/shared/profile/palettes.ts'
import { drawCastFigure } from '../common/cast-draw.ts'
import { preparedCake } from '../common/cakes.ts'
import { type Pen, arrow, boundaryMark, fill, fitScale, label, splitShort, splitText, stamp, text } from '../common/stage-draw.ts'
import { type PreparedCake, type StageLayout, drawPlate } from '../half-baked/scene.ts'
import type { ScaleChoice } from '../profile/pixel-stage.ts'
import { drawGrid, drawSprite } from '../profile/sprites/bank.ts'
import { STAMP_LINES, privilegeSequence, privilegeStep } from './privilege.ts'

export const STAGE_W = 320
export const STAGE_H = 180
/** Feet of the figures stand on this row; the floor starts below it. */
export const FLOOR_Y = 172
// Columns: left 0..100 (the Host), right 220..320 (Chat, the Judge); the cake (at most 112 px wide) between.
const LEFT_X = 50 // center of the left column
const RIGHT_X = 270 // center of the right column
const COLUMN_W = 98

/** While cutting: the cake on its plate in the middle. */
export const ROUND_LAYOUT: StageLayout = { width: STAGE_W, height: STAGE_H, cakeCenter: { x: 160, y: 100 }, pivot: { x: 160, y: 200 } }
/** At a reveal: the cake alone, under the headline, with room for the spread above and the tie below. */
export const REVEAL_LAYOUT: StageLayout = { width: STAGE_W, height: STAGE_H, cakeCenter: { x: 160, y: 94 }, pivot: { x: 160, y: 200 } }
/** The final's cake: in the middle, under the result, with the reason below it. */
export const FINAL_LAYOUT: StageLayout = { width: STAGE_W, height: STAGE_H, cakeCenter: { x: 160, y: 94 }, pivot: { x: 160, y: 200 } }

export interface StageView {
  snap: StageSnapshot
  /** Milliseconds left on the clock. */
  timeLeft: number
  /** Confirmed cuts so far (the live counter), the Host's included. */
  cutCount: number
  hostCut: boolean
  viewersJoined: number
  botsJoined: number
  /** e.g. "play.example.com/BCDF" */
  joinAddress: string
  /** How long the current reveal has been showing, in ms (for the privilege sequence). */
  revealAge: number
}

export function renderStage(pen: Pen, v: StageView): void {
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

/** "7 test bots", or null without bots. */
function botsText(bots: number): string | null {
  return bots > 0 ? `${bots} test ${bots === 1 ? 'bot' : 'bots'}` : null
}

/* ---------- Lobby ---------- */

function lobby(pen: Pen, v: StageView): void {
  drawSprite(pen.ctx, 'logo-wordmark', LEFT_X - 41, 14, pen.palette, 2)
  text(pen, 'Half Baked', LEFT_X, 104, { align: 'center', color: 'primary' })
  text(pen, 'Cut it 50/50', LEFT_X, 122, { align: 'center', color: 'text-muted' })

  const cx = 212
  const maxW = 196
  text(pen, 'Join on your phone', cx, 6, { align: 'center', scale: 1 })
  const addrScale = fitScale(pen, v.joinAddress, maxW, [2, 1])
  text(pen, v.joinAddress, cx, 26, { align: 'center', scale: addrScale, color: 'primary' })
  text(pen, 'Room code', cx, 66, { align: 'center', color: 'text-muted' })
  label(pen, v.snap.room, cx, 86, { scale: 3, fill: 'primary', ink: 'on-primary', padX: 8, padY: 6 })
  const n = v.viewersJoined
  text(pen, `${n} joined`, cx, 132, { align: 'center', scale: 2, color: n > 0 ? 'success' : 'text-muted' })
  const bots = botsText(v.botsJoined)
  if (bots) text(pen, bots, cx, 160, { align: 'center', color: 'accent' })
}

/* ---------- A round (open or closed) ---------- */

function round(pen: Pen, v: StageView): void {
  const g = v.snap.game
  const r = g?.round
  if (!g || !r) return
  const p = preparedCake(r.cakeSeed, ROUND_LAYOUT)
  const final = r.kind === 'final'

  // Title and what is at stake.
  text(pen, roundTitle(r), 6, 2, { scale: 2, color: 'primary' })
  const sub = final ? 'Host vs Challenger' : r.replay ? 'New cake' : `${r.places} advance`
  text(pen, sub, 6, 38, { color: 'text' })

  // The cake on its plate. No knife and no line: where the Host aims is never on stream.
  drawPlate(pen.ctx, p, pen.palette, true)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)

  // The clock, or that the cuts are in.
  if (r.open) {
    const secs = Math.ceil(v.timeLeft / 1000)
    text(pen, String(secs), STAGE_W - 8, 0, { scale: 3, align: 'right', color: secs <= 5 ? 'danger' : 'text' })
  } else {
    text(pen, 'Cuts are in', STAGE_W - 6, 6, { align: 'right', color: 'primary' })
    text(pen, 'Reveal next', STAGE_W - 6, 24, { align: 'right', color: 'text-muted' })
  }

  // Whether the Host has cut, as a state only.
  text(pen, 'Host', LEFT_X, 88, { align: 'center', color: 'primary' })
  const hostLine = v.hostCut ? 'Cut locked' : r.open ? 'Cutting' : 'No cut'
  text(pen, hostLine, LEFT_X, 104, { align: 'center', color: v.hostCut ? 'success' : r.open ? 'text' : 'danger' })
  drawCastFigure(pen, 'host', LEFT_X, FLOOR_Y)

  const chatCut = Math.max(0, v.cutCount - (v.hostCut ? 1 : 0))
  if (final) {
    text(pen, 'Challenger', RIGHT_X, 88, { align: 'center', color: 'secondary' })
    const done = chatCut > 0
    text(pen, done ? 'Cut locked' : r.open ? 'Cutting' : 'No cut', RIGHT_X, 104, {
      align: 'center',
      color: done ? 'success' : r.open ? 'text' : 'danger',
    })
    drawCastFigure(pen, 'chat', RIGHT_X, FLOOR_Y)
  } else {
    text(pen, 'Chat', RIGHT_X, 92, { align: 'center', color: 'secondary' })
    const count = `${chatCut} / ${r.playerCount - 1}`
    text(pen, count, RIGHT_X, 110, { align: 'center', scale: fitScale(pen, count, 88, [2, 1]) })
    text(pen, 'cut', RIGHT_X, 144, { align: 'center', color: 'text-muted' })
    const bots = botsText(g.bots)
    if (bots) text(pen, bots, RIGHT_X, 158, { align: 'center', color: 'accent' })
  }
}

/* ---------- Reveal of a qualifying round ---------- */

/** In a reveal the Host stands at the left edge. */
const REVEAL_HOST_X = 22
/** The tie lines sit a little right of center. */
const TIE_X = 164

function reveal(pen: Pen, v: StageView): void {
  const rv = v.snap.game?.reveal
  if (!rv) return
  text(pen, roundTitle({ kind: 'qualifying', number: rv.number }), LEFT_X, 28, { align: 'center', color: 'text-muted' })
  const headline = rv.replay ? 'Nobody cut · new cake' : rv.next === 'final' ? 'Challenger found' : `${rv.advancing} advance`
  text(pen, headline, 160, 0, { align: 'center', scale: fitScale(pen, headline, 300, [2, 1]), color: 'primary' })

  const p = preparedCake(rv.cakeSeed, REVEAL_LAYOUT)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  if (rv.lines) for (const l of rv.lines) arrow(pen, p.origin.x + l.position, p.origin.y - 4, l.advanced ? 'success' : 'secondary')
  if (rv.host) arrow(pen, p.origin.x + rv.host.position, p.origin.y - (rv.lines ? 10 : 4), 'primary')
  drawCastFigure(pen, 'host', REVEAL_HOST_X, FLOOR_Y)
  drawCastFigure(pen, 'judge', RIGHT_X, FLOOR_Y)

  const seq = privilegeSequence(rv)
  if (seq) {
    savedReveal(pen, v, rv)
    return
  }

  hostResult(pen, 'Host', rv.host, 46)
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
  text(pen, `Best ${splitShort(rv.best)}`, RIGHT_X, y, { align: 'center', color: 'text-muted' })

  // Below the cake: the tie at the line if there was one, otherwise in the round that decides it,
  // a label on the Challenger's line.
  const below = p.origin.y + p.cake.height + 6
  if (rv.tie) {
    const [count, method] = tieLine(rv.tie).split(' · ')
    text(pen, count ?? '', TIE_X, below, { align: 'center', color: 'accent' })
    text(pen, method ?? '', TIE_X, below + 14, { align: 'center', color: 'accent' })
  } else if (rv.lines && rv.next === 'final') {
    const ch = rv.lines.find((l) => l.advanced)
    if (ch) label(pen, 'Challenger', p.origin.x + ch.position, below, { fill: 'success', ink: 'on-success' })
  }
}

/**
 * The privilege reveal, in sequence: the Host's cut over the Host, then the last advancing viewer's
 * cut over the Judge, then the stamp across the bottom, then (first save only) what it changes.
 */
function savedReveal(pen: Pen, v: StageView, rv: PublicReveal): void {
  const seq = privilegeSequence(rv)
  if (!seq) return
  const step = privilegeStep(v.revealAge)

  // Step 1: the Host.
  text(pen, seq.host.label, LEFT_X, 46, { align: 'center', color: 'primary' })
  if (seq.host.missed) {
    text(pen, 'Missed', LEFT_X, 64, { align: 'center', scale: 2, color: 'danger' })
    text(pen, 'the cut', LEFT_X, 100, { align: 'center', color: 'danger' })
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

  // Step 3: the stamp, between the figures, under the cake.
  if (step >= 3) stamp(pen, STAMP_LINES, 160, STAMP_TOP)

  // Step 4, first save only: what the save changes, on a caption band across the bottom.
  if (step >= 4 && seq.note) caption(pen, seq.note, 'accent')
}

/** The privilege stamp's top row; cut lines stop above it once it shows. */
export const STAMP_TOP = 124
/** The caption band across the bottom of the stage, in front of the figures' feet. */
const CAPTION_TOP = 162

/** One line on the caption band: what a save changes, or why the final went as it did. */
function caption(pen: Pen, line: string, color: 'accent' | 'text'): void {
  fill(pen, 0, CAPTION_TOP - 1, STAGE_W, 1, 'outline')
  fill(pen, 0, CAPTION_TOP, STAGE_W, STAGE_H - CAPTION_TOP, 'bg')
  text(pen, line, 160, CAPTION_TOP - 1, { align: 'center', color, halo: null })
}

/** "Host" and a split, centered over the left column. */
function hostResult(pen: Pen, name: string, cut: CutView | null, top: number): void {
  text(pen, name, LEFT_X, top, { align: 'center', color: 'primary' })
  const s = splitText(cut)
  text(pen, s, LEFT_X, top + 18, { align: 'center', scale: fitScale(pen, s, COLUMN_W, [2, 1]), color: cut ? 'text' : 'danger' })
}

/* ---------- The final ---------- */

const FINAL_TEXT: Record<string, string> = {
  host: 'Host wins',
  challenger: 'Challenger wins',
  shared: 'Shared win',
}

export const REASON_TEXT: Record<string, string> = {
  closer: 'Closer to 50/50',
  'tie-after-privilege': 'Exact tie · the Host was saved before',
  tie: 'Exact tie',
  'both-missed': 'Both missed',
  'host-missed': 'The Host missed',
  'challenger-missed': 'The Challenger missed',
}

const CHALLENGER_X = 294
const JUDGE_FINAL_X = 246

function finalReveal(pen: Pen, v: StageView): void {
  const f = v.snap.game?.final
  if (!f) return
  text(pen, 'Final', LEFT_X, 28, { align: 'center', color: 'text-muted' })
  const result = FINAL_TEXT[f.winner] ?? ''
  text(pen, result, 160, 0, { align: 'center', scale: fitScale(pen, result, 300, [2, 1]), color: f.winner === 'shared' ? 'accent' : 'primary' })

  const p = preparedCake(f.cakeSeed, FINAL_LAYOUT)
  drawGrid(pen.ctx, p.cakeGrid, p.origin.x, p.origin.y, pen.palette)
  if (f.challenger) arrow(pen, p.origin.x + f.challenger.position, p.origin.y - 4, 'secondary')
  if (f.host) arrow(pen, p.origin.x + f.host.position, p.origin.y - (f.challenger && Math.abs(f.challenger.position - f.host.position) < 7 ? 10 : 4), 'primary')

  hostResult(pen, 'Host', f.host, 46)
  drawCastFigure(pen, 'host', LEFT_X, FLOOR_Y, { cap: f.capOn === 'host' })

  text(pen, 'Challenger', RIGHT_X, 46, { align: 'center', color: 'secondary' })
  const cs = splitText(f.challenger)
  text(pen, cs, RIGHT_X, 64, { align: 'center', scale: fitScale(pen, cs, COLUMN_W, [2, 1]), color: f.challenger ? 'text' : 'danger' })
  drawCastFigure(pen, 'judge', JUDGE_FINAL_X, FLOOR_Y)
  drawCastFigure(pen, 'chat', CHALLENGER_X, FLOOR_Y, { cap: f.capOn === 'challenger' })
  // Why: on the caption band across the bottom, in front of the figures, so it is never covered.
  caption(pen, REASON_TEXT[f.reason] ?? '', 'text')
}

/* ---------- Device-resolution overlay: cut lines (reveals only) ---------- */

export function stageOverlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, v: StageView, palette: Pen['palette']): void {
  const k = choice.deviceScale
  const s = v.snap
  if (s.phase === 'revealed') {
    const rv = s.game?.reveal
    if (!rv || rv.replay) return
    const p = preparedCake(rv.cakeSeed, REVEAL_LAYOUT)
    const top = p.origin.y - 3
    // Once the privilege stamp shows, the lines stop above it.
    const stamped = privilegeSequence(rv) !== null && privilegeStep(v.revealAge) >= 3
    const bottom = Math.min(p.origin.y + p.cake.height + 3, stamped ? STAMP_TOP - 1 : STAGE_H)
    if (rv.lines) {
      for (const l of rv.lines) if (!l.advanced) boundaryMark(ctx, palette, p.origin.x + l.position, top, bottom, k, 'secondary')
      for (const l of rv.lines) if (l.advanced) boundaryMark(ctx, palette, p.origin.x + l.position, top, bottom, k, 'success', 2)
    } else {
      spreadBars(ctx, palette, p, rv.spread, k)
      if (privilegeSequence(rv) && rv.lastAdvancing && privilegeStep(v.revealAge) >= 2) {
        boundaryMark(ctx, palette, p.origin.x + rv.lastAdvancing.position, top, bottom, k, 'success', 2)
      }
    }
    if (rv.host) boundaryMark(ctx, palette, p.origin.x + rv.host.position, top - 6, bottom, k, 'primary', 2)
    return
  }
  if (s.phase === 'finished') {
    const f = s.game?.final
    if (!f) return
    const p = preparedCake(f.cakeSeed, FINAL_LAYOUT)
    const top = p.origin.y - 3
    const bottom = p.origin.y + p.cake.height + 3
    if (f.challenger) boundaryMark(ctx, palette, p.origin.x + f.challenger.position, top, bottom, k, 'secondary', 2)
    if (f.host) boundaryMark(ctx, palette, p.origin.x + f.host.position, top, bottom, k, 'primary', 2)
  }
}

/** How Chat's cuts are spread: one bar per column boundary above the cake, centered on it. */
function spreadBars(ctx: CanvasRenderingContext2D, palette: Pen['palette'], p: PreparedCake, spread: readonly number[], k: number): void {
  const max = Math.max(1, ...spread)
  const baseY = p.origin.y - 6
  // As tall as 22 px, but never into the headline (2x text, 36 px).
  const tallest = Math.max(6, Math.min(22, baseY - 38))
  ctx.fillStyle = resolveColor(palette, 'secondary')
  spread.forEach((count, position) => {
    if (!count) return
    const h = Math.max(1, Math.round((count / max) * tallest))
    const x = Math.round((p.origin.x + position - 0.5) * k)
    ctx.fillRect(x, (baseY - h) * k, k, h * k)
  })
  ctx.fillStyle = resolveColor(palette, 'outline')
  ctx.fillRect((p.origin.x - 1) * k, baseY * k, (p.cake.width + 2) * k, k)
}
