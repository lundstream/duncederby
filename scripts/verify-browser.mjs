/**
 * Headless browser pass against a running server (the Docker container or `npm start`):
 *
 *   npm run verify:browser -- [baseUrl]        default http://localhost:8090
 *
 * One host page (1280 x 800, mouse) and three phone pages (360 x 800, touch), each in its own
 * browser profile (so each has its own device token), play one whole game and one rematch:
 *
 *   Game 1: the phones join by link; round 1 with three different cuts, one phone reloads after
 *   confirming and must come back locked; the reveal; the final; the cap.
 *   Game 2 (Play again): nobody cuts round 1, so it is replayed ("Nobody cut · new cake"); then the
 *   replay, the final and the result. Finally /stats must show both games and the rematch numbers.
 *
 * A screenshot of all four pages is saved for every state into .verify/ (git-ignored). For every
 * host frame, every pixel of the host canvas and of the host screenshot inside the stage must be
 * a Chalkboard color; the phone canvases are checked the same way. Console errors, exceptions and
 * requests to other origins fail the pass. Exits 1 if any check fails.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { launch, sleep } from './lib/cdp.mjs'

const require = createRequire(import.meta.url)
const { PNG } = require('pngjs')
const { PALETTES } = await import('../shared/src/profile/palettes.ts')

const base = (process.argv[2] ?? 'http://localhost:8090').replace(/\/+$/, '')
const origin = new URL(base).origin
const outDir = path.resolve('.verify')
fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir, { recursive: true })
const CHALK = new Set(Object.values(PALETTES.chalkboard.colors))

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const hex = (r, g, b) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`

/** Every pixel of every canvas on the page that is not a Chalkboard color (or not opaque). */
const CANVAS_PROBE = `(() => {
  const out = { pixels: 0, off: {} }
  for (const c of document.querySelectorAll('canvas')) {
    if (!c.isConnected || c.width === 0) continue
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    for (let i = 0; i < d.length; i += 4) {
      out.pixels++
      const h = '#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('') + (d[i + 3] === 255 ? '' : '/a' + d[i + 3])
      out.off[h] = (out.off[h] || 0) + 1
    }
  }
  return out
})()`

async function canvasOffPalette(page) {
  const r = await page.evaluate(CANVAS_PROBE)
  const off = Object.entries(r.off).filter(([h]) => !CHALK.has(h))
  return { pixels: r.pixels, offCount: off.reduce((a, [, n]) => a + n, 0), top: off.sort((a, b) => b[1] - a[1]).slice(0, 4) }
}

function screenshotOffPalette(file, rect) {
  const img = PNG.sync.read(fs.readFileSync(file))
  let off = 0
  let total = 0
  const seen = new Map()
  for (let y = Math.max(0, Math.floor(rect.top)); y < Math.min(img.height, Math.floor(rect.top + rect.height)); y++) {
    for (let x = Math.max(0, Math.floor(rect.left)); x < Math.min(img.width, Math.floor(rect.left + rect.width)); x++) {
      const i = (y * img.width + x) * 4
      total++
      const h = hex(img.data[i], img.data[i + 1], img.data[i + 2])
      if (!CHALK.has(h)) {
        off++
        seen.set(h, (seen.get(h) ?? 0) + 1)
      }
    }
  }
  return { total, off, top: [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4) }
}

const live = (page) => page.evaluate('document.getElementById("live")?.textContent ?? ""')
const waitLive = (page, text, ms = 20_000) => page.waitFor(`(document.getElementById("live")?.textContent ?? "").includes(${JSON.stringify(text)})`, ms)
const hostButton = (page) => page.evaluate('(() => { const b = document.getElementById("primary"); return b && !b.hidden ? b.textContent : "" })()')
const waitButton = (page, text, ms = 25_000) =>
  page.waitFor(`(() => { const b = document.getElementById("primary"); return b && !b.hidden && b.textContent.startsWith(${JSON.stringify(text)}) })()`, ms)
const rectOf = (page) => page.evaluate('JSON.stringify(document.querySelector("canvas").getBoundingClientRect())').then(JSON.parse)

let shot = 0
const pages = {}
async function capture(state) {
  shot++
  const prefix = `${String(shot).padStart(2, '0')}-${state}`
  for (const [name, page] of Object.entries(pages)) {
    await sleep(50)
    const file = path.join(outDir, `${prefix}-${name}.png`)
    await page.screenshot(file)
    const c = await canvasOffPalette(page)
    const detail = `${c.pixels} canvas px${c.offCount ? `, off: ${JSON.stringify(c.top)}` : ''}`
    if (name === 'host') {
      check(`${state}: host canvas uses only Chalkboard colors`, c.offCount === 0 && c.pixels > 0, detail)
      const s = screenshotOffPalette(file, await rectOf(page))
      check(
        `${state}: host screenshot inside the stage uses only Chalkboard colors`,
        s.off === 0,
        `${s.total} px${s.off ? `, off ${s.off}: ${JSON.stringify(s.top)}` : ''}`,
      )
    } else if (c.offCount !== 0) {
      check(`${state}: ${name} canvas uses only Chalkboard colors`, false, detail)
    }
  }
}

/** Drag on the phone's cake to aim at virtual column vx, release, then tap Confirm. */
async function phoneCut(page, vx) {
  const r = await rectOf(page)
  const k = r.width / 180
  const at = (x, y) => ({ x: r.left + x * k, y: r.top + y * k })
  const a = at(vx - 12, 150)
  await page.touch('touchStart', a.x, a.y)
  for (let i = 1; i <= 4; i++) {
    const b = at(vx - 12 + i * 3, 150)
    await page.touch('touchMove', b.x, b.y)
    await sleep(25)
  }
  await page.touch('touchEnd', 0, 0)
  await waitLive(page, 'Tap Confirm', 5000)
  await sleep(350)
  const c = at(90, 288)
  await page.touch('touchStart', c.x, c.y)
  await page.touch('touchEnd', 0, 0)
  await waitLive(page, 'Cut locked', 8000)
}

/** The Host aims with the mouse at virtual column vx of the host stage and clicks. */
async function hostCut(page, vx) {
  const r = await rectOf(page)
  const k = r.width / 320
  const x = r.left + vx * k
  const y = r.top + 100 * k
  await page.mouse('mouseMoved', x, y)
  await sleep(150)
  await page.mouse('mousePressed', x, y, 'left')
  await page.mouse('mouseReleased', x, y, 'left')
}

async function key(page, k) {
  await page.key(k)
  await sleep(150)
}

/** Space, repeated until the host's action button changes (the server ignores presses during its cooldown). */
async function space(page, until) {
  for (let i = 0; i < 30; i++) {
    await key(page, ' ')
    if ((await hostButton(page)).startsWith(until) || until === '') return
    await sleep(250)
  }
}

const host = await launch({ width: 1280, height: 800 })
const phoneNames = ['phone-a', 'phone-b', 'phone-c']
const phones = []
try {
  while (phones.length < phoneNames.length) phones.push(await launch({ width: 360, height: 800, mobile: true }))
  pages.host = host
  phoneNames.forEach((n, i) => {
    pages[n] = phones[i]
  })
  const [a, b, c] = phones

  // ---- Game 1 ----
  await host.goto(`${base}/host`)
  await host.waitFor('location.pathname.split("/")[2]?.length === 4')
  const room = await host.evaluate('location.pathname.split("/")[2]')
  check('host creates a room and shows its code in the address', /^[A-Z]{4}$/.test(room), room)
  for (const p of phones) {
    await p.goto(`${base}/${room}`)
    await waitLive(p, "You're in")
  }
  check('phones join by link with no typing', true)
  await host.waitFor('document.getElementById("live").textContent.includes("3 joined")')
  await capture('lobby')

  await key(host, 'Enter')
  for (const p of phones) await waitLive(p, 'Drag to aim')
  await capture('g1-round1-open')
  await phoneCut(a, 92)
  await phoneCut(b, 40)
  await phoneCut(c, 120)
  await capture('g1-round1-phones-locked')
  // Phone C reloads after its cut is confirmed: same device, same place, still locked.
  await c.goto(`${base}/${room}`)
  await waitLive(c, 'Cut locked', 8000)
  check('a reload after a confirmed cut comes back as "Cut locked"', true)
  await hostCut(host, 150)
  await waitButton(host, 'Reveal')
  for (const p of phones) await waitLive(p, 'Wait for')
  await capture('g1-round1-closed')

  await space(host, 'Final')
  await sleep(300)
  const reveals = await Promise.all(phones.map(live))
  const advanced = reveals.findIndex((t) => t.startsWith('You advance'))
  check(
    'round 1 reveal: one phone advances, two are out',
    advanced >= 0 && reveals.filter((t) => t.startsWith('You are out')).length === 2,
    reveals.map((t) => t.slice(0, 16)).join(' | '),
  )
  await capture('g1-round1-reveal')

  await space(host, '')
  const challenger = phones[advanced]
  await waitLive(challenger, 'Drag to aim')
  const spectators = phones.filter((p) => p !== challenger)
  for (const p of spectators) await waitLive(p, 'Final')
  await capture('g1-final-open')
  await phoneCut(challenger, 60)
  await hostCut(host, 158)
  await waitButton(host, 'Reveal')
  await capture('g1-final-closed')
  await space(host, 'Play again')
  await sleep(300)
  const ch = await live(challenger)
  check('final result reaches the Challenger', /^(You win|You wear the cap|Shared win)/.test(ch), ch.slice(0, 30))
  await capture('g1-final-reveal')

  // ---- Game 2: the rematch ----
  await key(host, 'Enter')
  for (const p of phones) await waitLive(p, 'Drag to aim')
  check('Play again starts a rematch with every phone, the eliminated included', true)
  await capture('g2-round1-open')
  await hostCut(host, 140)
  // Nobody on Chat cuts: the round closes at its deadline and is replayed.
  await waitButton(host, 'Reveal', 30_000)
  await capture('g2-round1-closed-nobody-cut')
  await space(host, 'New cake')
  const hostLive = await live(host)
  for (const p of phones) await waitLive(p, 'Nobody cut')
  check(
    'nobody cut: the host offers a new cake and the phones say "Nobody cut · new cake"',
    (await hostButton(host)).startsWith('New cake'),
    hostLive.slice(0, 40),
  )
  await capture('g2-nobody-cut-reveal')

  await space(host, '')
  for (const p of phones) await waitLive(p, 'Drag to aim')
  await capture('g2-round1-replay-open')
  await phoneCut(a, 70)
  await phoneCut(b, 95)
  await phoneCut(c, 110)
  await hostCut(host, 165)
  await waitButton(host, 'Reveal')
  await space(host, 'Final')
  await capture('g2-round1-reveal')
  await space(host, '')
  const reveals2 = await Promise.all(phones.map(live))
  const ch2 = phones[reveals2.findIndex((t) => t.startsWith('Drag to aim'))]
  check('the rematch reaches its final', !!ch2)
  await capture('g2-final-open')
  await phoneCut(ch2, 88)
  await hostCut(host, 120)
  await waitButton(host, 'Reveal')
  await space(host, 'Play again')
  await capture('g2-final-reveal')

  // ---- The statistics page ----
  await host.goto(`${base}/stats`)
  await host.waitFor('document.querySelectorAll(".stats__game").length >= 2')
  const statsText = await host.evaluate('document.querySelector(".stats__game").innerText')
  await host.screenshot(path.join(outDir, `${String(++shot).padStart(2, '0')}-stats.png`))
  check(
    'statistics list both games, newest first, with the exact label',
    statsText.includes('Still connected at the final') && statsText.includes('(rematch)'),
    '',
  )
  const firstGame = await host.evaluate('document.querySelectorAll(".stats__game")[1].innerText')
  check(
    'game 1 shows play again and rematch participation 2 / 2',
    /Play again pressed\s+Yes/.test(firstGame) && /Rematch participation\s+2 \/ 2/.test(firstGame),
    firstGame.replace(/\s+/g, ' ').slice(0, 220),
  )

  // ---- The specimen page ----
  await host.goto(`${base}/specimen`)
  await host.waitFor('document.querySelectorAll("canvas").length > 40')
  const spec = await canvasOffPalette(host)
  check('specimen page: every sprite canvas uses only Chalkboard colors', spec.offCount === 0, `${spec.pixels} px`)
  await host.screenshot(path.join(outDir, `${String(++shot).padStart(2, '0')}-specimen.png`))

  // ---- Nothing from elsewhere, no errors ----
  const reference = await fetch(`${base}/docs/reference/sprites/host_48_chalkboard.png`)
  check('docs/reference is not served', reference.status === 404, String(reference.status))
  for (const [name, page] of Object.entries(pages)) {
    const foreign = page.requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('about:'))
    check(`${name}: no requests to other origins`, foreign.length === 0, foreign.slice(0, 3).join(' '))
    const errors = page.errors.filter((e) => !/favicon/.test(e))
    check(`${name}: no console errors or exceptions`, errors.length === 0, errors.slice(0, 3).join(' | '))
  }
} catch (e) {
  check('the pass ran to the end', false, String(e?.stack ?? e))
} finally {
  await Promise.all([host, ...phones].map((p) => p.close()))
}

const failed = results.filter((r) => !r.ok)
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ base, at: new Date().toISOString(), results }, null, 2))
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Screenshots in .verify/`)
process.exit(failed.length ? 1 : 0)
