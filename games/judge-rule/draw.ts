/**
 * The Judge's Rule on the pixel stages (the stage at 320 x 180 and the phone canvas at 180 x 320).
 *
 * While a round is played the stage shows the two start cards and who is still investigating and
 * who has called (the public progress words), never a verdict. The reveal plays in steps: the final
 * card the room split on most with how it split (or that the room agreed on every card), then the
 * Judge's verdict on it, then the rule. The format shows the standings around it.
 */
import type { ColorName } from '@duncederby/shared/profile/palettes.ts'
import { type Pen, fill, text, textWidth } from '../../client/src/common/stage-draw.ts'
import type { Rect, RoundPicture } from '../../client/src/kit/contract.ts'
import { drawGrid } from '../../client/src/profile/sprites/bank.ts'
import { CARD_H, CARD_W, cardGrid } from './card-art.ts'
import type { Card } from './cards.ts'
import { roomLine } from './text.ts'
import type { EntryView, JudgeShow, JudgeTask } from './view.ts'

/** Steps of the stage reveal: the split, then the verdict, then the rule. */
export const STEP_MS = 1500

export function revealStep(ageMs: number): 1 | 2 | 3 {
  return ageMs < STEP_MS ? 1 : ageMs < 2 * STEP_MS ? 2 : 3
}

function card(pen: Pen, c: Card, x: number, y: number, scale: number): void {
  drawGrid(pen.ctx, cardGrid(c), x, y, pen.palette, scale)
}

/** A small YES or NO plate, as on the lab's stamps. */
function verdictPlate(pen: Pen, yes: boolean, cx: number, top: number, scale = 1): number {
  const word = yes ? 'YES' : 'NO'
  const w = textWidth(pen, word, scale) + 6 * scale
  const h = 10 * scale + 6
  const x = cx - Math.round(w / 2)
  fill(pen, x - 1, top - 1, w + 2, h + 2, 'outline')
  fill(pen, x, top, w, h, yes ? 'success' : 'danger')
  text(pen, word, cx, top - 3 * scale + 2, { align: 'center', scale, color: yes ? 'on-success' : 'on-danger', halo: null })
  return top + h + 2
}

/** Lines of 1x text broken between words to fit `maxW`. */
function wrapped(pen: Pen, line: string, x: number, top: number, maxW: number, color: ColorName, align: 'left' | 'center' = 'left'): number {
  const words = line.split(' ')
  let current = ''
  let y = top
  for (const w of words) {
    const next = current ? `${current} ${w}` : w
    if (current && textWidth(pen, next) > maxW) {
      y = text(pen, current, x, y, { color, align })
      current = w
    } else current = next
  }
  if (current) y = text(pen, current, x, y, { color, align })
  return y
}

const WORD_COLOR: Record<string, ColorName> = { investigating: 'text', called: 'accent', locked: 'success' }

/* ---------- The stage ---------- */

export function stagePicture(pen: Pen, area: Rect, pic: RoundPicture): number {
  const t = pic.task as JudgeTask
  if (pic.show === null) {
    // The two start cards, then who is investigating and who has called.
    const x = area.x
    text(pen, 'YES', x + 13, area.y - 2, { align: 'center', color: 'success' })
    card(pen, t.yes, x + 2, area.y + 14, 1)
    text(pen, 'NO', x + 41, area.y - 2, { align: 'center', color: 'danger' })
    card(pen, t.no, x + 30, area.y + 14, 1)
    const p = pic.progress
    if (!p) return area.y + 14 + CARD_H + 4
    const listX = area.x + 58
    let y = area.y - 2
    const rows = Math.floor((area.h - 4) / 12)
    const shown = p.players.slice(0, rows - (p.players.length > rows || p.more > 0 ? 1 : 0))
    for (const pl of shown) {
      text(pen, pl.label, listX, y, { color: WORD_COLOR[pl.word] ?? 'text' })
      y += 12
    }
    const rest = p.players.length - shown.length + p.more
    if (rest > 0) text(pen, `+${rest} more`, listX, y, { color: 'text-muted' })
    // The counts under the cards: investigating, called (locked counts as called).
    const asking = p.counts.investigating ?? 0
    const called = (p.counts.called ?? 0) + (p.counts.locked ?? 0)
    let cy = area.y + 14 + CARD_H + 4
    cy = text(pen, `${asking} asking`, x + 2, cy, { color: 'text' })
    cy = text(pen, `${called} called`, x + 2, cy, { color: 'accent' })
    return cy
  }
  const show = pic.show as JudgeShow
  const step = revealStep(pic.ageMs ?? Number.POSITIVE_INFINITY)
  const f = show.finals[show.focus]
  if (!f) return area.y
  // The card the room split on most, at 2x, with the split beside it.
  const cx = area.x + 2
  // The card at 1x keeps the rule above the privilege stamp (row 124) in two lines at most.
  const cy = area.y
  card(pen, f.card, cx, cy, 1)
  const tx = cx + CARD_W + 5
  const tw = area.x + area.w - tx
  if (show.agreed) wrapped(pen, roomLine(show), tx, cy - 2, tw, 'text')
  else {
    const y = text(pen, `${f.yes} said YES,`, tx, cy - 2, { color: 'success' })
    text(pen, `${f.no} said NO`, tx, y - 4, { color: 'danger' })
  }
  // Step 2: the Judge's verdict on it.
  if (step >= 2) {
    const y = cy + CARD_H + 2
    text(pen, 'Judge:', cx, y, { color: 'text-muted' })
    verdictPlate(pen, f.verdict, cx + textWidth(pen, 'Judge:') + 16, y + 3)
  }
  let below = cy + CARD_H + 22
  // Step 3: the rule.
  if (step >= 3) below = wrapped(pen, `The rule: ${show.rule}.`, area.x + 2, below, area.w - 4, 'primary')
  return below
}

/* ---------- The phone ---------- */

export function phonePicture(pen: Pen, area: Rect, pic: RoundPicture): number {
  const t = pic.task as JudgeTask
  const mid = area.x + Math.floor(area.w / 2)
  if (pic.show === null) {
    // Watching: the two start cards at 2x.
    const top = area.y + 8
    text(pen, 'YES', mid - 26, top, { align: 'center', color: 'success' })
    card(pen, t.yes, mid - 48, top + 16, 2)
    text(pen, 'NO', mid + 26, top, { align: 'center', color: 'danger' })
    card(pen, t.no, mid + 4, top + 16, 2)
    return top + 16 + CARD_H * 2 + 6
  }
  // After the reveal: the three final cards with the Judge's verdicts, and whether you were right.
  const show = pic.show as JudgeShow
  const you = pic.marks.find((m) => m.label === 'You')?.entry as EntryView | undefined
  const gap = 8
  const w = CARD_W * 2
  const left = mid - Math.round((3 * w + 2 * gap) / 2)
  let bottom = area.y
  show.finals.forEach((f, i) => {
    const x = left + i * (w + gap)
    card(pen, f.card, x, area.y, 2)
    let y = verdictPlate(pen, f.verdict, x + w / 2, area.y + CARD_H * 2 + 3)
    if (you) {
      const a = you.answers[i]
      const right = a === f.verdict
      // An unanswered card counts as wrong; it says so on two short lines to fit the column.
      const words = a === null || a === undefined ? ['No', 'answer'] : [right ? 'Right' : 'Wrong']
      for (const w2 of words) y = text(pen, w2, x + w / 2, y, { align: 'center', color: right ? 'success' : 'danger' })
    }
    bottom = Math.max(bottom, y)
  })
  return bottom + 4
}
