/**
 * Hold My Chalk's pictures for the foundation's pixel screens: the phone's picture (watching, and the
 * outcome after the release) and the stage's (the round being played, and the reveal). The pixel stage
 * is every look's fallback for this game, and the only look in Stream.
 *
 * While a round is played the picture is the desk with its books and the chalk resting at the start:
 * every phone rolls its own chalk from its own start cue, so nothing here depends on anyone's press.
 * At the reveal the books are gone and every chalk stands where it was stopped, or lies on the floor.
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { arrow, fill, label, type Pen, text, textWidth } from '../../client/src/common/stage-draw.ts'
import type { Mark, Rect, RoundPicture } from '../../client/src/kit/contract.ts'
import { type Desk, generateDesk } from './desk.ts'
import { facts } from './game.ts'
import { type DeskLayout, deskLayout, drawBooks, drawChalk, drawDesk, drawStop, xOf } from './scene.ts'
import { BINS, type ChalkShow, type ChalkTask, isStopView, type StopView } from './view.ts'

let cached: Desk | null = null
export function deskOf(task: unknown): Desk {
  const seed = (task as ChalkTask).deskSeed
  if (!cached || cached.seed !== seed) cached = generateDesk(seed)
  return cached
}

const stopOf = (e: unknown): StopView | null => (isStopView(e) ? e : null)

/** Breaks `line` into lines no wider than `maxW` at word boundaries. */
export function wrap(width: (s: string) => number, line: string, maxW: number): string[] {
  const out: string[] = []
  let current = ''
  for (const word of line.split(' ')) {
    const next = current ? `${current} ${word}` : word
    if (current && width(next) > maxW) {
      out.push(current)
      current = word
    } else current = next
  }
  if (current) out.push(current)
  return out
}

/** One chalk at its stop with an arrow over it in `color`; returns its column. */
function marked(pen: Pen, l: DeskLayout, d: Desk, s: StopView, color: ColorName, raise = 0): number {
  const x = drawStop(pen, l, d, s.positionMm, s.fell)
  const bottom = (s.fell ? l.floor : l.top) - l.r * 2 - 3 - raise
  arrow(pen, x, bottom, color)
  return x
}

/** The marks of the picture, plus the best possible stop when the game's feedback is asked for (solo). */
function withFeedback(pic: RoundPicture): Mark[] {
  const best = pic.feedback ? (pic.show as ChalkShow | null)?.best : null
  return best ? [{ entry: best, color: 'success', label: 'Best', raise: 7 }, ...pic.marks] : pic.marks
}

/* ---------- The phone ---------- */

export function phonePicture(pen: Pen, area: Rect, pic: RoundPicture): number {
  const d = deskOf(pic.task)
  const l = deskLayout(area)
  drawDesk(pen, l, d)
  if (pic.show === null) {
    // Watching, or locked in: the desk and its books. Where a chalk stopped is not shown before the release.
    drawBooks(pen, l, d)
    return l.floor + 4
  }
  for (const o of pic.others ?? []) {
    const s = stopOf(o.entry)
    if (s) marked(pen, l, d, s, o.advanced ? 'success' : 'secondary')
  }
  for (const m of withFeedback(pic)) {
    const s = stopOf(m.entry)
    if (s) marked(pen, l, d, s, m.color, m.raise ?? 0)
  }
  return l.floor + 4
}

/* ---------- The stage ---------- */

export function stagePicture(pen: Pen, area: Rect, pic: RoundPicture): number {
  const d = deskOf(pic.task)
  if (pic.show === null) {
    // While the round is played: the instruction, the desk and its books, the chalk at its start.
    let y = area.y
    for (const line of wrap((s) => textWidth(pen, s), facts.instruction, area.w - 4)) {
      y = text(pen, line, area.x + Math.floor(area.w / 2), y, { align: 'center', color: 'text-muted' })
    }
    const l = deskLayout({ x: area.x, y: y + 2, w: area.w, h: area.y + area.h - y - 2 })
    drawDesk(pen, l, d)
    drawChalk(pen, l.left, l.top, l.r, 0)
    drawBooks(pen, l, d)
    return l.floor + 3
  }
  const l = deskLayout(area)
  drawDesk(pen, l, d)
  const show = pic.show as ChalkShow
  if (pic.others) {
    // Everyone, the advancing ones last so they lie on top.
    for (const advanced of [false, true]) {
      for (const o of pic.others) {
        const s = stopOf(o.entry)
        if (s && o.advanced === advanced) marked(pen, l, d, s, advanced ? 'success' : 'secondary')
      }
    }
  } else if (pic.crowd) crowd(pen, l, d, show)
  for (const m of pic.marks) {
    const s = stopOf(m.entry)
    if (!s) continue
    const x = marked(pen, l, d, s, m.color, m.raise ?? 0)
    if (m.label) text(pen, m.label, x, (s.fell ? l.floor : l.top) - l.r * 2 - 20 - (m.raise ?? 0), { align: 'center', color: m.color })
  }
  if (pic.winnerLabel) {
    const w = (pic.others ?? []).find((o) => o.advanced)
    const s = stopOf(w?.entry ?? null)
    if (s) label(pen, pic.winnerLabel, xOf(l, d, s.positionMm), l.floor + 3, { fill: 'success', ink: 'on-success' })
  }
  return l.floor + 3
}

/** A large room's stops: bars over the desk where the chalks stopped, and how many fell. */
function crowd(pen: Pen, l: DeskLayout, d: Desk, show: ChalkShow): void {
  const max = Math.max(1, ...show.crowd.bins)
  const tallest = Math.max(4, Math.min(20, l.top - 2))
  show.crowd.bins.forEach((count, i) => {
    if (!count) return
    const x0 = xOf(l, d, Math.floor((i * d.lengthMm) / BINS))
    const x1 = xOf(l, d, Math.floor(((i + 1) * d.lengthMm) / BINS))
    const h = Math.max(1, Math.round((count / max) * tallest))
    fill(pen, x0, l.top - h, Math.max(1, x1 - x0), h, 'secondary')
  })
  if (show.crowd.fell) text(pen, `${show.crowd.fell} fell`, Math.round((l.edge + l.right) / 2), l.floor - 12, { align: 'center', color: 'danger' })
}
