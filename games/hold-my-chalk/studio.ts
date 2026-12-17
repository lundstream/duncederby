/**
 * Hold My Chalk in the painted Party studio (the optional `studio` hook): a teacher's desk drawn on the board,
 * seen slightly from above, with the books standing on it, the chalks lying across their lanes and the floor,
 * lit from the upper left like the studio's window.
 *
 * The desk takes the board's whole width (the hook is `wide`) while a round is played and while the chalks
 * roll; with the verdict it makes room for the table in one movement, every chalk keeping its place on it.
 * When the roll has ended an edge close-up comes in above the desk: the last stretch up to the edge under a
 * ruler in millimetres, with the stops that ended there. It stays through the verdict.
 *
 * Every frame is drawn from the reveal's age alone, from released data only (reveal.ts has the beats).
 */
import type { StudioBoard, StudioCues, StudioHook, StudioReveal } from '../../client/src/kit/contract.ts'
import { backing, chalk, chalkWidth, fitLabel, fitSize, STUDIO_INK } from '../../client/src/kit/painted.ts'
import {
  CALL_MARKS,
  drawMark,
  drawSummary,
  drawTable,
  listNames,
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
  type CloseUp,
  closeUpOf,
  everyoneFell,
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
  /** The top's back and front edges, and the floor. */
  back: number
  front: number
  floor: number
  /** The floor's far right, where the furthest falls come to rest. */
  right: number
  /** The size against the whole-board desk (1), shrinking to make room for the table. */
  s: number
  u: number
  /** The board's clip: nothing of the desk leaves it. */
  clip: { x: number; y: number; w: number; h: number }
}

/** The desk across the board: the same place from the round's opening to the verdict. */
export function wideGeo(board: StudioBoard): Geo {
  const u = board.unit
  return {
    x0: Math.round(board.x + 58 * u),
    xe: Math.round(board.x + board.w * 0.79),
    back: Math.round(board.y + 260 * u),
    front: Math.round(board.y + 556 * u),
    floor: Math.round(board.y + 668 * u),
    right: Math.round(board.x + board.w - 22 * u),
    s: 1,
    u,
    clip: { x: board.x, y: board.y, w: board.w, h: board.h },
  }
}

/**
 * The desk `room` of the way (0 to 1) to its place beside the table: scaled about the chalk's start and the floor,
 * so every chalk keeps its place relative to the others and to the edge.
 */
export function geoAt(board: StudioBoard, room: number): Geo {
  const w = wideGeo(board)
  const narrow = (board.aside.x - 16 * w.u - w.x0) / (w.right - w.x0)
  const s = 1 + (narrow - 1) * room
  const X = (x: number): number => w.x0 + (x - w.x0) * s
  const Y = (y: number): number => w.floor - (w.floor - y) * s
  return { ...w, xe: X(w.xe), right: X(w.right), back: Y(w.back), front: Y(w.front), s }
}

/** The column of a position in mm (on the desk, or past the edge on the same scale, kept on the board). */
export function xAt(g: Geo, d: Pick<Desk, 'lengthMm'>, mm: number): number {
  return Math.min(g.right - 12 * g.u * g.s, g.x0 + ((g.xe - g.x0) * mm) / d.lengthMm)
}

/** A stick's size on screen when the top holds `n` lanes. */
export function stickOf(g: Geo, n: number): { len: number; w: number; lane: number } {
  const pad = 12 * g.u * g.s
  const lane = (g.front - g.back - pad * 2) / Math.max(1, n)
  const len = Math.max(18 * g.u * g.s, Math.min(46 * g.u * g.s, lane * 0.8))
  return { len, w: Math.max(11 * g.u * g.s, Math.min(22 * g.u * g.s, len * 0.55)), lane }
}

/** The row a chalk's middle lies at, in lane `i` of `n` across the top (the back lanes higher up), or on the floor. */
function laneY(g: Geo, i: number, n: number, onFloor: boolean): number {
  if (onFloor) return g.floor + (4 + (n > 1 ? i / (n - 1) : 0.5) * 12) * g.u * g.s
  const pad = 12 * g.u * g.s
  const lane = (g.front - g.back - pad * 2) / Math.max(1, n)
  return g.back + pad + lane * (i + 0.5)
}

/* ---------- The desk ---------- */

const WOOD = { light: '#c28650', base: '#9a5f33', deep: '#6b3d1f', edge: '#e0aa72', line: '#3b210f' } as const
const FLOOR = { near: '#5a3a22', far: '#3e2716', plank: 'rgba(20,12,6,0.55)', lip: '#8a5f3a' } as const

/** The classroom floor: boards running away from the camera, lighter towards the window. */
function drawFloor(ctx: Ctx, g: Geo): void {
  const k = g.u * g.s
  const x0 = g.x0 - 110 * k
  const w = g.right + 18 * k - x0
  const h = 22 * g.u
  ctx.save()
  const fg = ctx.createLinearGradient(x0, 0, x0 + w, 0)
  fg.addColorStop(0, FLOOR.near)
  fg.addColorStop(1, FLOOR.far)
  ctx.fillStyle = fg
  ctx.fillRect(x0, g.floor, w, h)
  ctx.strokeStyle = FLOOR.plank
  ctx.lineWidth = Math.max(1, 1.5 * g.u)
  ctx.beginPath()
  ctx.moveTo(x0 + 6 * k, g.floor + h / 2)
  ctx.lineTo(x0 + w - 6 * k, g.floor + h / 2)
  ctx.stroke()
  ctx.fillStyle = FLOOR.lip
  ctx.fillRect(x0, g.floor, w, Math.max(2, 3 * g.u))
  ctx.restore()
}

/** A teacher's desk seen slightly from above: a wide top, a thin front edge, a drawer, two legs, a seam where the pace changes. */
function drawDesk(ctx: Ctx, g: Geo, d: Desk): void {
  const k = g.u * g.s
  const left = g.x0 - 52 * k
  const w = g.xe - left
  const edgeH = 14 * k
  ctx.save()
  // The shadow on the floor falls to the lower right, away from the window.
  ctx.fillStyle = 'rgba(8,6,4,0.4)'
  ctx.beginPath()
  ctx.moveTo(left + 20 * k, g.floor + 2 * k)
  ctx.lineTo(g.xe + 6 * k, g.floor + 2 * k)
  ctx.lineTo(g.xe + 46 * k, g.floor + 18 * k)
  ctx.lineTo(left + 60 * k, g.floor + 18 * k)
  ctx.closePath()
  ctx.fill()
  // Legs, then the drawer under the front edge.
  for (const lx of [left + 18 * k, g.xe - 42 * k]) {
    const lg = ctx.createLinearGradient(lx, 0, lx + 22 * k, 0)
    lg.addColorStop(0, WOOD.light)
    lg.addColorStop(1, WOOD.deep)
    ctx.fillStyle = lg
    ctx.fillRect(lx, g.front + edgeH, 22 * k, g.floor - g.front - edgeH)
  }
  const dw = w * 0.36
  const dx = left + 30 * k
  const dy = g.front + edgeH
  const dh = 46 * k
  const dg = ctx.createLinearGradient(0, dy, 0, dy + dh)
  dg.addColorStop(0, WOOD.base)
  dg.addColorStop(1, WOOD.deep)
  ctx.fillStyle = dg
  ctx.fillRect(dx, dy, dw, dh)
  ctx.strokeStyle = WOOD.line
  ctx.lineWidth = Math.max(1, 2 * k)
  ctx.strokeRect(dx + 4 * k, dy + 5 * k, dw - 8 * k, dh - 10 * k)
  ctx.fillStyle = '#d8b25a'
  ctx.beginPath()
  ctx.roundRect(dx + dw / 2 - 18 * k, dy + dh / 2 - 4 * k, 36 * k, 8 * k, 4 * k)
  ctx.fill()
  // The top, wide and seen from a little above: lighter at the back left, where the window's light falls.
  const tg = ctx.createLinearGradient(left, g.back, g.xe, g.front)
  tg.addColorStop(0, WOOD.edge)
  tg.addColorStop(0.45, WOOD.light)
  tg.addColorStop(1, WOOD.base)
  ctx.fillStyle = tg
  ctx.fillRect(left, g.back, w, g.front - g.back)
  ctx.strokeStyle = 'rgba(70,36,14,0.22)'
  ctx.lineWidth = Math.max(1, 1.5 * k)
  for (let i = 1; i < 6; i++) {
    const y = g.back + ((g.front - g.back) * i) / 6
    ctx.beginPath()
    ctx.moveTo(left + 10 * k, y)
    ctx.bezierCurveTo(left + w * 0.3, y - 4 * k, left + w * 0.62, y + 4 * k, g.xe - 8 * k, y)
    ctx.stroke()
  }
  ctx.fillStyle = 'rgba(40,20,8,0.35)'
  ctx.fillRect(left, g.back, w, Math.max(1, 3 * k))
  // The thin front edge catches the light; the right end is a dark line the chalks roll off.
  ctx.fillStyle = WOOD.base
  ctx.fillRect(left, g.front, w, edgeH)
  ctx.fillStyle = WOOD.edge
  ctx.fillRect(left, g.front, w, Math.max(1, 3 * k))
  ctx.fillStyle = WOOD.line
  ctx.fillRect(g.xe - 2 * k, g.back, 4 * k, g.front + edgeH - g.back)
  if (d.change) {
    // The seam where the pace changes: a groove across the top.
    const sx = xAt(g, d, d.change.atMm)
    ctx.fillStyle = WOOD.line
    ctx.fillRect(sx - 2 * k, g.back, 4 * k, g.front - g.back)
    ctx.fillStyle = 'rgba(255,230,190,0.45)'
    ctx.fillRect(sx - 4 * k, g.back, 2 * k, g.front - g.back)
  }
  ctx.restore()
}

const BOOK_COLORS = ['#8c2f2a', '#24406b', '#4d6b2f', '#b08431', '#5e3a6e', '#2f6b6b', '#7a4a2a'] as const

/** The books standing on the top along its front, from where they begin to the edge; `away` slides them off (0 to 1). */
function drawBooks(ctx: Ctx, g: Geo, d: Desk, away: number): void {
  if (away >= 1) return
  const k = g.u * g.s
  const from = xAt(g, d, d.booksMm) - 26 * k
  const to = g.xe + 12 * k
  const rng = createRng(hashSeed(`painted books|${d.seed}`))
  ctx.save()
  ctx.beginPath()
  ctx.rect(g.clip.x, g.clip.y, g.clip.w, g.clip.h)
  ctx.clip()
  ctx.globalAlpha = 1 - away
  const lift = away * away * 420 * g.u
  const band = g.front - g.back
  let x = from
  while (x < to) {
    const w = Math.min(to - x, (28 + rng.int(0, 18)) * k)
    const h = band * 0.78 + rng.int(0, 34) * k
    const color = BOOK_COLORS[rng.int(0, BOOK_COLORS.length - 1)] as string
    const top = g.front + 6 * k - h - lift
    const bg = ctx.createLinearGradient(x, 0, x + w, 0)
    bg.addColorStop(0, 'rgba(255,240,210,0.35)')
    bg.addColorStop(0.25, 'rgba(255,240,210,0)')
    bg.addColorStop(1, 'rgba(0,0,0,0.35)')
    ctx.fillStyle = color
    ctx.fillRect(x, top, w, h)
    ctx.fillStyle = bg
    ctx.fillRect(x, top, w, h)
    ctx.fillStyle = 'rgba(232,196,110,0.85)'
    ctx.fillRect(x + 3 * k, top + 18 * k, w - 6 * k, 4 * k)
    ctx.fillRect(x + 3 * k, top + h - 24 * k, w - 6 * k, 4 * k)
    ctx.strokeStyle = 'rgba(10,6,4,0.7)'
    ctx.lineWidth = Math.max(1, 1.5 * k)
    ctx.strokeRect(x, top, w, h)
    x += w
  }
  ctx.restore()
}

/* ---------- The chalk ---------- */

/** One rounded stick body, `len` long along the axis at angle `rot` (0: across the desk, up the screen), `w` thick. */
function stickPath(ctx: Ctx, x: number, y: number, len: number, w: number, rot: number): void {
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.beginPath()
  ctx.roundRect(-w / 2, -len / 2, w, len, w * 0.3)
}

/**
 * A stick of chalk lying across its lane: white, lit from the left, its near end paler, and a groove along it
 * that turns as far as it has rolled (a chalk about 10 mm across). `ring` outlines it in a verdict's color.
 */
function drawStick(ctx: Ctx, g: Geo, x: number, y: number, len: number, w: number, mm: number, rot: number, ring: string | null): void {
  const k = g.u * g.s
  ctx.save()
  if (rot === 0) {
    ctx.fillStyle = 'rgba(10,8,6,0.35)'
    ctx.beginPath()
    ctx.ellipse(x + w * 0.45, y + len * 0.42, w * 0.75, w * 0.32, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  stickPath(ctx, x, y, len, w, rot)
  const body = ctx.createLinearGradient(-w / 2, 0, w / 2, 0)
  body.addColorStop(0, '#fffdf6')
  body.addColorStop(0.55, '#ece6d6')
  body.addColorStop(1, '#b3aa95')
  ctx.fillStyle = body
  ctx.fill()
  ctx.lineWidth = ring ? Math.max(2, 4 * k) : Math.max(1, 1.6 * k)
  ctx.strokeStyle = ring ?? 'rgba(60,50,40,0.75)'
  ctx.stroke()
  // The groove: on the front half of the turn it shows, moving across the stick; on the back half it does not.
  const a = mm / 5
  if (Math.cos(a) > 0) {
    ctx.globalAlpha = 0.6 * Math.cos(a)
    ctx.fillStyle = '#8f8570'
    ctx.fillRect(Math.sin(a) * w * 0.36 - w * 0.06, -len / 2 + w * 0.2, w * 0.12, len - w * 0.5)
    ctx.globalAlpha = 1
  }
  // The near end, the pale cut face.
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.ellipse(0, len / 2 - w * 0.2, w * 0.46, w * 0.2, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** A chalk that fell: two pieces on the floor and a crumb or two. */
function drawBroken(ctx: Ctx, g: Geo, x: number, y: number, len: number, w: number, seed: number, ring: string | null): void {
  const k = g.u * g.s
  const rng = createRng(hashSeed(`broken|${seed}`))
  const tilt = (rng.next() - 0.5) * 0.5
  const half = len * 0.55
  drawStick(ctx, g, x - half * 0.55, y, half, w, 0, Math.PI / 2 + tilt, ring)
  drawStick(ctx, g, x + half * 0.6, y + 2 * k, half * 0.9, w, 3, Math.PI / 2 - tilt * 1.6, ring)
  ctx.save()
  ctx.fillStyle = '#eee8d8'
  for (let i = 0; i < 3; i++) {
    ctx.beginPath()
    ctx.arc(x + (rng.next() - 0.5) * len * 1.4, y + (rng.next() - 0.2) * w, (1.5 + rng.next() * 2) * k, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/* ---------- The chalks of a released round ---------- */

interface Placed {
  label: string
  place: number
  stop: StopView
  x: number
  y: number
  /** 0 on the desk, rising to 1 on the floor (broken there). */
  drop: number
  mm: number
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
    const x = xAt(g, d, at.mm) + at.drop * 10 * g.u * g.s
    out.push({ label: row.label, place: row.place, stop, x, y: deskY + (floorY - deskY) * at.drop * at.drop, drop: at.drop, mm: at.mm })
  }
  // The back lanes first, so the front ones lie over them.
  return out.sort((a, b) => a.y - b.y)
}

/** Tags over chalks: a mark and, when there is room, words; joined to the chalk by a short leader, kept apart. */
function drawTags(ctx: Ctx, g: Geo, y: number, tags: ReadonlyArray<{ x: number; top: number; mark: Mark; color: string; text: string | null }>): void {
  if (!tags.length) return
  const u = g.u
  const r = 14 * u
  const size = 38 * u
  const pad = 10 * u
  const full = (t: (typeof tags)[number]): number => r * 2 + (t.text ? chalkWidth(ctx, t.text, size) + 10 * u : 0) + pad * 2
  const min = g.clip.x + 14 * u
  const max = g.clip.x + g.clip.w - 14 * u
  const worded = tags.some((t) => t.text) && tags.reduce((n, t) => n + full(t) + 10 * u, 0) <= max - min
  const widths = tags.map((t) => (worded ? full(t) : r * 2 + 8 * u))
  const at = spreadLabels(
    tags.map((t) => t.x),
    widths,
    10 * u,
    min,
    max,
  )
  const h = 40 * u
  for (const under of [true, false]) {
    tags.forEach((t, i) => {
      ctx.strokeStyle = under ? STUDIO_INK.outline : t.color
      ctx.lineWidth = (under ? 7 : 3) * u
      ctx.beginPath()
      ctx.moveTo(at[i] as number, y + h / 2)
      ctx.lineTo(t.x, t.top)
      ctx.stroke()
    })
  }
  tags.forEach((t, i) => {
    const w = widths[i] as number
    const x = (at[i] as number) - w / 2
    if (worded) {
      ctx.save()
      ctx.fillStyle = STUDIO_INK.outline
      ctx.strokeStyle = t.color
      ctx.lineWidth = Math.max(1, 2.5 * u)
      ctx.beginPath()
      ctx.roundRect(x, y - h / 2, w, h, 6 * u)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
    const mx = x + (worded ? pad : 4 * u) + r
    drawMark(ctx, t.mark, mx, y, r, t.color)
    if (worded && t.text) chalk(ctx, t.text, mx + r + 8 * u, y, size, { baseline: 'middle', color: t.color, outline: 0 })
  })
}

/* ---------- The edge close-up ---------- */

/** Where the close-up stands: above the desk on the left, clear of the table and of the words on the floor. */
export function closeUpRect(board: StudioBoard): { x: number; y: number; w: number; h: number } {
  const u = board.unit
  return { x: board.x + 56 * u, y: board.y + 18 * u, w: Math.min(690 * u, board.aside.x - board.x - 80 * u), h: 188 * u }
}

/** Ticks of the ruler for a range: a minor step and a labelled one. */
const TICKS: Record<number, { minor: number; major: number }> = {
  20: { minor: 1, major: 5 },
  50: { minor: 5, major: 10 },
  100: { minor: 5, major: 20 },
  200: { minor: 10, major: 50 },
  300: { minor: 10, major: 50 },
}

function drawCloseUp(ctx: Ctx, board: StudioBoard, c: CloseUp, m: Moment, summary: Summary, called: readonly StopGroup[]): void {
  if (c.kind === 'none' || m.closeUp <= 0) return
  const u = board.unit
  const P = closeUpRect(board)
  ctx.save()
  ctx.globalAlpha = m.closeUp
  backing(ctx, P.x, P.y, P.w, P.h, 14 * u)
  ctx.strokeStyle = STUDIO_INK.chalkMuted
  ctx.lineWidth = Math.max(1, 2 * u)
  ctx.beginPath()
  ctx.roundRect(P.x, P.y, P.w, P.h, 14 * u)
  ctx.stroke()
  chalk(ctx, 'At the edge, in mm', P.x + 20 * u, P.y + 12 * u, 30 * u, { color: STUDIO_INK.chalkMuted })
  const sx0 = P.x + 40 * u
  const ex = c.kind === 'fell' ? P.x + P.w * 0.5 : P.x + P.w - 120 * u
  const bx = P.x + P.w - 30 * u
  const stripY = P.y + 96 * u
  const stripH = 22 * u
  const xOn = (dmm: number): number => ex - (dmm * (ex - sx0)) / c.rangeMm
  const xBeyond = (over: number): number => ex + (over * (bx - ex)) / Math.max(1, c.beyondMm)
  // The desk's top up to the edge, the drop beyond it.
  const wg = ctx.createLinearGradient(sx0, 0, ex, 0)
  wg.addColorStop(0, WOOD.light)
  wg.addColorStop(1, WOOD.base)
  ctx.fillStyle = wg
  ctx.fillRect(sx0, stripY, ex - sx0, stripH)
  ctx.fillStyle = WOOD.line
  ctx.fillRect(ex - 2 * u, stripY, 4 * u, P.y + P.h - 10 * u - stripY)
  // The ruler along it, in millimetres from the edge (and past it, when someone fell).
  const t = TICKS[c.rangeMm] ?? { minor: 10, major: 50 }
  ctx.fillStyle = STUDIO_INK.chalk
  const tick = (x: number, major: boolean): void => {
    ctx.fillRect(x - u, stripY - (major ? 16 : 9) * u, 2 * u, (major ? 16 : 9) * u)
  }
  ctx.fillRect(sx0, stripY - 2 * u, (c.kind === 'fell' ? bx : ex) - sx0, 2 * u)
  for (let mm = 0; mm <= c.rangeMm; mm += t.minor) {
    const major = mm % t.major === 0
    tick(xOn(mm), major)
    if (major) chalk(ctx, mm === 0 ? '0' : String(mm), xOn(mm), stripY - 46 * u, 24 * u, { align: 'center', color: STUDIO_INK.chalkMuted })
  }
  if (c.kind === 'fell') {
    for (let mm = t.minor; mm <= c.beyondMm; mm += t.minor) {
      tick(xBeyond(mm), mm % t.major === 0)
      if (mm % t.major === 0) chalk(ctx, `+${mm}`, xBeyond(mm), stripY - 46 * u, 24 * u, { align: 'center', color: STUDIO_INK.chalkMuted })
    }
  }
  if (c.kind === 'far') {
    const text = `Nearest stop: ${c.nearestMm} mm from the edge`
    chalk(ctx, `◀ ${text}`, sx0 + 4 * u, stripY + stripH + 12 * u, fitSize(ctx, `◀ ${text}`, 34 * u, ex - sx0, 24 * u), { color: STUDIO_INK.chalk })
    ctx.restore()
    return
  }
  // The marks: a small chalk where each stop ended, one per millimetre, and its distance below.
  const color = (mk: CloseUp['marks'][number]): string | null =>
    m.verdict
      ? mk.place === summary.closest
        ? VERDICT_INK.closest
        : mk.fell
          ? VERDICT_INK.fell
          : null
      : called.some((g) => g.place === mk.place)
        ? VERDICT_INK.calling
        : null
  // In their order across the panel, so the labels below them never cross.
  const marks = c.marks.map((mk) => ({ mk, x: mk.fell ? xBeyond(mk.distanceMm) : xOn(mk.distanceMm) })).sort((a, b) => a.x - b.x)
  const labelOf = (mk: CloseUp['marks'][number]): string => `${mk.distanceMm} mm${mk.fell ? ' over' : ''}${mk.count > 1 ? ` ×${mk.count}` : ''}`
  const size = 30 * u
  const lx = spreadLabels(
    marks.map((p) => p.x),
    marks.map((p) => chalkWidth(ctx, labelOf(p.mk), size) + 10 * u),
    6 * u,
    P.x + 12 * u,
    P.x + P.w - 12 * u,
  )
  const g: Geo = { ...wideGeo(board), s: 0.6 }
  marks.forEach((p, i) => {
    const ring = color(p.mk)
    const dim = m.verdict && !ring
    ctx.globalAlpha = m.closeUp * (dim ? 0.55 : 1)
    if (p.mk.fell) drawBroken(ctx, g, p.x, stripY + stripH + 26 * u, 30 * u, 11 * u, p.mk.distanceMm, ring)
    else drawStick(ctx, g, p.x, stripY - 4 * u, 30 * u, 12 * u, 0, 0, ring)
    const tx = lx[i] as number
    ctx.strokeStyle = STUDIO_INK.chalkMuted
    ctx.lineWidth = Math.max(1, 1.5 * u)
    ctx.beginPath()
    ctx.moveTo(p.x, stripY + stripH + (p.mk.fell ? 40 : 2) * u)
    ctx.lineTo(tx, P.y + P.h - 38 * u)
    ctx.stroke()
    chalk(ctx, labelOf(p.mk), tx, P.y + P.h - 36 * u, size, { align: 'center', color: ring ?? STUDIO_INK.chalk })
  })
  ctx.restore()
}

/* ---------- One frame ---------- */

const DIM = 0.55

function drawReveal(ctx: Ctx, board: StudioBoard, r: StudioReveal, d: Desk, m: Moment, race: boolean, summary: Summary): void {
  const g = geoAt(board, m.room)
  drawFloor(ctx, g)
  drawDesk(ctx, g, d)
  const groups = stopGroups(r.rows)
  const called = calledOut(groups, m)
  const chalks = placeChalks(g, d, r, m)
  const stick = stickOf(g, chalks.length)
  const kindOf = (place: number): 'closest' | 'furthest' | 'fell' | null =>
    !m.verdict ? null : place === summary.closest ? 'closest' : place === summary.furthest ? 'furthest' : summary.fell.has(place) ? 'fell' : null
  const isCalled = (c: Placed): boolean => called.some((grp) => grp.place === c.place && grp.names.includes(c.label))
  for (const c of chalks) {
    const k = kindOf(c.place)
    const quiet = (m.verdict && !k) || (called.length > 0 && !isCalled(c))
    const ring = k ? VERDICT_INK[k] : isCalled(c) ? VERDICT_INK.calling : null
    ctx.save()
    ctx.globalAlpha = quiet ? DIM : 1
    if (c.drop >= 1) drawBroken(ctx, g, c.x, c.y, stick.len, stick.w, c.stop.distanceMm * 31 + c.place, ring)
    else drawStick(ctx, g, c.x, c.y, stick.len, stick.w, c.mm, c.drop * 1.4, ring)
    ctx.restore()
  }
  drawBooks(ctx, g, d, m.books)
  const chalkOf = (grp: StopGroup): Placed | undefined => chalks.find((c) => c.place === grp.place && grp.names.includes(c.label))
  const topOf = (c: Placed): number => c.y - (c.drop >= 1 ? stick.w : stick.len / 2) - 4 * g.u
  const u = board.unit
  if (!m.verdict) {
    // The names of this batch, above their chalks, while the desk still has the whole board.
    drawTags(
      ctx,
      g,
      board.y + 234 * u,
      called.flatMap((grp, i) => {
        const c = chalkOf(grp)
        const text = grp.names.length > 2 ? `${grp.names.length} players` : listNames(grp.names)
        return c
          ? [{ x: c.x, top: topOf(c), mark: CALL_MARKS[i % CALL_MARKS.length] as Mark, color: VERDICT_INK.calling, text: fitLabel(ctx, text, 38 * u, 420 * u) }]
          : []
      }),
    )
    drawCloseUp(ctx, board, closeUpOf(r.rows), m, summary, called)
    return
  }
  if (race)
    drawTags(
      ctx,
      g,
      g.back - 64 * u * g.s,
      groups.flatMap((grp) => {
        const k = kindOf(grp.place)
        const c = chalkOf(grp)
        // Every fall is marked on the floor already; the tags go to the closest and the furthest on the desk.
        return k && k !== 'fell' && c ? [{ x: c.x, top: topOf(c), mark: k as Mark, color: VERDICT_INK[k], text: null }] : []
      }),
    )
  drawCloseUp(ctx, board, closeUpOf(r.rows), m, summary, called)
  // The table and the round in words come in as the desk makes room for them.
  ctx.save()
  ctx.globalAlpha = m.room
  drawTable(ctx, board, tableOf(r))
  drawSummary(ctx, board, summary)
  ctx.restore()
}

/** The desk while a round is played: the whole board, the books, the chalk resting at its start. */
function drawPlay(ctx: Ctx, board: StudioBoard, d: Desk): void {
  const g = wideGeo(board)
  const stick = stickOf(g, 1)
  drawFloor(ctx, g)
  drawDesk(ctx, g, d)
  drawStick(ctx, g, g.x0, laneY(g, 0, 1, false), stick.len, stick.w, 0, 0, null)
  drawBooks(ctx, g, d, 0)
}

const hook: StudioHook = {
  wide: true,
  play(ctx, board, task) {
    drawPlay(ctx, board, deskOf(task))
  },
  reveal(ctx, board, r, ageMs, reduced): StudioCues {
    const d = deskOf(r.task)
    const line = timelineOf(r, d)
    const m = momentAt(line, d, ageMs, reduced)
    const summary = summaryOf(r, words.none)
    const table = tableOf(r)
    drawReveal(ctx, board, r, d, m, line.race, summary)
    // The Presenter speaks from the end of the roll until the verdict takes the floor.
    const speaking = line.race && ageMs >= line.rollEnd && ageMs < line.verdictAt
    const spoken = speaking ? lineFor(d.seed, everyoneFell(r.rows)) : null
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
