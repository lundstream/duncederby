/**
 * Think Like Everyone Else in the browser: the vote on the phone (HTML, nine pixel pictures, pick,
 * then "Vote for Mug"), and the pictures on the phone and the stage. At the reveal the stage shows
 * the counts as bars. Imports nothing from the server part.
 */
import { type Pen, fill, text } from '../../client/src/common/stage-draw.ts'
import { defineClient, type InputContext, type InputHandle, type Rect, type RoundPicture } from '../../client/src/kit/contract.ts'
import { h, mount } from '../../client/src/kit/dom.ts'
import { pixelCanvas } from '../../client/src/kit/pixels.ts'
import { drawGrid } from '../../client/src/profile/sprites/bank.ts'
import { facts } from './game.ts'
import { pictureById } from './pictures.ts'
import type { LockedVote, ThinkShow, ThinkTask, VoteView } from './view.ts'
import { voteLine, voteShort, words } from './words.ts'
import './style.css'

const SIZE = 24

/* ---------- The vote ---------- */

function mountInput(host: HTMLElement, ctx: InputContext): InputHandle {
  const root = h('div', { class: 'ta' })
  host.replaceChildren(root)
  const pictures = (ctx.task as ThinkTask).pictures
  let chosen: string | null = null
  let shown = ''
  let clockEl: HTMLElement | null = null

  function render(): void {
    const lock = ctx.lockState()
    const locked = ctx.locked() as LockedVote | null
    clockEl = h('p', { class: 'ta-clock' })
    const pick = (id: string) => {
      chosen = id
      update(true)
    }
    const label = pictures.find((p) => p.id === chosen)?.label ?? ''
    if (lock === 'locked' || lock === 'sending') {
      mount(
        root,
        clockEl,
        h('h1', { class: 'ta-title' }, lock === 'sending' ? 'Sending your vote' : 'Vote locked'),
        locked
          ? h('div', { class: 'ta-picked' }, pixelCanvas(pictureById(locked.picture)?.grid ?? emptyPicture(), 4, locked.label), h('p', null, locked.label))
          : null,
        h('p', { class: 'ta-note' }, 'Wait for the reveal.'),
      )
      ctx.say(lock === 'sending' ? 'Sending your vote.' : `Vote locked: ${locked?.label ?? ''}. Wait for the reveal.`)
      return
    }
    if (lock === 'failed') {
      mount(root, h('h1', { class: 'ta-title' }, 'Too late'), h('p', null, 'Your vote did not count.'))
      return
    }
    const timeUp = (ctx.timeLeft() ?? 1) <= 0
    mount(
      root,
      clockEl,
      h('h1', { class: 'ta-title' }, ctx.cue() ? 'Vote now' : 'Pick what most people will pick'),
      h('p', { class: 'ta-note' }, 'One vote, final once you confirm it.'),
      h(
        'div',
        { class: 'ta-grid' },
        ...pictures.map((p) =>
          h(
            'button',
            { class: 'ta-pic', type: 'button', disabled: timeUp, 'aria-pressed': String(chosen === p.id), 'aria-label': p.label, onclick: () => pick(p.id) },
            pixelCanvas(pictureById(p.id)?.grid ?? emptyPicture(), 3),
            h('span', { class: 'ta-pic__label' }, p.label),
          ),
        ),
      ),
      h(
        'button',
        { class: 'btn ta-vote', type: 'button', disabled: chosen === null || timeUp, onclick: () => chosen && ctx.lock({ picture: chosen }) },
        chosen ? `Vote for ${label}` : 'Pick a picture',
      ),
      ...ctx.notes().map((n) => h('p', { class: 'ta-note' }, n)),
    )
    ctx.say(chosen ? `Picked ${label}. Tap Vote to confirm.` : 'Pick what most people will pick.')
  }

  function update(force = false): void {
    const key = JSON.stringify([ctx.lockState(), ctx.locked(), chosen, (ctx.timeLeft() ?? 1) <= 0, ctx.cue(), ctx.notes()])
    if (force || key !== shown) {
      shown = key
      render()
    }
    const left = ctx.timeLeft()
    if (clockEl && left !== null) {
      const s = Math.max(0, Math.ceil(left / 1000))
      const t = `${s} s left`
      if (clockEl.textContent !== t) clockEl.textContent = t
      clockEl.className = `ta-clock${s <= 5 ? ' ta-clock--soon' : ''}`
    }
  }

  update(true)
  return { update: () => update(), destroy: () => host.replaceChildren() }
}

function emptyPicture() {
  return { width: SIZE, height: SIZE, data: new Uint8Array(SIZE * SIZE).fill(255) }
}

/* ---------- The pictures on the pixel stages ---------- */

function picture(pen: Pen, id: string, x: number, y: number, scale = 1): void {
  const p = pictureById(id)
  if (p) drawGrid(pen.ctx, p.grid, x, y, pen.palette, scale)
}

/** The nine pictures in three rows, with an optional mark and a count each. */
function grid(pen: Pen, area: Rect, ids: string[], o: { mark?: Set<string>; counts?: Map<string, number>; max?: number }): number {
  const wide = area.w >= 190
  const cellW = wide ? 72 : 40
  const cellH = wide ? 40 : 42
  const left = area.x + Math.floor((area.w - cellW * 3) / 2)
  ids.forEach((id, i) => {
    const x = left + (i % 3) * cellW
    const y = area.y + Math.floor(i / 3) * cellH
    if (o.mark?.has(id)) {
      fill(pen, x - 2, y - 2, SIZE + 4, SIZE + 4, 'primary')
      fill(pen, x - 1, y - 1, SIZE + 2, SIZE + 2, 'stage')
    }
    picture(pen, id, x, y)
    const n = o.counts?.get(id)
    if (n === undefined) return
    if (wide) {
      // A bar to the right of the picture, as long as the count (the most votes fill 30 px), and the count.
      const bar = o.max ? Math.round((n / o.max) * 30) : 0
      if (bar > 0) fill(pen, x + SIZE + 3, y + 8, bar, 8, o.mark?.has(id) ? 'primary' : 'secondary')
      text(pen, String(n), x + SIZE + 5 + bar, y + 3, { color: 'text' })
    } else text(pen, String(n), x + SIZE / 2, y + SIZE + 1, { align: 'center', color: 'text' })
  })
  return area.y + 3 * cellH
}

function phonePicture(pen: Pen, area: Rect, pic: RoundPicture): number {
  const ids = (pic.task as ThinkTask).pictures.map((p) => p.id)
  if (pic.show === null) {
    const mine = (pic.locked as LockedVote | null)?.picture
    return grid(pen, { ...area, y: area.y + 2 }, ids, { mark: new Set(mine ? [mine] : []) }) + 2
  }
  const show = pic.show as ThinkShow
  const you = pic.marks.find((m) => m.label === 'You')?.entry as VoteView | undefined
  const counts = new Map(show.pictures.map((p) => [p.id, p.votes]))
  return grid(pen, area, ids, { mark: new Set(you ? [you.picture] : []), counts, max: Math.max(1, ...counts.values()) }) + 2
}

function stagePicture(pen: Pen, area: Rect, pic: RoundPicture): number {
  const ids = (pic.task as ThinkTask).pictures.map((p) => p.id)
  if (pic.show === null) return grid(pen, area, ids, {})
  const show = pic.show as ThinkShow
  const counts = new Map(show.pictures.map((p) => [p.id, p.votes]))
  return grid(pen, area, ids, { mark: new Set(show.top), counts, max: Math.max(1, ...counts.values()) })
}

export default defineClient({
  facts,
  words,
  mountInput,
  entryText: voteLine,
  entryShort: voteShort,
  entryLines: (e) => {
    const v = e as VoteView | null
    return v ? [v.label, `${v.same} ${v.same === 1 ? 'other' : 'others'}`] : ['No vote']
  },
  compare: (a, b) => ({ a: voteShort(a), b: voteShort(b), exact: false }),
  feedback: () => [],
  phonePicture,
  stagePicture,
})
