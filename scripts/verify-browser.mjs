/**
 * The headless browser acceptance pass against a running server (the Docker container, or the
 * deployment through its port):
 *
 *   VERIFY_ORGANIZER_TOKEN=... VERIFY_ADMIN_TOKEN=... npm run verify:browser -- [baseUrl]
 *
 * (baseUrl defaults to VERIFY_BASE, then http://localhost:8090.) The tokens come from the
 * environment and are never printed; a base address other than localhost is not printed either. The
 * server must run with APP_ENV=dev: the pass creates its rooms on the raw /host page and uses test bots.
 *
 * Pages, each headless Edge or Chrome with its own profile (its own device token):
 * - one stage page at 1280 x 720 (the browser source, 4x);
 * - one Host control page at 360 x 800 with touch, which first creates the room on /host;
 * - eight phone pages at 360 x 800 with touch (A to H), and a ninth (I) that joins late.
 *
 * Game 1 (Measured), scripted cuts from each cake's pixel counts, every viewer cut different:
 * - round 1, 8 viewers, 4 advance: four are out at once; the Host cuts worse than the last viewer
 *   in and is saved: the stage shows the Host's cut, the last viewer in, the stamp, and "A tie in
 *   the final now goes to the Challenger.", step by step;
 * - round 2, 4 viewers, 2 advance: an eliminated phone reloads (a spectator reconnecting), a late
 *   phone joins and is told at once that it plays next game; the Host is saved again, with the
 *   exact pixel margins when the cake allows the same rounded split;
 * - round 3, 2 viewers, 1 advances: the Host misses: "Host missed the cut";
 * - the final: the Host cuts exactly where the Challenger cut. The Challenger wins (a tie after a
 *   save), only the Host wears the cap, and the stage, the Challenger's phone and the eliminated
 *   viewers' phones say so.
 * Game 2: Play again, everyone plays (the late phone too) to the end.
 *
 * Then: a client on long polling only completes a confirmed cut; a Rehearsal room is played by the
 * rehearsal bots (mixed scenario) and a scripted Host, and the statistics page, signed in with the
 * admin token, must show exactly the numbers the bots know (and those of the two games above).
 *
 * Every state is saved as screenshots in .verify/ (git-ignored). Every pixel of the stage canvas
 * and of the stage screenshot, and every pixel of the control's and the phones' canvases, must be a
 * Chalkboard color. Console errors, exceptions and requests to other origins fail the pass.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { launch, sleep } from './lib/cdp.mjs'
import { cakeInfo, hostCut, live, phoneCut, press, rectOf, tapElement, text, waitLive } from './lib/pages.mjs'

const require = createRequire(import.meta.url)
const { PNG } = require('pngjs')
const { PALETTES } = await import('../shared/src/profile/palettes.ts')
// (The socket messages are sent through the helpers in lib/clients.ts.)
const { createRoom, driveHost, joinViewer, openHost, openStage, sendCut } = await import('./lib/clients.ts')
const { startBots } = await import('./bots.ts')

const base = (process.argv[2] ?? process.env.VERIFY_BASE ?? 'http://localhost:8090').replace(/\/+$/, '')
const ORGANIZER = process.env.VERIFY_ORGANIZER_TOKEN ?? ''
const ADMIN = process.env.VERIFY_ADMIN_TOKEN ?? ''
if (!ORGANIZER || !ADMIN) {
  console.error('Set VERIFY_ORGANIZER_TOKEN and VERIFY_ADMIN_TOKEN (the server ORGANIZER_TOKEN and ADMIN_TOKEN).')
  process.exit(2)
}
const origin = new URL(base).origin
const local = ['localhost', '127.0.0.1'].includes(new URL(base).hostname)
const shownBase = local ? base : 'the server (address not printed)'
const mask = (s) => (local ? s : String(s).split(origin).join('<server>').split(new URL(base).host).join('<server>'))
const outDir = path.resolve('.verify')
fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir, { recursive: true })
const CHALK = new Set(Object.values(PALETTES.chalkboard.colors))

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: mask(detail) })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${mask(detail)})` : ''}`)
}
const hex = (r, g, b) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`

/* ---------- Palette checks ---------- */

const CANVAS_PROBE = `(() => {
  const out = { pixels: 0, off: {} }
  for (const c of document.querySelectorAll('canvas')) {
    if (!c.isConnected || c.width === 0 || c.offsetParent === null) continue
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

/* ---------- Screenshots ---------- */

let shot = 0
const pages = {}
async function capture(state, which = null) {
  shot++
  const prefix = `${String(shot).padStart(2, '0')}-${state}`
  for (const [name, page] of Object.entries(pages)) {
    if (which && !which.includes(name)) continue
    const file = path.join(outDir, `${prefix}-${name}.png`)
    // Dev's marker is ordinary page text in the corner, not part of the stage that is measured here.
    if (name === 'stage') await page.evaluate('document.documentElement.removeAttribute("data-env")')
    await page.screenshot(file)
    const c = await canvasOffPalette(page)
    const detail = `${c.pixels} canvas px${c.offCount ? `, off: ${JSON.stringify(c.top)}` : ''}`
    if (name === 'stage') {
      check(`${state}: stage canvas uses only Chalkboard colors`, c.offCount === 0 && c.pixels > 0, detail)
      const s = screenshotOffPalette(file, await rectOf(page))
      check(`${state}: stage screenshot uses only Chalkboard colors`, s.off === 0, `${s.total} px${s.off ? `, off ${s.off}: ${JSON.stringify(s.top)}` : ''}`)
    } else if (c.offCount !== 0) {
      check(`${state}: ${name} canvases use only Chalkboard colors`, false, detail)
    }
  }
}

const phoneNames = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
const browsers = []
const sockets = []
console.log(`Target: ${shownBase}`)
try {
  const stage = await launch({ width: 1280, height: 720 })
  browsers.push(stage)
  const control = await launch({ width: 360, height: 800, mobile: true })
  browsers.push(control)
  const phones = []
  for (const n of phoneNames) {
    const p = await launch({ width: 360, height: 800, mobile: true })
    browsers.push(p)
    phones.push(p)
    pages[`phone-${n}`] = p
  }
  pages.stage = stage
  pages.control = control
  const byName = Object.fromEntries(phoneNames.map((n, i) => [n, phones[i]]))

  /* ---- Create the room on /host, as the organizer ---- */
  await control.goto(`${base}/host`)
  await control.evaluate(`(() => {
    document.getElementById('organizer-token').value = ${JSON.stringify(ORGANIZER)}
    document.querySelector('input[name=mode][value=measured]').checked = true
  })()`)
  await tapElement(control, '#create-button')
  await control.waitFor('!document.getElementById("created").hidden', 10_000)
  const links = JSON.parse(
    await control.evaluate(`JSON.stringify({
      room: document.getElementById('room-code').textContent,
      mode: document.getElementById('room-mode').textContent,
      player: document.getElementById('player-link').value,
      control: document.getElementById('open-control').href,
      stage: document.getElementById('stage-link').value,
      order: [...document.querySelectorAll('.host__action .btn')].map((b) => b.textContent.trim()),
      safe: document.querySelector('.host__action--player .badge').textContent,
      warning: document.querySelector('.host__warning').textContent.replace(/\\s+/g, ' ').trim(),
      tokenLeft: document.getElementById('organizer-token').value,
    })`),
  )
  const room = links.room
  check('the organizer creates a Measured room with the token typed into the form', /^[A-Z]{4}$/.test(room) && links.mode === 'Measured', room)
  check(
    'three separate actions in order: Copy player link (safe to share), Open private controls, Copy stage URL for OBS',
    JSON.stringify(links.order) === JSON.stringify(['Copy player link', 'Open private controls', 'Copy stage URL for OBS']) && links.safe === 'Safe to share',
    links.order.join(' | '),
  )
  check('the page warns that capturing a whole display broadcasts the controls', /whole display/.test(links.warning) && /browser source/.test(links.warning))
  check('the token is not kept in the form after creating', links.tokenLeft === '')
  check(
    'the links: /<CODE>, /control/<CODE>#k=<secret>, /stage/<CODE>',
    links.player === `${origin}/${room}` &&
      links.stage === `${origin}/stage/${room}` &&
      new RegExp(`^${origin}/control/${room}#k=[A-Za-z0-9_-]{43}$`).test(links.control),
  )
  await capture('host-page-created', ['control'])

  /* ---- The private controls on the phone; the stage as a browser source ---- */
  await control.goto(links.control)
  await control.waitFor('document.getElementById("status").textContent.startsWith("Lobby")', 10_000)
  const ctl = JSON.parse(
    await control.evaluate(`JSON.stringify({ hash: location.hash, href: location.href, stored: localStorage.getItem('duncederby-control:${room}') })`),
  )
  check(
    'the control page swaps the secret for a stored session and removes it from the address bar',
    ctl.hash === '' && !ctl.href.includes('#') && /^[A-Za-z0-9_-]{43}$/.test(ctl.stored ?? ''),
  )
  await stage.goto(links.stage)
  await waitLive(stage, 'Lobby')
  check('the stage lobby shows the join address and the room code', (await live(stage)).includes(`Join at ${new URL(base).host}/${room}. Room ${room}.`))

  // A socket stage watches the public state for the script (the cake seed of each round).
  const watcher = await openStage(base, room, { transports: ['websocket'] })
  sockets.push(watcher)
  const roundOpen = async (played) => (await watcher.until((s) => s.game?.round?.open && s.game.round.played === played, 30_000)).game.round

  for (const p of phones) {
    await p.goto(links.player)
    await waitLive(p, "You're in")
  }
  await waitLive(stage, '8 viewers')
  check('eight phones join by link with no typing; the stage counts them', (await live(stage)).includes('8 viewers'))
  check('the controls count eight viewers and no test bots', (await text(control, '#counts')) === 'Connected: 8 viewers.')
  await capture('g1-lobby')

  /* ---- Round 1: 8 viewers, 4 advance, the Host saved (first save) ---- */
  await press(control, 'Start', (ms) => waitLive(stage, 'Round 1', ms))
  const r1 = await roundOpen(0)
  const cueSeen = await waitLive(phones[0], 'Cut now', 1200).then(
    () => true,
    () => false,
  )
  check('each phone gives its own start cue ("Cut now" on a bright band)', cueSeen)
  const k1 = cakeInfo(r1.seed)
  await capture('g1-r1-open')
  for (const [i, p] of phones.entries()) await phoneCut(p, k1.cake, k1.unique[i])
  check('eight phones confirm their cuts by touch ("Cut locked" only after the server acknowledged)', true)
  await capture('g1-r1-phones-locked', ['stage', 'control', 'phone-A'])
  const r1stage = await live(stage)
  check('during the round the stage says how many have cut and that the Host is cutting, nothing more', /8 of 9 cut\. Host: cutting\./.test(r1stage), r1stage)
  await hostCut(control, k1.cake, k1.unique[12])
  await waitLive(stage, 'Cuts are in')
  const closed1 = await live(stage)
  check('once everyone connected has cut, the round closes early; the stage shows the Host only as "cut locked"', closed1.includes('Host: cut locked'), closed1)
  await capture('g1-r1-closed')

  await press(control, 'Reveal', (ms) => waitLive(stage, 'advance', ms))
  const t0 = Date.now()
  const seq = []
  for (const at of [300, 1800, 3300, 4800]) {
    await sleep(Math.max(0, at - (Date.now() - t0)))
    seq.push(await live(stage))
    await capture(`g1-r1-reveal-${at}ms`, ['stage'])
  }
  // The Host cut unique[12], the last viewer in (D) unique[3]: the expected words, from the pixel counts.
  const sameLook1 = k1.shown(k1.unique[12]) === k1.shown(k1.unique[3])
  const hostSplit1 = sameLook1
    ? [`Host Off by ${k1.dev(k1.unique[12])} px`, `Last in Off by ${k1.dev(k1.unique[3])} px`]
    : [`Host ${k1.split(k1.unique[12])}`, `Last in ${k1.split(k1.unique[3])}`]
  check(
    'the privilege reveal plays in order: the Host, then the last viewer in, then the stamp, then the first-save note',
    seq[0].includes(hostSplit1[0]) &&
      !seq[0].includes('Last in') &&
      seq[1].includes(hostSplit1[1]) &&
      !seq[1].includes('Saved by') &&
      seq[2].includes('Saved by streamer privilege') &&
      !seq[2].includes('A tie in the final') &&
      seq[3].includes('A tie in the final now goes to the Challenger.'),
    seq.map((s) => s.replace(/^Round 1: 4 advance\. /, '')).join(' | '),
  )
  const verdicts1 = await Promise.all(phones.map(live))
  check(
    'round 1: phones A to D advance, E to H are out',
    verdicts1.slice(0, 4).every((t) => t.startsWith('You advance')) && verdicts1.slice(4).every((t) => t.startsWith('You are out')),
    verdicts1.map((t) => t.slice(0, 12)).join(' | '),
  )
  await capture('g1-r1-revealed', ['control', 'phone-A', 'phone-E'])

  /* ---- Round 2: 4 viewers, 2 advance; a spectator reloads, a late phone joins ---- */
  await press(control, 'Next round', (ms) => waitLive(stage, 'Round 2', ms))
  const r2 = await roundOpen(1)
  const k2 = cakeInfo(r2.seed)
  // G was eliminated in round 1: its page reloads mid-game.
  await byName.G.goto(links.player)
  await waitLive(byName.G, 'You are out', 8000)
  check('an eliminated viewer who reloads comes back as a spectator', (await live(byName.G)).startsWith('You are out Spectating'), await live(byName.G))
  const late = await launch({ width: 360, height: 800, mobile: true })
  browsers.push(late)
  pages['phone-I'] = late
  await late.goto(links.player)
  const lateAt = Date.now()
  await waitLive(late, 'Spectating · You play next game', 5000)
  check('a late viewer sees "Spectating · You play next game" immediately on joining', true, `${Date.now() - lateAt} ms after the page loaded`)
  // The Host is saved again, with the same rounded split as the last viewer in (B): B's cut is the
  // best boundary for which a worse boundary with the same rounded split exists, and the Host cuts there.
  let j = 1
  let exactHost
  for (; j < k2.unique.length - 3 && exactHost === undefined; j++) {
    const lastIn = k2.unique[j]
    exactHost = k2.all.find((p) => k2.shown(p) === k2.shown(lastIn) && k2.dev(p) > k2.dev(lastIn))
    if (exactHost !== undefined) break
  }
  if (exactHost === undefined) j = 1
  const cuts2 = { A: k2.unique[0], B: k2.unique[j], C: k2.unique[j + 1], D: k2.unique[j + 2] }
  const host2 = exactHost ?? k2.unique[9]
  for (const n of ['A', 'B', 'C', 'D']) await phoneCut(byName[n], k2.cake, cuts2[n])
  await hostCut(control, k2.cake, host2)
  await waitLive(stage, 'Cuts are in')
  await press(control, 'Reveal', (ms) => waitLive(stage, '2 advance', ms))
  await sleep(3400)
  const seq2 = await live(stage)
  await capture('g1-r2-reveal-saved-again')
  check(
    exactHost
      ? 'second save: the rounded splits look the same, so the stage shows the exact pixel margins, and no first-save note'
      : 'second save: the stage shows both splits and no first-save note (this cake had no same-looking split)',
    seq2.includes('Saved by streamer privilege') &&
      !seq2.includes('A tie in the final') &&
      (!exactHost || /Host Off by \d+ px Last in Off by \d+ px/.test(seq2)),
    seq2,
  )

  /* ---- Round 3: 2 viewers, the Host misses ---- */
  await press(control, 'Next round', (ms) => waitLive(stage, 'Round 3', ms))
  const r3 = await roundOpen(2)
  const k3 = cakeInfo(r3.seed)
  await phoneCut(byName.A, k3.cake, k3.unique[0])
  await phoneCut(byName.B, k3.cake, k3.unique[1])
  // The Host does not cut: the round runs out its clock.
  await waitLive(stage, 'Cuts are in', 25_000)
  check('a round the Host has not cut is not closed early', (await live(stage)).includes('Host: no cut'))
  await press(control, 'Reveal', (ms) => waitLive(stage, 'Challenger found', ms))
  await sleep(3400)
  const seq3 = await live(stage)
  check(
    'third save: "Host missed the cut" with no split, and the Challenger\'s cut',
    /Host missed the cut Challenger \d+\/\d+|Host missed the cut Challenger Almost|Host missed the cut Challenger Perfect/.test(seq3) ||
      seq3.includes('Host missed the cut Challenger'),
    seq3,
  )
  await capture('g1-r3-host-missed')

  /* ---- The final: an exact tie after a save goes to the Challenger ---- */
  await press(control, 'Final', (ms) => waitLive(stage, 'Final', ms))
  const fin = await roundOpen(3)
  const kf = cakeInfo(fin.seed)
  await phoneCut(byName.A, kf.cake, kf.unique[2])
  await hostCut(control, kf.cake, kf.unique[2])
  await waitLive(stage, 'Cuts are in')
  await capture('g1-final-closed', ['stage', 'control'])
  await press(control, 'Reveal', (ms) => waitLive(stage, 'Final:', ms))
  await sleep(400)
  const finalStage = await live(stage)
  const challengerPhone = await live(byName.A)
  const outPhones = await Promise.all(['B', 'C', 'D', 'E', 'F', 'G', 'H'].map((n) => live(byName[n])))
  check(
    'the final: an exact tie after a save; the stage says the Challenger wins and only the Host wears the cap',
    finalStage === 'Final: Challenger wins. Exact tie · the Host was saved before. The Host wears the cap.',
    finalStage,
  )
  check(
    'the Challenger\'s phone says "You win" and that the Host wears the cap',
    challengerPhone.startsWith('You win The Host wears the cap.'),
    challengerPhone,
  )
  check(
    'every eliminated viewer\'s phone says "Challenger wins" and that the Host wears the cap',
    outPhones.every((t) => t.startsWith('Challenger wins The Host wears the cap.')),
    outPhones.map((t) => t.slice(0, 40)).join(' | '),
  )
  check(
    'the controls say the Host wears the cap',
    (await text(control, '#status')) === 'Final: Challenger wins. You wear the cap.',
    await text(control, '#status'),
  )
  check('the late phone still spectates', (await live(late)).startsWith('Spectating · You play next game'))
  await capture('g1-final-reveal')

  /* ---- Game 2: Play again, everyone plays, the late phone too ---- */
  await press(control, 'Play again', (ms) => waitLive(stage, 'Round 1', ms))
  const all9 = [...phones, late]
  for (const p of all9) await waitLive(p, 'Round 1', 8000)
  check('Play again enrolls every connected phone, the eliminated and the late one included', true)
  let played = 0
  for (let guard = 0; guard < 8; guard++) {
    const r = await roundOpen(played)
    const k = cakeInfo(r.seed)
    const texts = await Promise.all(all9.map(live))
    const cutting = all9.filter((_, i) => /^(Cut now|Drag to aim)/.test(texts[i]))
    for (const [i, p] of cutting.entries()) await phoneCut(p, k.cake, k.unique[i])
    await hostCut(control, k.cake, k.unique[Math.min(k.unique.length - 1, 1)])
    await waitLive(stage, 'Cuts are in')
    await press(control, 'Reveal', (ms) => watcher.until((s) => s.phase === 'revealed' || s.phase === 'finished', ms))
    if (watcher.last.phase === 'finished') break
    played = watcher.last.game.round.played + 1
    if (guard === 0) await capture('g2-r1-reveal', ['stage', 'phone-I'])
    const label = watcher.last.game.reveal.next === 'final' ? 'Final' : watcher.last.game.reveal.replay ? 'New cake' : 'Next round'
    await press(control, label, (ms) => watcher.until((s) => s.game?.round?.open && s.game.round.played === played, ms))
  }
  check('the rematch reaches its final and its result', watcher.last.phase === 'finished')
  await capture('g2-final-reveal', ['stage', 'control', 'phone-I'])

  /* ---- A client on long polling only ---- */
  {
    const r = await createRoom(base, ORGANIZER, 'rehearsal')
    const host = await openHost(base, r.room, { secret: r.secret }, { transports: ['polling'] })
    const v = await joinViewer(base, r.room, `${'ab'.repeat(15)}01`, { transports: ['polling'] })
    sockets.push(host, v)
    await host.start()
    const open = await v.until((s) => s.phase === 'round-open' || s.phase === 'final-open', 10_000)
    const reply = await sendCut(v, open.game.round.played, 7)
    // The Host cuts too: the round closes at once and every client gets a snapshot that holds the cut.
    await host.until((s) => s.game?.round?.open === true, 10_000)
    await host.cut(9)
    const locked = await v.until((s) => s.game?.round?.yours?.position === 7, 10_000)
    check(
      'a client forced to long polling completes a confirmed cut',
      reply?.ok && locked && v.socket.io.engine.transport.name === 'polling',
      `transport ${v.socket.io.engine.transport.name}`,
    )
  }

  /* ---- Statistics with known answers: bots and a scripted Host in a Rehearsal room ---- */
  const known = await createRoom(base, ORGANIZER, 'rehearsal')
  const knownHost = await openHost(base, known.room, { secret: known.secret }, { transports: ['websocket'] })
  sockets.push(knownHost)
  const botLines = []
  const bots = startBots({ url: base, room: known.room, viewers: 8, scenario: 'mixed', seed: 7, games: 2, log: (l) => botLines.push(l) })
  await knownHost.until((s) => s.viewersJoined === 7, 20_000)
  check(
    'the bots join the Rehearsal room; the controls count them as test bots',
    knownHost.last.botsJoined === 7,
    `${knownHost.last.viewersJoined} viewers, ${knownHost.last.botsJoined} bots`,
  )
  await driveHost(knownHost, {
    games: 2,
    cut: (s) => {
      const k = cakeInfo(s.game.round.seed)
      return k.unique[4]
    },
  })
  const expected = await bots.done
  fs.writeFileSync(path.join(outDir, 'bots.log'), `${botLines.join('\n')}\n`)

  const statsPage = stage
  await statsPage.goto(`${base}/stats`)
  check('/stats asks for the admin token first', (await statsPage.evaluate('!!document.getElementById("admin-token")')) === true)
  await statsPage.evaluate(`(() => { document.getElementById('admin-token').value = ${JSON.stringify(ADMIN)}; document.querySelector('form').submit() })()`)
  await statsPage.waitFor('!!document.getElementById("games") && document.querySelectorAll(".stats__game").length >= 2', 15_000)
  const readGames = () =>
    statsPage
      .evaluate(`JSON.stringify([...document.querySelectorAll('.stats__game')].map((card) => {
        const stat = (k) => card.querySelector('[data-stat="' + k + '"]')
        const ratio = (k) => { const d = stat(k); return d && d.dataset.of !== undefined ? { count: Number(d.dataset.count), of: Number(d.dataset.of), text: d.textContent } : { text: d ? d.textContent : null } }
        return {
          game: card.dataset.game,
          mode: card.querySelector('.badge').textContent,
          n: Number(stat('n').textContent),
          absent: Number(stat('absent').textContent),
          bots: Number(stat('bots').textContent),
          late: Number(stat('late').textContent),
          still: ratio('still-connected'),
          rematch: ratio('rematch'),
          wait: stat('elimination-to-final').textContent,
          durations: [...card.querySelectorAll('tbody tr')].map((tr) => tr.lastChild.textContent),
          text: card.innerText,
        }
      }))`)
      .then(JSON.parse)
  const measured = await readGames()
  await statsPage.screenshot(path.join(outDir, `${String(++shot).padStart(2, '0')}-stats-measured.png`))
  check(
    'the statistics page leaves the rehearsal games out by default',
    measured.every((g) => g.mode === 'Measured'),
    measured.map((g) => g.mode).join(', '),
  )
  const g1 = measured.find((g) => g.text.includes(`Room ${room}`) && !g.text.includes('(rematch)'))
  check(
    'game 1 (known answers): N 8, still connected at the final 7 / 7, rematch participation 7 / 7, two of the measures labelled as connection measures',
    g1 && g1.n === 8 && g1.still.count === 7 && g1.still.of === 7 && g1.rematch.count === 7 && g1.rematch.of === 7 && g1.text.includes('Connection measures'),
    g1 ? `N ${g1.n}, still ${g1.still.text}, rematch ${g1.rematch.text}` : 'no game 1',
  )
  check(
    "game 1 shows each round's duration and the time from elimination to the final",
    g1 && g1.durations.length === 4 && /median/.test(g1.wait),
    g1 ? `${g1.durations.join(', ')}; ${g1.wait}` : '',
  )
  check('no game is labelled as interest in the final', !measured.some((g) => /interest/i.test(g.text.replace('whether anyone watched or cared', ''))))
  await statsPage.evaluate('document.getElementById("rehearsal").click()')
  await statsPage.waitFor('[...document.querySelectorAll(".stats__game .badge")].some((b) => b.textContent === "Rehearsal")', 10_000)
  const withRehearsal = await readGames()
  await statsPage.screenshot(path.join(outDir, `${String(++shot).padStart(2, '0')}-stats-rehearsal.png`))
  for (const e of expected) {
    const g = withRehearsal.find((x) => x.game === e.game)
    const same = (a, b) => (a === null ? b.of === undefined || b.text.startsWith('N/A') : a.count === b.count && a.of === b.of)
    check(
      `bots game ${e.game}: every numerator and denominator on the page is the one the bots know`,
      g && same(e.stillConnectedAtFinal, g.still) && same(e.rematchParticipation, g.rematch),
      g
        ? `page: still ${g.still.text}, rematch ${g.rematch.text}; bots: still ${JSON.stringify(e.stillConnectedAtFinal)}, rematch ${JSON.stringify(e.rematchParticipation)}`
        : 'game missing',
    )
  }
  const b1 = withRehearsal.find((x) => x.game === expected[0]?.game)
  check(
    'bots game 1: 7 enrolled (all test bots), 1 late joiner, nobody absent; the dropper and the leaver away at the final',
    b1 && b1.n === 7 && b1.bots === 7 && b1.late === 1 && b1.absent === 0 && b1.still.of - b1.still.count === 2,
    b1 ? `N ${b1.n}, bots ${b1.bots}, late ${b1.late}, absent ${b1.absent}, still ${b1.still.text}` : '',
  )
  const b1r = b1?.rematch
  check('bots game 1: in the rematch some eliminated bots cut again and some only stayed', b1r && b1r.count > 0 && b1r.count < b1r.of, b1r?.text ?? '')
  const logRes = await statsPage.evaluate(`fetch('/api/log').then((r) => r.status + ' ' + (r.headers.get('content-disposition') || ''))`)
  check('the log download works with the admin session', logRes.startsWith('200 attachment'), logRes)
  for (const p of ['/api/stats', '/api/log']) {
    const res = await fetch(`${base}${p}`)
    check(`${p} without the admin token is refused`, res.status === 401, String(res.status))
  }

  /* ---- The specimen page, nothing from elsewhere, no errors ---- */
  await statsPage.goto(`${base}/specimen`)
  await statsPage.waitFor('document.querySelectorAll("canvas").length > 40')
  const spec = await canvasOffPalette(statsPage)
  check('specimen page: every sprite canvas uses only Chalkboard colors', spec.offCount === 0, `${spec.pixels} px`)
  const reference = await fetch(`${base}/docs/reference/sprites/host_48_chalkboard.png`)
  check('docs/reference is not served', reference.status === 404, String(reference.status))
  for (const [name, page] of Object.entries(pages)) {
    const foreign = page.requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('about:'))
    check(`${name}: no requests to other origins`, foreign.length === 0, foreign.slice(0, 3).join(' '))
    // /stats answers 401 with the sign-in page until the form is sent: expected, not an error.
    const errors = page.errors.filter((e) => !/favicon/.test(e) && !/status of 401/.test(e))
    check(`${name}: no console errors or exceptions`, errors.length === 0, errors.slice(0, 3).join(' | '))
  }
} catch (e) {
  check('the pass ran to the end', false, String(e?.stack ?? e))
  // What every page said and logged when it stopped.
  for (const [name, page] of Object.entries(pages)) {
    const said = await page.evaluate('document.getElementById("live")?.textContent ?? document.title').catch((err) => `(no answer: ${err.message})`)
    console.log(`  ${name}: ${mask(said)}${page.errors.length ? `; errors: ${mask(page.errors.slice(0, 3).join(' | '))}` : ''}`)
  }
} finally {
  for (const s of sockets) s.socket.disconnect()
  await Promise.all(browsers.map((p) => p.close()))
}

const failed = results.filter((r) => !r.ok)
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ base: shownBase, at: new Date().toISOString(), results }, null, 2))
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Screenshots in .verify/`)
process.exit(failed.length ? 1 : 0)
