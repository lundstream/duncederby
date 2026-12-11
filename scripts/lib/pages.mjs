// Helpers for driving the game's pages in headless Edge or Chrome (see cdp.mjs): read the live
// region, tap buttons, cut on a phone or on the Host's pad, and cakes with known pixel deviations.
import { sleep } from './cdp.mjs'

const { generateCake, splitAt } = await import('../../games/half-baked/cake.ts')
const { judgeCut } = await import('../../games/half-baked/scoring.ts')

export const live = (page) => page.evaluate('document.getElementById("live")?.textContent ?? ""')
export const waitLive = (page, text, ms = 20_000) => page.waitFor(`(document.getElementById("live")?.textContent ?? "").includes(${JSON.stringify(text)})`, ms)
export const rectOf = (page, selector = 'canvas') =>
  page.evaluate(`JSON.stringify(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`).then(JSON.parse)
export const text = (page, selector) => page.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`)
export const waitButton = (page, label, ms = 30_000) =>
  page.waitFor(
    `(() => { const b = document.getElementById("primary"); return b && !b.hidden && !b.disabled && b.textContent.startsWith(${JSON.stringify(label)}) })()`,
    ms,
  )

export async function tap(page, x, y) {
  await page.touch('touchStart', x, y)
  await page.touch('touchEnd', 0, 0)
}

export async function tapElement(page, selector) {
  const r = await rectOf(page, selector)
  await tap(page, r.left + r.width / 2, r.top + r.height / 2)
}

/** Taps the control's action button until the server takes it (it ignores presses during its cooldown). */
export async function press(control, label, then) {
  for (let i = 0; i < 20; i++) {
    await waitButton(control, label)
    await tapElement(control, '#primary')
    try {
      await then(2500)
      return
    } catch {
      await sleep(300)
    }
  }
  throw new Error(`the control's "${label}" was never taken`)
}

/** Drag on a canvas to aim at a virtual column, let go, then tap Confirm. */
export async function dragCut(page, selector, stageWidth, vx, vy, confirm) {
  const r = await rectOf(page, selector)
  const k = r.width / stageWidth
  const at = (x, y) => ({ x: r.left + x * k, y: r.top + y * k })
  const a = at(vx - 12, vy)
  await page.touch('touchStart', a.x, a.y)
  for (let i = 1; i <= 4; i++) {
    const b = at(vx - 12 + i * 3, vy)
    await page.touch('touchMove', b.x, b.y)
    await sleep(25)
  }
  await page.touch('touchEnd', 0, 0)
  await sleep(350)
  const c = at(confirm.x, confirm.y)
  await tap(page, c.x, c.y)
}

/** A phone confirms a cut at a column boundary of the round's cake. */
export async function phoneCut(page, cake, position) {
  await page.waitFor('/^(Cut now|Drag to aim)/.test(document.getElementById("live")?.textContent ?? "")', 8000)
  // While the player's round is open the game's input has the screen (#input); the format's canvas is hidden.
  await dragCut(page, '#input canvas', 180, 90 - Math.floor(cake.width / 2) + position, 150, { x: 90, y: 288 })
  await waitLive(page, 'Cut locked', 8000)
}

/** The Host confirms a cut on the control's pad. */
export async function hostCut(control, cake, position) {
  await control.waitFor('!document.getElementById("pad").hidden', 8000)
  await dragCut(control, '.control__pad-canvas', 180, 90 - Math.floor(cake.width / 2) + position, 118, { x: 90, y: 212 })
}

/** A cake by seed, with every boundary sorted by its pixel deviation, and one boundary per deviation. */
export function cakeInfo(seed) {
  const cake = generateCake(seed)
  const dev = (p) => {
    const c = splitAt(cake, p)
    return Math.abs(c.left - c.right)
  }
  const shown = (p) => {
    const c = splitAt(cake, p)
    const r = judgeCut(c.left, c.right)
    return Math.abs(r.leftPct - r.rightPct)
  }
  const split = (p) => {
    const c = splitAt(cake, p)
    const r = judgeCut(c.left, c.right)
    return `${r.leftPct}/${r.rightPct}`
  }
  const all = Array.from({ length: cake.width + 1 }, (_, p) => p).sort((a, b) => dev(a) - dev(b) || a - b)
  const seen = new Set()
  const unique = []
  for (const p of all) {
    if (seen.has(dev(p))) continue
    seen.add(dev(p))
    unique.push(p)
  }
  return { cake, dev, shown, split, all, unique }
}
