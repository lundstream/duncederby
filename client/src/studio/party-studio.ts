/**
 * The Party TV in the painted studio: the same phases and the same public data as the pixel stage
 * (stage/party.ts), drawn at device resolution. The foundation draws the room, the round indicator,
 * the clock, the instruction, the lock count, the standings, the lobby and the end; the game's
 * optional `studio` hook draws its own picture on the board and says what the figures do.
 *
 * This module and the art are loaded by the stage page alone, through a dynamic import.
 */
import { showsCountdown } from '@duncederby/shared/game/contract.ts'
import type { PointsView } from '@duncederby/shared/protocol.ts'
import type { StudioBoard, StudioCues, StudioHook } from '../kit/contract.ts'
import { chalk, chalkWidth, chip, fitLabel, fitSize, ordinal, STUDIO_INK } from '../kit/painted.ts'
import type { ScaleChoice } from '../profile/pixel-stage.ts'
import { CAP_AFTER_MS, type PartyView } from '../stage/party.ts'
import type { WaitingView } from '../stage/party-start.ts'
import { paintPartyLobby, paintWaiting } from './party-start-painted.ts'
import type { StudioArt } from './art.ts'
import { BOARD, DESIGN_W, type Light, Shot, type ShotState } from './shot.ts'

type Ctx = CanvasRenderingContext2D

/** The board's right column (design units), clear of both figures. */
const ASIDE = { x: 1136, w: 408, top: 142, listTop: 214, bottom: 664 } as const
const CAPTION = { x: 430, y: 828, w: 960, h: 140 } as const

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** Words broken into at most `maxLines` lines of at most `maxW`, at the largest size from `most` down to `least` that allows it. */
export function wrapToFit(ctx: Ctx, text: string, maxW: number, maxLines: number, most: number, least: number): { lines: string[]; size: number } {
  const wrapAt = (size: number): string[] => {
    const out: string[] = []
    let current = ''
    for (const word of text.split(' ')) {
      const next = current ? `${current} ${word}` : word
      if (current && chalkWidth(ctx, next, size) > maxW) {
        out.push(current)
        current = word
      } else current = next
    }
    if (current) out.push(current)
    return out
  }
  for (let size = most; size > least; size -= 1) {
    const lines = wrapAt(size)
    if (lines.length <= maxLines && lines.every((l) => chalkWidth(ctx, l, size) <= maxW)) return { lines, size }
  }
  return { lines: wrapAt(least), size: least }
}

export function boardOf(choice: Pick<ScaleChoice, 'backingWidth' | 'deviceScale'>): StudioBoard {
  const u = choice.backingWidth / DESIGN_W
  const rect = (x: number, y: number, w: number, h: number) => ({ x: Math.round(x * u), y: Math.round(y * u), w: Math.round(w * u), h: Math.round(h * u) })
  return {
    ...rect(BOARD.x, BOARD.y, BOARD.w, BOARD.h),
    cell: choice.deviceScale,
    unit: u,
    aside: rect(ASIDE.x, ASIDE.listTop, ASIDE.w, ASIDE.bottom - ASIDE.listTop),
    caption: rect(CAPTION.x, CAPTION.y, CAPTION.w, CAPTION.h),
  }
}

export class PartyStudio {
  private readonly shot: Shot
  /** The age from which the picture drawn last stands still (a reveal, the end); 0 for a picture that does not move by itself. */
  settledAtMs = 0

  constructor(art: StudioArt) {
    this.shot = new Shot(art)
  }

  /** The TV before it has a room: the host's code, or that it has expired. Nothing in it moves. */
  drawWaiting(ctx: Ctx, choice: ScaleChoice, v: WaitingView): void {
    const { backingWidth: w, backingHeight: h } = choice
    const state: ShotState = { presenter: 'smug', judge: 'unimpressed', gavel: 0, light: 'lobby' }
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    this.settledAtMs = 0
    this.shot.drawBack(ctx, w, h, state)
    this.shot.drawFront(ctx, w, h, state)
    // Last of all, so that nothing painted can ever lie over a code.
    paintWaiting(ctx, w / DESIGN_W, v, this.shot.art.logo)
  }

  /**
   * Draws the whole picture; `hook` is the round's game's, or null in the lobby and at the end.
   * Returns what the screen reader may say, or null for the stage's usual words.
   */
  draw(ctx: Ctx, choice: ScaleChoice, v: PartyView, hook: StudioHook | null, reduced: boolean): string | null {
    const w = choice.backingWidth
    const h = choice.backingHeight
    const board = boardOf(choice)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    const g = v.snap.game
    const pv = g?.points ?? null
    this.settledAtMs = v.snap.phase === 'finished' ? CAP_AFTER_MS : 0
    const at = (light: Light): ShotState => ({ presenter: 'smug', judge: 'unimpressed', gavel: 0, light })
    const frame = (light: Light, paint: () => void): null => {
      this.shot.drawBack(ctx, w, h, at(light))
      paint()
      this.shot.drawFront(ctx, w, h, at(light))
      return null
    }
    switch (v.snap.phase) {
      case 'lobby': {
        const party = v.snap.party
        if (!party) return frame('lobby', () => this.lobby(ctx, board, v))
        frame('lobby', () => undefined)
        paintPartyLobby(ctx, board.unit, party, v.snap.room, v.origin, v.qr, this.shot.art.logo)
        return null
      }
      case 'round-open':
      case 'round-closed':
        return frame(v.snap.phase === 'round-open' ? 'play' : 'closed', () => {
          if (g?.round && pv) this.round(ctx, board, v, pv, hook)
        })
      case 'revealed':
        return this.reveal(ctx, board, w, h, v, pv, hook, reduced)
      case 'finished':
        return frame('end', () => {
          if (pv) this.end(ctx, board, v, pv)
        })
      default:
        return null
    }
  }

  /**
   * A released round: the game draws its picture for the reveal's age and says what the studio does
   * meanwhile. If the game names a moment for it, the standings take the board from then on; otherwise
   * its picture stands until the organizer moves on.
   */
  private reveal(
    ctx: Ctx,
    board: StudioBoard,
    w: number,
    h: number,
    v: PartyView,
    pv: PointsView | null,
    hook: StudioHook | null,
    reduced: boolean,
  ): string | null {
    const rv = pv?.reveal
    const state: ShotState = { presenter: 'smug', judge: 'unimpressed', gavel: 0, light: 'reveal' }
    if (!rv || !hook) {
      this.shot.drawBack(ctx, w, h, state)
      this.shot.drawFront(ctx, w, h, state)
      return null
    }
    // The game draws into its own layer first: the light behind it depends on its cues.
    const layer = this.layer(w, h)
    const round = { task: rv.task, show: rv.show, rows: rv.rows, standings: pv.standings, counted: rv.counted, entries: rv.entries, minEntries: rv.minEntries }
    const cues = hook.reveal(layer, board, round, v.revealAge, reduced)
    this.settledAtMs = Math.max(cues.settledAtMs, cues.standingsAtMs ?? 0)
    const standings = cues.standingsAtMs !== null && v.revealAge >= cues.standingsAtMs
    state.light = standings ? 'board' : cues.focus ? 'focus' : 'reveal'
    this.shot.drawBack(ctx, w, h, state)
    if (standings) this.standings(ctx, board, pv)
    else ctx.drawImage(layer.canvas, 0, 0)
    this.indicator(
      ctx,
      board,
      standings ? 'STANDINGS' : (cues.indicator ?? `ROUND ${rv.number} OF ${pv.rounds}`),
      standings ? board.x + 60 * board.unit : board.aside.x,
    )
    if (cues.line) this.line(ctx, board, cues.line)
    this.shot.drawFront(ctx, w, h, { ...state, presenter: cues.presenter, judge: cues.judge, gavel: cues.gavel })
    if (standings) return `Standings: ${pv.standings.map((s) => `${ordinal(s.place)} ${s.label} ${s.total}`).join(', ')}.`
    return cues.said === null ? null : `Round ${rv.number}: ${cues.said}`
  }

  private scratch: Ctx | null = null
  /** A clear layer of the canvas's size, kept between frames. */
  private layer(w: number, h: number): Ctx {
    let c = this.scratch
    if (!c || c.canvas.width !== w || c.canvas.height !== h) {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      c = canvas.getContext('2d')
      if (!c) throw new Error('Canvas 2D is not available')
      this.scratch = c
    }
    c.clearRect(0, 0, w, h)
    return c
  }

  /** One short line on the stage floor, on the side of the one who says it. */
  private line(ctx: Ctx, board: StudioBoard, line: NonNullable<StudioCues['line']>): void {
    const c = board.caption
    const size = fitSize(ctx, `"${line.text}"`, 66 * board.unit, c.w * 0.8)
    const left = line.by === 'presenter'
    chalk(ctx, `"${line.text}"`, left ? c.x : c.x + c.w, c.y + 20 * board.unit, size, { align: left ? 'left' : 'right', color: STUDIO_INK.warm })
  }

  /** "ROUND 3 OF 7", in chalk at the top of the board. */
  private indicator(ctx: Ctx, board: StudioBoard, words: string, x: number): void {
    chalk(ctx, words, x, ASIDE.top * board.unit, 58 * board.unit, { color: STUDIO_INK.warm })
  }

  private round(ctx: Ctx, board: StudioBoard, v: PartyView, pv: PointsView, hook: StudioHook | null): void {
    const r = v.snap.game?.round
    if (!r) return
    const u = board.unit
    hook?.play(ctx, board, r.task)
    if (hook?.wide) {
      this.wideRound(ctx, board, v, pv)
      return
    }
    this.indicator(ctx, board, `ROUND ${r.number} OF ${pv.rounds}`, board.aside.x)
    const x = board.aside.x
    const words = v.game?.words
    let countAt = 520 * u
    if (r.open) {
      const secs = Math.ceil(v.timeLeft / 1000)
      if (showsCountdown(v.game?.facts)) chalk(ctx, String(secs), x - 6 * u, 196 * u, 224 * u, { color: secs <= 5 ? STUDIO_INK.danger : STUDIO_INK.chalk })
      const line = v.game?.facts.instruction ?? ''
      const one = fitSize(ctx, line, 84 * u, board.aside.w)
      if (chalkWidth(ctx, line, one) <= board.aside.w) chalk(ctx, line, x, 428 * u, one, { color: STUDIO_INK.chalk })
      else {
        // A longer instruction goes on up to three lines, the count below it.
        const { lines, size } = wrapToFit(ctx, line, board.aside.w, 3, 60 * u, 34 * u)
        lines.forEach((l, i) => chalk(ctx, l, x, 404 * u + i * size * 1.02, size, { color: STUDIO_INK.chalk }))
        countAt = Math.max(countAt, 404 * u + lines.length * size * 1.02 + 22 * u)
      }
    } else {
      const line = `${capital(words?.entries ?? 'entries')} are in`
      chalk(ctx, line, x, 428 * u, fitSize(ctx, line, 84 * u, board.aside.w), { color: STUDIO_INK.chalk })
    }
    chalk(ctx, `${v.lockedCount} of ${r.playerCount} ${words?.entered ?? 'in'}`, x, countAt, 62 * u, { color: STUDIO_INK.chalkMuted })
  }

  /**
   * A round of a game that takes the whole board: the round, the clock (if the game shows one) and the count in
   * a band along the top, the instruction (or that the entries are in) under the round.
   */
  private wideRound(ctx: Ctx, board: StudioBoard, v: PartyView, pv: PointsView): void {
    const r = v.snap.game?.round
    if (!r) return
    const u = board.unit
    const words = v.game?.words
    const left = board.x + 60 * u
    const right = board.x + board.w - 30 * u
    chalk(ctx, `ROUND ${r.number} OF ${pv.rounds}`, left, ASIDE.top * u, 58 * u, { color: STUDIO_INK.warm })
    const count = `${v.lockedCount} of ${r.playerCount} ${words?.entered ?? 'in'}`
    chalk(ctx, count, right, ASIDE.top * u, 58 * u, { align: 'right', color: STUDIO_INK.chalkMuted })
    let lineRight = right - chalkWidth(ctx, count, 58 * u) - 40 * u
    if (r.open && showsCountdown(v.game?.facts)) {
      const secs = String(Math.ceil(v.timeLeft / 1000))
      chalk(ctx, secs, right, 206 * u, 110 * u, { align: 'right', color: Math.ceil(v.timeLeft / 1000) <= 5 ? STUDIO_INK.danger : STUDIO_INK.chalk })
      lineRight = Math.min(lineRight, right - chalkWidth(ctx, secs, 110 * u) - 40 * u)
    }
    const line = r.open ? (v.game?.facts.instruction ?? '') : `${capital(words?.entries ?? 'entries')} are in`
    const { lines, size } = wrapToFit(ctx, line, Math.max(lineRight, right - 200 * u) - left, 2, 64 * u, 38 * u)
    lines.forEach((l, i) => chalk(ctx, l, left, 214 * u + i * size * 1.02, size, { color: STUDIO_INK.chalk }))
  }

  /** The totals after this round, best first. */
  private standings(ctx: Ctx, board: StudioBoard, pv: PointsView): void {
    const u = board.unit
    this.table(ctx, pv, {
      x: board.x + 60 * u,
      y: 222 * u,
      w: 900 * u,
      ...this.rowsIn(pv, 560 * u, 70 * u, 100 * u),
      winners: pv.standings.filter((s) => s.place === 1).map((s) => s.label),
    })
  }

  /** Rows that fill `h` with the names there are, between two sizes. */
  private rowsIn(pv: PointsView, h: number, least: number, most: number): { step: number; size: number } {
    const step = Math.max(least, Math.min(most, h / Math.max(1, pv.standings.length)))
    return { step, size: step }
  }

  private table(ctx: Ctx, pv: PointsView, o: { x: number; y: number; w: number; step: number; size: number; winners: readonly string[] }): void {
    const max = 8
    const list = pv.standings.length > max ? pv.standings.slice(0, max - 1) : pv.standings
    const placeW = chalkWidth(ctx, '88th', o.size)
    list.forEach((s, i) => {
      const y = o.y + o.step * i
      const color = o.winners.includes(s.label) ? STUDIO_INK.success : STUDIO_INK.chalk
      chalk(ctx, ordinal(s.place), o.x + placeW, y, o.size, { align: 'right', color: o.winners.includes(s.label) ? color : STUDIO_INK.chalkMuted })
      const tw = chalk(ctx, s.total, o.x + o.w, y, o.size, { align: 'right', color })
      const x = o.x + placeW + o.size * 0.4
      chalk(ctx, fitLabel(ctx, s.label, o.size, o.x + o.w - tw - o.size * 0.4 - x), x, y, o.size, { color })
    })
    if (pv.standings.length > max)
      chalk(ctx, `+${pv.standings.length - list.length} more`, o.x + placeW + o.size * 0.4, o.y + o.step * list.length, o.size, {
        color: STUDIO_INK.chalkMuted,
      })
  }

  /** The lobby: today's information (how to join, the code, who is in) under the logo. */
  private lobby(ctx: Ctx, board: StudioBoard, v: PartyView): void {
    const u = board.unit
    const logo = this.shot.art.logo
    const lw = 470 * u
    ctx.drawImage(logo.image, 402 * u, 138 * u, lw, (lw * logo.image.naturalHeight) / logo.image.naturalWidth)
    const cx = 1226 * u
    chalk(ctx, 'Join on your phone', cx, 140 * u, 62 * u, { align: 'center' })
    chalk(ctx, v.joinAddress, cx, 204 * u, fitSize(ctx, v.joinAddress, 84 * u, 620 * u, 40 * u), { align: 'center', color: STUDIO_INK.warm })
    chip(ctx, v.snap.room, cx, 356 * u, 124 * u, { color: STUDIO_INK.chalk, padX: 26 * u })
    const names = v.snap.names ?? []
    const bots = v.botsJoined ? ` · ${v.botsJoined} test ${v.botsJoined === 1 ? 'bot' : 'bots'}` : ''
    chalk(ctx, `${v.viewersJoined} joined${bots}`, 404 * u, 462 * u, 58 * u, { color: v.viewersJoined ? STUDIO_INK.success : STUDIO_INK.chalkMuted })
    const title = v.titles[0] ?? ''
    if (title)
      chalk(ctx, `${title} · ${v.titles.length} ${v.titles.length === 1 ? 'round' : 'rounds'}`, 1534 * u, 462 * u, 58 * u, {
        align: 'right',
        color: STUDIO_INK.chalkMuted,
      })
    const shown = names.length > 12 ? 11 : names.length
    const size = 60 * u
    const place = (i: number): [number, number] => [(404 + (i % 3) * 340) * u, (538 + Math.floor(i / 3) * 66) * u]
    names.slice(0, shown).forEach((n, i) => chalk(ctx, fitLabel(ctx, n, size, 322 * u), ...place(i), size))
    if (names.length > shown) chalk(ctx, `+${names.length - shown} more`, ...place(shown), size, { color: STUDIO_INK.chalkMuted })
  }

  /** The end: the winner first, then (as on the pixel stage) the cap, only where the format's own end label puts it. */
  private end(ctx: Ctx, board: StudioBoard, v: PartyView, pv: PointsView): void {
    const e = pv.end
    if (!e) return
    const u = board.unit
    const head = e.winners.length > 1 ? `Joint winners: ${e.winners.join(', ')}` : `${e.winners[0] ?? ''} wins`
    chalk(ctx, head, 960 * u, 136 * u, fitSize(ctx, head, 112 * u, 1120 * u, 56 * u), { align: 'center', color: STUDIO_INK.success })
    this.table(ctx, pv, { x: 392 * u, y: 262 * u, w: 700 * u, ...this.rowsIn(pv, 524 * u, 65 * u, 88 * u), winners: e.winners })
    if (v.revealAge < CAP_AFTER_MS) return
    const cx = 1310 * u
    if (e.cap) {
      const cap = this.shot.art['cap-d'].image
      const ch = 236 * u
      ctx.drawImage(cap, cx - (ch * cap.naturalWidth) / cap.naturalHeight / 2, 272 * u, (ch * cap.naturalWidth) / cap.naturalHeight, ch)
      chalk(ctx, e.cap, cx, 520 * u, fitSize(ctx, e.cap, 70 * u, 400 * u), { align: 'center', color: STUDIO_INK.danger })
      chalk(ctx, 'wears the cap', cx, 586 * u, 54 * u, { align: 'center', color: STUDIO_INK.chalkMuted })
    } else {
      chalk(ctx, e.allEqual ? 'Everyone tied' : 'Shared last place', cx, 380 * u, 60 * u, { align: 'center', color: STUDIO_INK.warm })
      chalk(ctx, 'Nobody wears the cap', cx, 448 * u, 48 * u, { align: 'center', color: STUDIO_INK.chalkMuted })
    }
  }
}
