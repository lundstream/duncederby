/**
 * The sprite specimen page (/specimen): every sprite in the asset manifest at 1x, 2x and 4x on the
 * stage color, then the cap on the Host and on the Chat figure as the game composes them.
 */
import '../profile/style.ts'
import './specimen.css'
import { CAP_ANCHORS, CAST_CAP_BRIM } from '@duncederby/shared/profile/sprites/art/cast-extras.ts'
import { type PixelGrid, blit, emptyGrid, fillRect } from '@duncederby/shared/profile/sprites/grid.ts'
import { SPRITES, resolveSprite } from '@duncederby/shared/profile/sprites/manifest.ts'
import { mountGrid } from '../profile/sprite-view.ts'
import { initTheme } from '../profile/theme.ts'

initTheme()

const PAD = 2
const SCALES = [1, 2, 4] as const

/** The grid on a stage-colored background with a small margin. */
function onStage(g: PixelGrid): PixelGrid {
  const out = emptyGrid(g.width + PAD * 2, g.height + PAD * 2)
  fillRect(out, 0, 0, out.width, out.height, 'stage')
  blit(out, g, PAD, PAD)
  return out
}

/** A figure wearing the cap, composed exactly as the screens do it. */
function capped(figure: 'host' | 'chat'): PixelGrid {
  const body = resolveSprite(`cast-${figure}`)
  const cap = resolveSprite('cast-cap')
  const anchor = CAP_ANCHORS[figure]
  const dx = anchor.x - CAST_CAP_BRIM.x
  const dy = anchor.y - CAST_CAP_BRIM.y
  const left = Math.min(0, dx)
  const top = Math.min(0, dy)
  const out = emptyGrid(Math.max(body.width, dx + cap.width) - left, Math.max(body.height, dy + cap.height) - top)
  blit(out, body, -left, -top)
  blit(out, cap, dx - left, dy - top)
  return out
}

const list = document.getElementById('sprites') as HTMLElement
const entries: Array<{ id: string; description: string; grid: PixelGrid }> = [
  ...SPRITES.map((s) => ({ id: s.id, description: s.description, grid: s.placeholder })),
  { id: 'cast-host + cast-cap', description: 'The Host wearing the cap (the Host lost the final)', grid: capped('host') },
  { id: 'cast-chat + cast-cap', description: 'Chat wearing the cap (the Challenger lost the final)', grid: capped('chat') },
]

for (const e of entries) {
  const item = document.createElement('li')
  item.className = 'specimen__item'
  const title = document.createElement('h2')
  title.className = 'specimen__name'
  title.textContent = e.id
  const meta = document.createElement('p')
  meta.className = 'specimen__meta'
  meta.textContent = `${e.grid.width} x ${e.grid.height} px. ${e.description}`
  const row = document.createElement('div')
  row.className = 'specimen__row'
  for (const k of SCALES) {
    const fig = document.createElement('figure')
    fig.className = 'specimen__figure'
    const holder = document.createElement('div')
    const cap = document.createElement('figcaption')
    cap.textContent = `${k}x`
    fig.append(holder, cap)
    row.append(fig)
    mountGrid(holder, onStage(e.grid), { mode: { kind: 'fixed', cssScale: k }, label: `${e.id} at ${k}x` })
  }
  item.append(title, meta, row)
  list.append(item)
}
