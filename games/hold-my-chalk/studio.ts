/**
 * Hold My Chalk in the painted Party studio (the optional `studio` hook): a teacher's desk drawn on the
 * board, the books in front of the last stretch, the chalks and the floor, lit from the upper left like
 * the studio's window. While a round is played: the desk with its books and the chalk at its start. The
 * released round is told in beats (reveal.ts): the books slide away, every chalk rolls in real time and
 * stops where its player stopped it or drops to the floor, a pause, the names from the worst upwards,
 * and the verdict with the studio's shared table and words (client/src/kit/painted-verdict.ts).
 *
 * Every frame is drawn from the reveal's age alone, from released data only.
 */
import type { StudioBoard, StudioCues, StudioHook, StudioReveal } from '../../client/src/kit/contract.ts'
import { STUDIO_INK } from '../../client/src/kit/painted.ts'
import {
  CALL_MARKS,
  drawCallouts,
  drawMark,
  drawSummary,
  drawTable,
  type Mark,
  outcomeWords,
  spreadLabels,
  tableOf,
  VERDICT_INK,
} from '../../client/src/kit/painted-verdict.ts'
import { createRng, hashSeed } from '@duncederby/shared/profile/rng.ts'
import { type Desk, generateDesk } from './desk.ts'
import {
  calledOut,
  chalkAt,
  judgeRaises,
  lanesOf,
  lineFor,
  type Moment,
  momentAt,
  saidAt,
  type StopGroup,
  stopGroups,
  type Summary,
  summaryOf,
  timelineOf,
} from './reveal.ts'
import type { ChalkTask, StopView } from './view.ts'
import { words } from './words.ts'

type Ctx = CanvasRenderingContext2D

let cached: Desk | null = null
function deskOf(task: unknown): Desk {
  const seed = (task as ChalkTask).deskSeed
  if (!cached || cached.seed !== seed) cached = generateDesk(seed)
  return cached
}

/* ---------- Where things are, in device pixels ---------- */

export interface Geo {
  /** The chalk's start and the edge. */
  x0: number
  xe: number
  /** The desk's back and front edges (its top seen a little from above), its apron's foot, the floor. */
  back: number
  front: number
  apron: number
  floor: number
  /** The floor's far right, where the furthest falls come to rest. */
  right: number
  r: number
  u: number
  /** The board's clip: nothing of the desk leaves it. */
  clip: { x: number; y: number; w: number; h: number }
}

/** The desk in the board left of the right column: the same place from the round's opening to the verdict. */
export function geoOf(board: StudioBoard): Geo {
  const u = board.unit
  const left = board.x
  const span = board.aside.x - board.x
  return {
    x0: Math.round(left + 70 * u),
    xe: Math.round(left + span * 0.64),
    back: Math.round(board.y + 300 * u),
    front: Math.round(board.y + 420 * u),
    apron: Math.round(board.y + 490 * u),
    floor: Math.round(board.y + 590 * u),
    right: Math.round(board.aside.x - 34 * u),
    r: Math.round(14 * u),
    u,
    clip: { x: board.x, y: board.y, w: board.aside.x - board.x - 8 * u, h: board.h },
  }
}

/** The column of a position in mm (on the desk, or past the edge on the same scale, kept on the board). */
export function xAt(g: Geo, d: Pick<Desk, 'lengthMm'>, mm: number): number {
  return Math.min(g.right, g.x0 + ((g.xe - g.x0) * mm) / d.lengthMm)
}

/** The row a chalk's middle rests at, in lane `i` of `n` across the desk's top (the back lanes higher up) or the floor. */
function laneY(g: Geo, i: number, n: number, onFloor: boolean): number {
  const share = n > 1 ? i / (n - 1) : 0.5
  if (onFloor) return g.floor + 10 * g.u + share * 44 * g.u - g.r
  return g.back + 16 * g.u + share * (g.front - g.back - 24 * g.u) - g.r
}

/* ---------- The desk ---------- */

const WOOD = { light: '#b87a45', base: '#9a5f33', deep: '#6b3d1f', edge: '#d9a06a', line: '#3b210f' } as const
const FLOOR = { near: '#5a3a22', far: '#3e2716', plank: 'rgba(20,12,6,0.55)', lip: '#8a5f3a' } as const

/** The classroom floor under the desk: boards running away from the camera, lighter towards the window. */
function drawFloor(ctx: Ctx, g: Geo): void {
  const u = g.u
  const h = 64 * u
  const x0 = g.clip.x + 24 * u
  const w = g.clip.w - 48 * u
  ctx.save()
  const fg = ctx.createLinearGradient(x0, 0, x0 + w, 0)
  fg.addColorStop(0, FLOOR.near)
  fg.addColorStop(1, FLOOR.far)
  ctx.fillStyle = fg
  ctx.beginPath()
  ctx.roundRect(x0, g.floor, w, h, 8 * u)
  ctx.fill()
  ctx.strokeStyle = FLOOR.plank
  ctx.lineWidth = Math.max(1, 1.5 * u)
  for (let i = 1; i < 3; i++) {
    const y = g.floor + (h * i) / 3
    ctx.beginPath()
    ctx.moveTo(x0 + 6 * u, y)
    ctx.lineTo(x0 + w - 6 * u, y)
    ctx.stroke()
  }
  ctx.fillStyle = FLOOR.lip
  ctx.fillRect(x0, g.floor, w, Math.max(2, 3 * u))
  ctx.restore()
}

function drawDesk(ctx: Ctx, g: Geo, d: Desk): void {
  const u = g.u
  const left = g.x0 - 46 * u
  const w = g.xe - left
  ctx.save()
  // Its shadow on the floor falls to the lower right, away from the window.
  ctx.fillStyle = 'rgba(8,6,4,0.45)'
  ctx.beginPath()
  ctx.moveTo(left + 30 * u, g.floor + 4 * u)
  ctx.lineTo(g.xe + 10 * u, g.floor + 4 * u)
  ctx.lineTo(g.xe + 70 * u, g.floor + 40 * u)
  ctx.lineTo(left + 90 * u, g.floor + 40 * u)
  ctx.closePath()
  ctx.fill()
  // Legs.
  for (const lx of [left + 14 * u, g.xe - 40 * u]) {
    const lg = ctx.createLinearGradient(lx, 0, lx + 26 * u, 0)
    lg.addColorStop(0, WOOD.light)
    lg.addColorStop(1, WOOD.deep)
    ctx.fillStyle = lg
    ctx.fillRect(lx, g.apron, 26 * u, g.floor - g.apron)
  }
  // The apron with a drawer.
  const ag = ctx.createLinearGradient(0, g.front, 0, g.apron)
  ag.addColorStop(0, WOOD.base)
  ag.addColorStop(1, WOOD.deep)
  ctx.fillStyle = ag
  ctx.fillRect(left, g.front, w, g.apron - g.front)
  ctx.strokeStyle = WOOD.line
  ctx.lineWidth = Math.max(1, 2 * u)
  const dw = w * 0.38
  ctx.strokeRect(left + 26 * u, g.front + 14 * u, dw, g.apron - g.front - 26 * u)
  ctx.fillStyle = '#d8b25a'
  ctx.beginPath()
  ctx.roundRect(left + 26 * u + dw / 2 - 18 * u, g.front + (g.apron - g.front) / 2 - 4 * u, 36 * u, 8 * u, 4 * u)
  ctx.fill()
  // The top, seen a little from above, lit from the left.
  const tg = ctx.createLinearGradient(left, g.back, g.xe, g.front)
  tg.addColorStop(0, WOOD.edge)
  tg.addColorStop(0.5, WOOD.light)
  tg.addColorStop(1, WOOD.base)
  ctx.fillStyle = tg
  ctx.fillRect(left, g.back, w, g.front - g.back)
  // Grain, the same on every desk.
  ctx.strokeStyle = 'rgba(70,36,14,0.25)'
  ctx.lineWidth = Math.max(1, 1.5 * u)
  for (let i = 1; i < 4; i++) {
    const y = g.back + ((g.front - g.back) * i) / 4
    ctx.beginPath()
    ctx.moveTo(left + 8 * u, y)
    ctx.bezierCurveTo(left + w * 0.3, y - 3 * u, left + w * 0.6, y + 3 * u, g.xe - 6 * u, y)
    ctx.stroke()
  }
  // The front edge catches the light; the edge on the right is a dark line the chalks roll off.
  ctx.fillStyle = WOOD.edge
  ctx.fillRect(left, g.front - 3 * u, w, 5 * u)
  ctx.fillStyle = WOOD.line
  ctx.fillRect(g.xe - 2 * u, g.back, 4 * u, g.apron - g.back)
  if (d.change) {
    // The seam where the pace changes: a groove across the top.
    const sx = xAt(g, d, d.change.atMm)
    ctx.fillStyle = WOOD.line
    ctx.fillRect(sx - 2 * u, g.back, 4 * u, g.front - g.back)
    ctx.fillStyle = 'rgba(255,230,190,0.5)'
    ctx.fillRect(sx - 4 * u, g.back, 2 * u, g.front - g.back)
  }
  ctx.restore()
}

const BOOK_COLORS = ['#8c2f2a', '#24406b', '#4d6b2f', '#b08431', '#5e3a6e', '#2f6b6b', '#7a4a2a'] as const

/** The books along the front edge, from where they begin to the edge; `away` slides them off (0 to 1). */
function drawBooks(ctx: Ctx, g: Geo, d: Desk, away: number): void {
  if (away >= 1) return
  const u = g.u
  const from = xAt(g, d, d.booksMm) - g.r - 10 * u
  const to = g.xe + 8 * u
  const rng = createRng(hashSeed(`painted books|${d.seed}`))
  ctx.save()
  ctx.beginPath()
  ctx.rect(g.clip.x, g.clip.y, g.clip.w, g.clip.h)
  ctx.clip()
  ctx.globalAlpha = 1 - away
  const lift = away * away * 420 * u
  let x = from
  while (x < to) {
    const w = Math.min(to - x, (26 + rng.int(0, 18)) * u)
    // Taller than the deepest lane's chalk, so every chalk behind them is hidden.
    const h = (166 + rng.int(0, 30)) * u
    const color = BOOK_COLORS[rng.int(0, BOOK_COLORS.length - 1)] as string
    const top = g.front + 6 * u - h - lift
    const bg = ctx.createLinearGradient(x, 0, x + w, 0)
    bg.addColorStop(0, 'rgba(255,240,210,0.35)')
    bg.addColorStop(0.25, 'rgba(255,240,210,0)')
    bg.addColorStop(1, 'rgba(0,0,0,0.35)')
    ctx.fillStyle = color
    ctx.fillRect(x, top, w, h)
    ctx.fillStyle = bg
    ctx.fillRect(x, top, w, h)
    ctx.fillStyle = 'rgba(232,196,110,0.85)'
    ctx.fillRect(x + 3 * u, top + 16 * u, w - 6 * u, 4 * u)
    ctx.fillRect(x + 3 * u, top + h - 22 * u, w - 6 * u, 4 * u)
    ctx.strokeStyle = 'rgba(10,6,4,0.7)'
    ctx.lineWidth = Math.max(1, 1.5 * u)
    ctx.strokeRect(x, top, w, h)
    x += w
  }
  ctx.restore()
}

/** One chalk seen from its end, lit from the upper left, turned as far as it rolled. */
function drawChalk(ctx: Ctx, g: Geo, x: number, y: number, mm: number, ring: string | null): void {
  const r = g.r
  ctx.save()
  ctx.fillStyle = 'rgba(10,8,6,0.4)'
  ctx.beginPath()
  ctx.ellipse(x + r * 0.45, y + r * 0.92, r * 0.95, r * 0.28, 0, 0, Math.PI * 2)
  ctx.fill()
  const cg = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r)
  cg.addColorStop(0, '#ffffff')
  cg.addColorStop(0.7, '#ece6d6')
  cg.addColorStop(1, '#b9b09a')
  ctx.fillStyle = cg
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = Math.max(1, 1.8 * g.u)
  ctx.strokeStyle = ring ?? 'rgba(60,50,40,0.75)'
  if (ring) ctx.lineWidth = Math.max(2, 4 * g.u)
  ctx.stroke()
  // The turn: a short groove on the end, as far round as the chalk has rolled (about 10 mm across).
  const a = mm / 5
  ctx.strokeStyle = 'rgba(120,110,95,0.9)'
  ctx.lineWidth = Math.max(1, 2 * g.u)
  ctx.beginPath()
  ctx.moveTo(x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.25)
  ctx.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8)
  ctx.stroke()
  ctx.restore()
}

/* ---------- The chalks of a released round ---------- */

interface Placed {
  label: string
  place: number
  stop: StopView
  x: number
  y: number
}

function placeChalks(g: Geo, d: Desk, r: StudioReveal, m: Moment): Placed[] {
  const lanes = lanesOf(r.rows)
  const n = Math.max(1, lanes.size)
  const out: Placed[] = []
  for (const row of r.rows) {
    if (row.place === null || row.entry === null) continue
    const stop = row.entry as StopView
    const lane = lanes.get(row.label) ?? 0
    const at = chalkAt(d, stop, m.rolled)
    const deskY = laneY(g, lane, n, false)
    const floorY = laneY(g, lane, n, true)
    const x = at.drop > 0 ? xAt(g, d, at.mm) + at.drop * g.r : xAt(g, d, at.mm)
    const y = deskY + (floorY - deskY) * at.drop * at.drop
    out.push({ label: row.label, place: row.place, stop, x: Math.min(x, g.right), y })
  }
  // The back lanes first, so the front ones lie over them.
  return out.sort((a, b) => a.y - b.y)
}

/** Marks over chalks: one tag per group, joined to its chalk by a short leader, kept apart from each other. */
function drawTags(ctx: Ctx, g: Geo, tags: ReadonlyArray<{ x: number; y: number; marks: ReadonlyArray<{ mark: Mark; color: string }> }>): void {
  if (!tags.length) return
  const u = g.u
  const r = 15 * u
  const widths = tags.map((t) => t.marks.length * (r * 2 + 6 * u))
  const at = spreadLabels(
    tags.map((t) => t.x),
    widths,
    8 * u,
    g.clip.x + 10 * u,
    g.clip.x + g.clip.w - 10 * u,
  )
  const top = g.back - 150 * u
  tags.forEach((t, i) => {
    const cx = at[i] as number
    ctx.save()
    for (const under of [true, false]) {
      ctx.strokeStyle = under ? STUDIO_INK.outline : (t.marks[0]?.color ?? STUDIO_INK.chalk)
      ctx.lineWidth = (under ? 7 : 3) * u
      ctx.beginPath()
      ctx.moveTo(cx, top + r)
      ctx.lineTo(t.x, t.y - g.r - 4 * u)
      ctx.stroke()
    }
    ctx.restore()
    let x = cx - (widths[i] as number) / 2 + r + 3 * u
    for (const mk of t.marks) {
      drawMark(ctx, mk.mark, x, top, r, mk.color)
      x += r * 2 + 6 * u
    }
  })
}

const DIM = 0.55

function drawReveal(ctx: Ctx, board: StudioBoard, r: StudioReveal, d: Desk, m: Moment, race: boolean, summary: Summary): void {
  const g = geoOf(board)
  drawFloor(ctx, g)
  drawDesk(ctx, g, d)
  const groups = stopGroups(r.rows)
  const called = calledOut(groups, m)
  const chalks = placeChalks(g, d, r, m)
  const isCalled = (p: Placed): number => called.findIndex((c) => c.place === p.place && c.names.includes(p.label))
  const kindOf = (place: number): 'closest' | 'furthest' | 'fell' | null =>
    !m.verdict ? null : place === summary.closest ? 'closest' : place === summary.furthest ? 'furthest' : summary.fell.has(place) ? 'fell' : null
  for (const c of chalks) {
    const k = kindOf(c.place)
    const i = isCalled(c)
    const quiet = (m.verdict && !k) || (called.length > 0 && i < 0)
    ctx.save()
    ctx.globalAlpha = quiet ? DIM : 1
    drawChalk(ctx, g, c.x, c.y, chalkAt(d, c.stop, m.rolled).mm, k ? VERDICT_INK[k] : i >= 0 ? VERDICT_INK.calling : null)
    ctx.restore()
  }
  drawBooks(ctx, g, d, m.books)
  const chalkOf = (grp: StopGroup): Placed | undefined => chalks.find((c) => c.place === grp.place && grp.names.includes(c.label))
  if (!m.verdict) {
    drawTags(
      ctx,
      g,
      called.flatMap((grp, i) => {
        const c = chalkOf(grp)
        return c ? [{ x: c.x, y: c.y, marks: [{ mark: CALL_MARKS[i % CALL_MARKS.length] as Mark, color: VERDICT_INK.calling }] }] : []
      }),
    )
    drawCallouts(ctx, board, called)
    return
  }
  if (race)
    drawTags(
      ctx,
      g,
      groups.flatMap((grp) => {
        const k = kindOf(grp.place)
        const c = chalkOf(grp)
        // Every fall is marked on the floor already; the tags go to the closest and the furthest on the desk.
        return k && k !== 'fell' && c ? [{ x: c.x, y: c.y, marks: [{ mark: k as Mark, color: VERDICT_INK[k] }] }] : []
      }),
    )
  drawTable(ctx, board, tableOf(r))
  drawSummary(ctx, board, summary)
}

const hook: StudioHook = {
  play(ctx, board, task) {
    const d = deskOf(task)
    const g = geoOf(board)
    drawFloor(ctx, g)
    drawDesk(ctx, g, d)
    drawChalk(ctx, g, g.x0, laneY(g, 0, 1, false), 0, null)
    drawBooks(ctx, g, d, 0)
  },
  reveal(ctx, board, r, ageMs, reduced): StudioCues {
    const d = deskOf(r.task)
    const line = timelineOf(r, d)
    const m = momentAt(line, d, ageMs, reduced)
    const summary = summaryOf(r, words.none)
    const table = tableOf(r)
    drawReveal(ctx, board, r, d, m, line.race, summary)
    const spoken = m.suspense ? lineFor(d.seed) : null
    return {
      presenter: m.suspense ? 'nervous' : 'smug',
      judge: judgeRaises(r, line, ageMs) ? 'raised' : 'unimpressed',
      gavel: m.gavel,
      indicator: line.race && m.verdict ? 'THE VERDICT' : null,
      // The verdict has the totals in it and stands until the organizer moves on: no second screen.
      standingsAtMs: null,
      settledAtMs: line.settledAt,
      focus: m.suspense,
      line: spoken ? { by: 'presenter', text: spoken } : null,
      said: m.verdict ? outcomeWords(summary, table) : saidAt(r, line, m),
    }
  },
}

export default hook
