/**
 * The painted cake: the same binary mask as the pixel cake, frosted at device resolution.
 *
 * The edible shape is filled from whole cells (painted-geometry.ts) and everything on it is clipped
 * to those cells: the silhouette keeps its steps, nothing is blurred across the edge and nothing
 * edible lies outside the scored cells. The light comes from the upper left, as the sun in the
 * studio's left window does. The plate is cool porcelain and the shadow on it is a soft dark blue,
 * so neither can be read as cake.
 */
import type { Cake } from './cake.ts'
import { boundaryX, type CakeTransform, edibleRuns, type Ornament, placeOrnaments, plateRadii } from './painted-geometry.ts'

type Ctx = CanvasRenderingContext2D

const FROSTING = { light: '#fdeae4', base: '#f8d3d1', deep: '#eeb3b6', line: '#a8455c' } as const
const CREAM = { light: '#fffaf0', base: '#fbe9cd', deep: '#dcb48c' } as const

/** The edible shape as one path of whole cells. */
export function ediblePath(cake: Cake, t: CakeTransform): Path2D {
  const p = new Path2D()
  for (const r of edibleRuns(cake, t)) p.rect(r.x, r.y, r.w, r.h)
  return p
}

/** The whole cake top on a transparent canvas: exactly the scored cells, opaque, and nothing else. */
export function drawEdible(ctx: Ctx, cake: Cake, t: CakeTransform): void {
  const k = t.cell
  const w = cake.width * k
  const h = cake.height * k
  const shape = ediblePath(cake, t)
  ctx.save()
  ctx.clip(shape)

  const g = ctx.createLinearGradient(t.ox, t.oy, t.ox + w * 0.8, t.oy + h)
  g.addColorStop(0, FROSTING.light)
  g.addColorStop(0.45, FROSTING.base)
  g.addColorStop(1, FROSTING.deep)
  ctx.fillStyle = g
  ctx.fillRect(t.ox, t.oy, w, h)
  spatula(ctx, cake, t)

  // A rounded top edge, made inside the cells only: light on the edges that face the light, shade on the others.
  const outside = new Path2D()
  outside.rect(t.ox - 20 * k, t.oy - 20 * k, w + 40 * k, h + 40 * k)
  outside.addPath(shape)
  const bevel = (color: string, dx: number, dy: number, blur: number): void => {
    ctx.save()
    ctx.shadowColor = color
    ctx.shadowBlur = blur * k
    ctx.shadowOffsetX = dx * k
    ctx.shadowOffsetY = dy * k
    ctx.fillStyle = FROSTING.line
    ctx.fill(outside, 'evenodd')
    ctx.restore()
  }
  bevel('rgba(140,40,66,0.62)', -1.1, -1.3, 3)
  bevel('rgba(255,255,255,0.85)', 1, 1.1, 2.2)

  const { rosettes, berries } = placeOrnaments(cake)
  for (const o of rosettes) rosette(ctx, t, o)
  for (const o of berries) strawberry(ctx, t, o)
  edgeLine(ctx, cake, t)
  ctx.restore()
}

/** A thin dark line just inside the edge cells, along every step of the silhouette. */
function edgeLine(ctx: Ctx, cake: Cake, t: CakeTransform): void {
  const k = t.cell
  const w = Math.max(1, Math.round(k / 4))
  const on = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < cake.width && y < cake.height && cake.mask[y * cake.width + x] === 1
  ctx.fillStyle = FROSTING.line
  for (let y = 0; y < cake.height; y++) {
    for (let x = 0; x < cake.width; x++) {
      if (!on(x, y)) continue
      const px = boundaryX(t, x)
      const py = t.oy + y * k
      if (!on(x - 1, y)) ctx.fillRect(px, py, w, k)
      if (!on(x + 1, y)) ctx.fillRect(px + k - w, py, w, k)
      if (!on(x, y - 1)) ctx.fillRect(px, py, k, w)
      if (!on(x, y + 1)) ctx.fillRect(px, py + k - w, k, w)
      // Inner corners, so the line stays closed around a step.
      if (on(x - 1, y) && on(x, y - 1) && !on(x - 1, y - 1)) ctx.fillRect(px, py, w, w)
      if (on(x + 1, y) && on(x, y - 1) && !on(x + 1, y - 1)) ctx.fillRect(px + k - w, py, w, w)
      if (on(x - 1, y) && on(x, y + 1) && !on(x - 1, y + 1)) ctx.fillRect(px, py + k - w, w, w)
      if (on(x + 1, y) && on(x, y + 1) && !on(x + 1, y + 1)) ctx.fillRect(px + k - w, py + k - w, w, w)
    }
  }
}

/** Broad, barely visible strokes left by the spatula, the same on every cake (they say nothing about the cut). */
function spatula(ctx: Ctx, cake: Cake, t: CakeTransform): void {
  const k = t.cell
  ctx.save()
  ctx.lineCap = 'round'
  for (let i = 0; i < 7; i++) {
    const y = t.oy + ((i + 0.4) / 7) * cake.height * k
    const x0 = t.ox - 4 * k
    const x1 = t.ox + (cake.width + 4) * k
    const bend = (i % 2 ? 5 : -5) * k
    for (const [dy, color, width] of [
      [0, 'rgba(255,255,255,0.09)', 3.2],
      [2.2, 'rgba(190,96,112,0.04)', 2.4],
    ] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = width * k
      ctx.beginPath()
      ctx.moveTo(x0, y + dy * k)
      ctx.bezierCurveTo(x0 + (x1 - x0) * 0.35, y + bend + dy * k, x0 + (x1 - x0) * 0.65, y - bend + dy * k, x1, y + dy * k)
      ctx.stroke()
    }
  }
  ctx.restore()
}

/** A piped rosette of cream: a scalloped dome with a swirl. */
function rosette(ctx: Ctx, t: CakeTransform, o: Ornament): void {
  const x = t.ox + o.x * t.cell
  const y = t.oy + o.y * t.cell
  const r = o.r * t.cell
  ctx.save()
  ctx.fillStyle = 'rgba(138,48,66,0.34)'
  ctx.beginPath()
  ctx.ellipse(x + r * 0.24, y + r * 0.3, r * 1.02, r * 0.98, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.translate(x, y)
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.08)
  g.addColorStop(0, CREAM.light)
  g.addColorStop(0.55, CREAM.base)
  g.addColorStop(1, CREAM.deep)
  ctx.fillStyle = g
  const petals = 8
  ctx.beginPath()
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2
    const rr = r * (0.92 + 0.08 * Math.cos(a * petals + o.turn))
    if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
    else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr)
  }
  ctx.fill()
  // The swirl: a spiral groove with a light lip on the side of the light.
  for (const [off, color] of [
    [0.06, 'rgba(176,118,74,0.75)'],
    [-0.04, 'rgba(255,255,255,0.8)'],
  ] as const) {
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(1, r * 0.13)
    ctx.beginPath()
    for (let i = 0; i <= 40; i++) {
      const a = o.turn + (i / 40) * Math.PI * 3.4
      const rr = r * (0.08 + 0.68 * (i / 40))
      const px = Math.cos(a) * rr + off * r
      const py = Math.sin(a) * rr + off * r
      if (i) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
    }
    ctx.stroke()
  }
  ctx.restore()
}

/** A whole strawberry lying on the icing, its leaves turned away from its tip. */
function strawberry(ctx: Ctx, t: CakeTransform, o: Ornament): void {
  const x = t.ox + o.x * t.cell
  const y = t.oy + o.y * t.cell
  const r = o.r * t.cell
  const body = (grow: number): void => {
    ctx.beginPath()
    ctx.moveTo(0, r * 0.92 * grow)
    ctx.bezierCurveTo(-r * 0.55 * grow, r * 0.62 * grow, -r * 0.88 * grow, -r * 0.05 * grow, -r * 0.66 * grow, -r * 0.46 * grow)
    ctx.bezierCurveTo(-r * 0.48 * grow, -r * 0.78 * grow, -r * 0.16 * grow, -r * 0.66 * grow, 0, -r * 0.58 * grow)
    ctx.bezierCurveTo(r * 0.16 * grow, -r * 0.66 * grow, r * 0.48 * grow, -r * 0.78 * grow, r * 0.66 * grow, -r * 0.46 * grow)
    ctx.bezierCurveTo(r * 0.88 * grow, -r * 0.05 * grow, r * 0.55 * grow, r * 0.62 * grow, 0, r * 0.92 * grow)
    ctx.closePath()
  }
  ctx.save()
  // The shadow falls away from the light whatever way the berry is turned.
  ctx.translate(x + r * 0.16, y + r * 0.2)
  ctx.rotate(o.turn)
  ctx.fillStyle = 'rgba(120,28,48,0.42)'
  body(1.04)
  ctx.fill()
  ctx.restore()

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(o.turn)
  // The light's direction in the berry's own turned frame.
  const lx = Math.cos(-o.turn) * -0.36 - Math.sin(-o.turn) * -0.4
  const ly = Math.sin(-o.turn) * -0.36 + Math.cos(-o.turn) * -0.4
  const g = ctx.createRadialGradient(lx * r, ly * r, r * 0.08, 0, 0, r * 1.05)
  g.addColorStop(0, '#ff7d62')
  g.addColorStop(0.4, '#e32f31')
  g.addColorStop(1, '#8e0f20')
  ctx.fillStyle = g
  body(1)
  ctx.fill()
  ctx.lineWidth = Math.max(1, r * 0.07)
  ctx.strokeStyle = '#6d0a1a'
  ctx.stroke()
  ctx.fillStyle = '#ffd98a'
  for (const [sx, sy] of [
    [-0.36, -0.22],
    [0.02, -0.26],
    [0.4, -0.2],
    [-0.2, 0.08],
    [0.2, 0.1],
    [-0.34, 0.28],
    [0.02, 0.4],
    [0.32, 0.36],
  ] as const) {
    ctx.beginPath()
    ctx.ellipse(sx * r, sy * r, r * 0.045, r * 0.085, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.62
    ctx.save()
    ctx.translate(0, -r * 0.56)
    ctx.rotate(a + Math.PI / 2)
    ctx.beginPath()
    ctx.moveTo(-r * 0.12, r * 0.04)
    ctx.quadraticCurveTo(-r * 0.2, -r * 0.2, 0, -r * 0.4)
    ctx.quadraticCurveTo(r * 0.2, -r * 0.2, r * 0.12, r * 0.04)
    ctx.closePath()
    ctx.fillStyle = i < 2 ? '#6fbf4b' : '#3f8f3a'
    ctx.fill()
    ctx.lineWidth = Math.max(1, r * 0.04)
    ctx.strokeStyle = '#1f5a27'
    ctx.stroke()
    ctx.restore()
  }
  ctx.restore()
  // One small highlight, towards the light.
  ctx.save()
  ctx.translate(x - r * 0.26, y - r * 0.22)
  ctx.rotate(-0.7)
  ctx.fillStyle = 'rgba(255,255,255,0.72)'
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 0.17, r * 0.08, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** The porcelain plate and the cake's soft shadow on it. */
export function drawPlate(ctx: Ctx, cake: Cake, t: CakeTransform): void {
  const k = t.cell
  const { a, b } = plateRadii(cake)
  const cx = t.ox + (cake.width * k) / 2
  const cy = t.oy + (cake.height * k) / 2
  const oval = (grow: number): Path2D => {
    const p = new Path2D()
    p.ellipse(cx, cy, (a + grow) * k, (b + grow) * k, 0, 0, Math.PI * 2)
    return p
  }
  ctx.save()
  ctx.shadowColor = 'rgba(0,8,8,0.6)'
  ctx.shadowBlur = 5 * k
  ctx.shadowOffsetX = 1.4 * k
  ctx.shadowOffsetY = 2 * k
  ctx.fillStyle = '#dfe7ec'
  ctx.fill(oval(0))
  ctx.restore()

  const fill = (path: Path2D, from: string, to: string): void => {
    const g = ctx.createLinearGradient(cx - a * k * 0.7, cy - b * k * 0.7, cx + a * k * 0.7, cy + b * k * 0.7)
    g.addColorStop(0, from)
    g.addColorStop(1, to)
    ctx.fillStyle = g
    ctx.fill(path)
  }
  fill(oval(0), '#ffffff', '#a9bac6')
  fill(oval(-0.7), '#f4f8fa', '#cdd9e1')
  ctx.lineWidth = Math.max(1, 0.45 * k)
  ctx.strokeStyle = '#5f8ea6'
  ctx.stroke(oval(-1.9))
  fill(oval(-3.2), '#c3d0d9', '#f3f7f9')
  fill(oval(-3.7), '#eef3f6', '#dbe4ea')

  // The contact shadow: soft, cool and only on the plate.
  ctx.save()
  ctx.clip(oval(-0.4))
  const shape = ediblePath(cake, t)
  for (const [dx, dy, blur, alpha] of [
    [0.5, 0.7, 1.2, 0.5],
    [1.8, 2.4, 4, 0.5],
  ] as const) {
    ctx.shadowColor = `rgba(28,44,66,${alpha})`
    ctx.shadowBlur = blur * k
    ctx.shadowOffsetX = dx * k
    ctx.shadowOffsetY = dy * k
    ctx.fillStyle = '#33465c'
    ctx.fill(shape)
  }
  ctx.restore()
}

interface Sprite {
  canvas: HTMLCanvasElement
  /** Where the cake's origin lies on the sprite. */
  dx: number
  dy: number
}

const sprites = new Map<string, Sprite>()

/** The plate with the cake on it, painted once per cake and cell size, then copied at whole pixels. */
export function drawPaintedCake(ctx: Ctx, cake: Cake, t: CakeTransform): void {
  const key = `${cake.seed}|${t.cell}`
  let s = sprites.get(key)
  if (!s) {
    const { a, b } = plateRadii(cake)
    const pad = 10
    const w = Math.ceil((a * 2 + pad * 2) * t.cell)
    const h = Math.ceil((b * 2 + pad * 2) * t.cell)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const c = canvas.getContext('2d')
    const own: CakeTransform = { ox: Math.round((w - cake.width * t.cell) / 2), oy: Math.round((h - cake.height * t.cell) / 2), cell: t.cell }
    if (c) {
      drawPlate(c, cake, own)
      drawEdible(c, cake, own)
    }
    s = { canvas, dx: own.ox, dy: own.oy }
    if (sprites.size >= 4) sprites.clear()
    sprites.set(key, s)
  }
  ctx.drawImage(s.canvas, t.ox - s.dx, t.oy - s.dy)
}
