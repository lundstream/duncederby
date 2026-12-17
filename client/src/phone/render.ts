/**
 * The phone stage: 180 x 320, portrait, touch first. The headline (the largest text, 2x) says what
 * to do or what just happened; everything else is 1x. The clock is a bar, not a number, so it never
 * competes with the headline. The game draws its picture (the task while watching, the outcome
 * after the reveal) in the area under the headline.
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { type Pen, fill, stamp, text, textWidth } from '../common/stage-draw.ts'
import { showsCountdown } from '@duncederby/shared/game/contract.ts'
import type { GameClient, Rect, RoundPicture } from '../kit/contract.ts'
import type { ScaleChoice } from '../profile/pixel-stage.ts'
import { drawSprite, sprite } from '../profile/sprites/bank.ts'
import type { PhoneScreen } from './view.ts'

export const PHONE_W = 180
export const PHONE_H = 320
const CX = PHONE_W / 2
const HEAD_LINE = 36 // 2x line height of Jersey 10

/** Watching a round: the game's picture of the task, centred at (90, 150). */
export const TASK_AREA: Rect = { x: 0, y: 90, w: 180, h: 120 }
/** A settled reveal: the game's picture of the outcome, centred at (90, 128), the result lines below it. */
export const RESULT_AREA: Rect = { x: 0, y: 76, w: 180, h: 104 }

export interface PhoneDraw {
  screen: PhoneScreen
  /** The game of the round, once its browser part is loaded. */
  game: GameClient | null
  /** The game's picture for the `task` and `result` scenes. */
  picture: RoundPicture | null
  timeLeft: number
  duration: number
}

export function renderPhone(pen: Pen, d: PhoneDraw): void {
  fill(pen, 0, 0, PHONE_W, PHONE_H, 'stage')
  const s = d.screen
  let y = 4
  for (const line of s.headline) {
    // A name can be too wide for the large letters.
    text(pen, line, CX, y, { align: 'center', scale: textWidth(pen, line, 2) <= PHONE_W ? 2 : 1, color: 'primary' })
    y += HEAD_LINE
  }
  const sc = s.scene
  if (sc.kind === 'text' || sc.kind === 'input') {
    if (sc.kind === 'text' && sc.logo) {
      drawSprite(pen.ctx, 'logo-wordmark', CX - 41, y + 10, pen.palette, 2)
      y += 10 + 78 + 10
    }
    lines(pen, s.lines, y + 8)
    return
  }
  if (sc.kind === 'cap') {
    const cap = sprite('dunce-cap-32')
    drawSprite(pen.ctx, 'dunce-cap-32', CX - Math.floor((cap.width * 3) / 2), y, pen.palette, 3)
    lines(pen, s.lines, y + cap.height * 3 + 6)
    return
  }
  const area = sc.kind === 'task' ? TASK_AREA : RESULT_AREA
  let below = d.game && d.picture ? d.game.phonePicture(pen, area, d.picture) : area.y + area.h
  if (sc.kind === 'task' && s.clock && showsCountdown(d.game?.facts)) {
    timeBar(pen, below, d.timeLeft, d.duration)
    below += 14
  }
  const end = lines(pen, s.lines, below)
  if (s.stamp) stamp(pen, ['Saved by', 'streamer privilege'], CX, Math.min(end + 4, PHONE_H - 38))
}

/** The widest a line of 1x text may be on the phone (a pixel of margin on each side). */
export const LINE_MAX_W = PHONE_W - 4

/**
 * A line too wide for the phone, broken after a comma where it can be (so "off by 66 px" stays
 * together), otherwise at word boundaries (a word wider than the phone is left whole).
 */
export function wrapLine(width: (s: string) => number, line: string, maxW = LINE_MAX_W): string[] {
  if (width(line) <= maxW) return [line]
  const pack = (parts: string[], sep: string): string[] => {
    const out: string[] = []
    let current = ''
    for (const part of parts) {
      const next = current ? `${current}${sep}${part}` : part
      if (current && width(next) > maxW) {
        out.push(sep === ', ' ? `${current},` : current)
        current = part
      } else current = next
    }
    if (current) out.push(current)
    return out
  }
  return pack(line.split(', '), ', ').flatMap((clause) => (width(clause) <= maxW ? [clause] : pack(clause.split(' '), ' ')))
}

/** Lines of 1x text, centered and wrapped; the first in the text color, the rest muted. Returns the y below them. */
function lines(pen: Pen, list: readonly string[], top: number): number {
  let y = top
  list.forEach((l, i) => {
    for (const part of wrapLine((s) => textWidth(pen, s), l)) y = text(pen, part, CX, y, { align: 'center', color: i === 0 ? 'text' : 'text-muted' })
  })
  return y
}

/** The phone's own countdown: a bar that empties and the seconds left; red for the last five seconds. */
function timeBar(pen: Pen, top: number, left: number, total: number): void {
  const w = 124
  const x = CX - 70
  fill(pen, x - 1, top - 1, w + 2, 6, 'outline')
  fill(pen, x, top, w, 4, 'bg')
  const share = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0
  const color: ColorName = left <= 5000 ? 'danger' : 'primary'
  fill(pen, x, top, Math.round(w * share), 4, color)
  const secs = Math.ceil(left / 1000)
  text(pen, `${secs}`, x + w + 14, top - 7, { align: 'right', color: left <= 5000 ? 'danger' : 'text' })
}

/** Lines at device resolution, drawn by the game for its picture. */
export function phoneOverlay(ctx: CanvasRenderingContext2D, choice: ScaleChoice, d: PhoneDraw, palette: Pen['palette']): void {
  const sc = d.screen.scene
  if (!d.game?.phoneOverlay || !d.picture || (sc.kind !== 'task' && sc.kind !== 'result')) return
  d.game.phoneOverlay(ctx, choice, sc.kind === 'task' ? TASK_AREA : RESULT_AREA, d.picture, palette)
}
