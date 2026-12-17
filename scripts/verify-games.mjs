/**
 * The headless browser pass of the "one foundation" work, against a running server:
 *
 *   VERIFY_ORGANIZER_TOKEN=... VERIFY_ADMIN_TOKEN=... npm run verify:games -- <baseUrl> [--data <LOG_DIR>] [--only B,D]
 *
 * The tokens come from the environment and are never printed; a base address other than localhost
 * is not printed either. The server must run with APP_ENV=dev (the Try page, playlists, test bots). Part C needs a server started with ALLOW_TEST_CLOCK=1 (it moves the solo
 * clock and sets it back to 0 at the end). Part F needs `--data`: the server's data folder, read
 * only; without it part F is reported as not run. `--only` runs some parts: against a deployment B
 * and D leave its statistics and its visibility setting alone (Rehearsal and Try rooms only).
 *
 * A. A Party session with four named players, two with the same name ("Anna (2)"), playing a
 *    playlist of all three games: a round with a tie and a "No entry", then the final standings;
 *    the names never reach the event log.
 * B. A Stream session of Half Baked with eight server-run bots added from the controls, played by
 *    the Host on the pad to the final.
 * C. A solo run of each solo game across three dates: each day's next step opens on the next date,
 *    and the solo statistics count it (started, finished, back later, next started, next finished).
 * D. The Try page: one seed played twice with a different own input (solo: the same task, a
 *    different result) and a Try room played twice (the bots choose the same, only your entry moves).
 * E. A mixed Party session in which the upcoming game is hidden after the start: the session plays
 *    it and finishes; a new session cannot pick it (/host, room creation, Play again).
 * F. The hidden game's folder removed in a temporary copy (under .tmp/, git-ignored) started on a
 *    copy of the data folder: the rest of the app works and the history is still readable.
 *
 * Every browser and the temporary server are this script's own: they are closed by their handles
 * (the browsers' process ids), never by name. Screenshots in .verify/games/ (git-ignored).
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, sleep } from './lib/cdp.mjs'
import { cakeInfo, dragCut, hostCut, live, phoneCut, waitLive } from './lib/pages.mjs'

const { createRoom, openStage } = await import('./lib/clients.ts')

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const args = process.argv.slice(2)
const dataAt = args.indexOf('--data')
const dataDir = dataAt >= 0 ? args[dataAt + 1] : null
// --only B,D runs those parts (against a deployment: parts that leave its statistics and visibility alone).
const onlyAt = args.indexOf('--only')
const only = onlyAt >= 0 ? new Set((args[onlyAt + 1] ?? '').toUpperCase().split(',')) : null
const part = (letter) => !only || only.has(letter)
const valueAt = new Set([dataAt + 1, onlyAt + 1].filter((i) => i > 0))
const base = (args.find((a, i) => !a.startsWith('--') && !valueAt.has(i)) ?? process.env.VERIFY_BASE ?? 'http://localhost:8090').replace(/\/+$/, '')
const ORGANIZER = process.env.VERIFY_ORGANIZER_TOKEN ?? ''
const ADMIN = process.env.VERIFY_ADMIN_TOKEN ?? ''
if (!ORGANIZER || !ADMIN) {
  console.error('Set VERIFY_ORGANIZER_TOKEN and VERIFY_ADMIN_TOKEN (the server ORGANIZER_TOKEN and ADMIN_TOKEN).')
  process.exit(2)
}
const origin = new URL(base).origin
const local = ['localhost', '127.0.0.1'].includes(new URL(base).hostname)
const mask = (s) => (local ? String(s) : String(s).split(origin).join('<server>').split(new URL(base).host).join('<server>'))
const outDir = path.join(ROOT, '.verify', 'games')
fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir, { recursive: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: mask(detail) })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${mask(detail)})` : ''}`)
}
const notRun = (name, why) => {
  results.push({ name, ok: true, notRun: why })
  console.log(`NOT RUN  ${name}  (${why})`)
}

const browsers = []
const sockets = []
const pages = {}
let shot = 0
const snap = async (page, name) => {
  await sleep(300)
  await page.screenshot(path.join(outDir, `${String(++shot).padStart(2, '0')}-${name}.png`))
}
async function open(name, o) {
  const p = await launch(o)
  browsers.push(p)
  pages[name] = p
  return p
}
const PHONE = { width: 360, height: 800, dpr: 2, mobile: true }
const STAGE = { width: 1280, height: 720 }

async function api(p, o = {}) {
  const r = await fetch(`${base}${p}`, {
    method: o.method ?? (o.body === undefined ? 'GET' : 'POST'),
    headers: { ...(o.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(o.admin ? { Authorization: `Bearer ${ADMIN}` } : {}) },
    ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }),
  })
  const text = await r.text()
  let body = null
  try {
    body = JSON.parse(text)
  } catch {
    body = text
  }
  return { status: r.status, body }
}

const js = (v) => JSON.stringify(v)
/** Clicks the first enabled element matching `sel` whose text starts with `label`. */
const clickText = (page, sel, label) =>
  page.evaluate(
    `(() => { const e = [...document.querySelectorAll(${js(sel)})].find((b) => b.textContent.trim().startsWith(${js(label)}) && !b.disabled); if (!e) return false; e.click(); return true })()`,
  )
const clickSel = (page, sel, i = 0) =>
  page.evaluate(`(() => { const e = document.querySelectorAll(${js(sel)})[${i}]; if (!e) return false; e.click(); return true })()`)
const primaryText = (control) => control.evaluate('document.getElementById("primary")?.hidden ? "" : (document.getElementById("primary")?.textContent ?? "")')

/** Presses the control's action button (whatever it says) until `done` holds; the server ignores presses during its cooldown. */
async function advance(control, done, ms = 15_000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const label = await primaryText(control)
    if (label && (await control.evaluate('!document.getElementById("primary").disabled'))) await control.evaluate('document.getElementById("primary").click()')
    for (let i = 0; i < 10; i++) {
      if (await done()) return true
      await sleep(150)
    }
  }
  return false
}

async function signIn(page, pathName) {
  await page.goto(`${base}${pathName}`)
  await page.waitFor('document.getElementById("admin-token") !== null', 10_000)
  await page.evaluate(`(() => { document.getElementById('admin-token').value = ${js(ADMIN)}; document.querySelector('form').submit() })()`)
}

/** A Judge's Rule round on a room phone (#input) or the pad: call, answer the three final cards, lock. */
async function judgeRound(page, host, answers) {
  await page.waitFor(`document.querySelector("${host} .judge-call") !== null`, 15_000)
  await clickText(page, `${host} button`, 'Call it')
  await page.waitFor(`document.querySelectorAll("${host} .judge-final").length === 3`, 8000)
  for (const [i, yes] of answers.entries()) {
    await page.evaluate(`document.querySelectorAll("${host} .judge-final")[${i}].querySelectorAll("button")[${yes ? 0 : 1}].click()`)
    await sleep(120)
  }
  await clickText(page, `${host} button`, 'Lock my answers')
}

/** A Think Like Everyone Else vote on a room phone: picture `i`, then "Vote for ...". */
async function vote(page, i) {
  await page.waitFor('document.querySelectorAll("#input .ta-pic").length === 9', 15_000)
  await clickSel(page, '#input .ta-pic', i)
  await sleep(150)
  await clickText(page, '#input button', 'Vote for')
}

const stageLive = (p) => live(p)

/**
 * One solo play of The Judge's Rule on a page with the solo play's hosts (#play, #result): the
 * solo page or the Try page. Asks about a card, calls, gives a theory (or skips it in the
 * practice), answers the three final cards, and answers the question after the lock. Returns the
 * result's headline.
 */
async function judgeSolo(page, practice) {
  await page.waitFor('document.querySelector("#play .judge-card") !== null', 10_000)
  await clickSel(page, '#play .judge-card')
  await sleep(300)
  await clickText(page, '#play button', 'Call it')
  await sleep(300)
  if (practice) await clickText(page, '#play button', 'Skip')
  else {
    await page.evaluate('(() => { const t = document.getElementById("judge-theory"); t.value = "dots"; t.dispatchEvent(new Event("input")) })()')
    await clickText(page, '#play button', 'Next')
  }
  await page.waitFor('document.querySelectorAll("#play .judge-final").length === 3', 8000)
  for (let i = 0; i < 3; i++) {
    await page.evaluate(`document.querySelectorAll("#play .judge-final")[${i}].querySelectorAll("button")[${i % 2}].click()`)
    await sleep(120)
  }
  if (practice) await clickText(page, '#play button', 'Show the verdicts')
  else {
    await clickText(page, '#play button', 'Lock my answers')
    await page.waitFor('document.querySelector("#result .judge-reason") !== null', 10_000)
    await clickText(page, '#result button', 'I guessed')
  }
  await page.waitFor('document.querySelector("#result .judge-headline") !== null', 15_000)
  return page.evaluate('document.querySelector("#result .judge-headline").textContent')
}

/** The Try page, signed in, shared by parts D and E. */
let tryPage = null
async function tryPageReady() {
  if (!tryPage) {
    tryPage = await open('try', PHONE)
    await signIn(tryPage, '/try')
    await tryPage.waitFor('document.querySelectorAll(".try__game").length >= 3', 10_000)
  }
  return tryPage
}

try {
  console.log(`Base: ${local ? base : 'the server (address not printed)'}${only ? `; parts ${[...only].join(', ')}` : ''}`)

  /* ---------- A. Party: four named players, a duplicate name, all three games ---------- */
  if (part('A')) {
    const playlist = ['half-baked', 'judge-rule', 'think-alike']
    const room = await createRoom(base, ORGANIZER, 'measured', { preset: 'party', playlist })
    const obs = await openStage(base, room.room, { transports: ['websocket'] })
    sockets.push(obs)
    const stage = await open('A-stage', STAGE)
    await stage.goto(`${base}/stage/${room.room}`)
    const ctl = await open('A-control', PHONE)
    await ctl.goto(`${base}/control/${room.room}#k=${room.secret}`)
    const NAMES = ['Anna', 'Bo', 'Anna', 'Cid']
    const phones = []
    for (const [i, n] of NAMES.entries()) {
      const p = await open(`A-phone-${n}${i === 2 ? '2' : ''}`, PHONE)
      await p.goto(`${base}/${room.room}`)
      await p.waitFor('!document.getElementById("name-form").hidden', 10_000)
      await p.evaluate(`(() => { document.getElementById('name').value = ${js(n)}; document.querySelector('#name-form button').click() })()`)
      await sleep(250)
      phones.push(p)
    }
    await obs.until((s) => (s.names ?? []).length === 4, 10_000)
    check('A. Party: four names, the duplicate shown with a visible number', js(obs.last.names) === js(['Anna', 'Bo', 'Anna (2)', 'Cid']), js(obs.last.names))
    await waitLive(stage, 'Anna (2)', 10_000).catch(() => undefined)
    check('A. the TV stage lists "Anna (2)" in the lobby', (await stageLive(stage)).includes('Anna (2)'))
    await snap(stage, 'A-stage-lobby')

    check('A. Start', await advance(ctl, async () => obs.last?.phase === 'round-open'))
    // Round 1, Half Baked: Anna and Anna (2) cut at the same column (a tie), Cid worse, Bo makes no entry.
    const k = cakeInfo(obs.last.game.round.seed)
    await phoneCut(phones[0], k.cake, k.unique[3])
    await phoneCut(phones[2], k.cake, k.unique[3])
    await phoneCut(phones[3], k.cake, k.unique[12])
    await obs.until((s) => s.phase === 'round-closed', 30_000)
    check('A. Reveal round 1', await advance(ctl, async () => obs.last?.phase === 'revealed'))
    const rv1 = obs.last.game.points.reveal
    const row = (label) => rv1.rows.find((r) => r.label === label)
    check(
      'A. round 1: Anna and Anna (2) tie for first and share the points',
      row('Anna')?.place === 1 && row('Anna (2)')?.place === 1 && row('Anna')?.points === '2.5' && row('Anna (2)')?.points === '2.5',
      js(rv1.rows.map((r) => [r.label, r.place, r.points])),
    )
    check(
      'A. round 1: Bo has "No entry", below every entry, with 0 points',
      row('Bo')?.place === null && row('Bo')?.points === '0' && rv1.rows.at(-1)?.label === 'Bo',
    )
    // The painted Party TV tells a round in beats; the full result comes with the verdict.
    await waitLive(stage, 'Bo no entry', 10_000).catch(() => undefined)
    const said = await stageLive(stage)
    check(
      'A. the stage says it: "Anna +2.5, Anna (2) +2.5 ... Bo no entry"',
      said.includes('Anna +2.5') && said.includes('Anna (2) +2.5') && said.includes('Bo no entry'),
      said,
    )
    await snap(stage, 'A-stage-round1')
    const boSaid = await live(phones[1])
    check('A. Bo\'s phone says "No entry"', /no entry/i.test(boSaid), boSaid)
    await snap(phones[1], 'A-phone-bo-round1')

    // Round 2, The Judge's Rule: everyone calls and answers.
    check("A. Next round (The Judge's Rule)", await advance(ctl, async () => obs.last?.phase === 'round-open' && obs.last.game.round.game === 'judge-rule'))
    for (const [i, p] of phones.entries()) await judgeRound(p, '#input', [i % 2 === 0, true, i === 3])
    await obs.until((s) => s.phase === 'round-closed', 30_000)
    check('A. Reveal round 2', await advance(ctl, async () => obs.last?.phase === 'revealed'))
    await sleep(3000)
    await snap(stage, 'A-stage-round2')

    // Round 3, Think Like Everyone Else: three pick the same picture.
    check(
      'A. Next round (Think Like Everyone Else)',
      await advance(ctl, async () => obs.last?.phase === 'round-open' && obs.last.game.round.game === 'think-alike'),
    )
    for (const [i, p] of phones.entries()) await vote(p, i === 3 ? 1 : 0)
    await obs.until((s) => s.phase === 'round-closed', 30_000)
    check('A. Reveal round 3', await advance(ctl, async () => obs.last?.phase === 'revealed'))
    check('A. round 3 counted (four votes, three needed)', obs.last.game.points.reveal.counted === true)
    await snap(stage, 'A-stage-round3')
    check('A. Final standings', await advance(ctl, async () => obs.last?.phase === 'finished'))
    const end = obs.last.game.points.end
    check('A. the end names the winner first (or joint winners)', end?.winners?.length > 0, js(end))
    await sleep(2500)
    await snap(stage, 'A-stage-end')
    for (const [i, p] of phones.entries()) await snap(p, `A-phone-end-${i}`)
    const logText = (await api('/api/log', { admin: true })).body
    check('A. no name reaches the event log', typeof logText === 'string' && !logText.includes('Anna') && !logText.includes('"Cid"'))
  }

  /* ---------- B. Stream: Half Baked with eight server-run bots ---------- */
  if (part('B')) {
    const room = await createRoom(base, ORGANIZER, 'rehearsal', { preset: 'stream', playlist: ['half-baked'] })
    const obs = await openStage(base, room.room, { transports: ['websocket'] })
    sockets.push(obs)
    const stage = await open('B-stage', STAGE)
    await stage.goto(`${base}/stage/${room.room}`)
    const ctl = await open('B-control', PHONE)
    await ctl.goto(`${base}/control/${room.room}#k=${room.secret}`)
    await ctl.waitFor('!document.getElementById("bots").hidden', 10_000)
    await ctl.evaluate(`(() => { document.getElementById('bot-count').value = '8'; document.getElementById('bots-button').click() })()`)
    await obs.until((s) => s.botsJoined === 8, 10_000)
    check('B. "Add test bots" on the controls: eight server-run bots joined', obs.last.botsJoined === 8 && obs.last.viewersJoined === 8)
    await waitLive(stage, '8 test bots', 10_000).catch(() => undefined)
    check('B. the stage says they are test bots', (await stageLive(stage)).includes('8 test bots'), await stageLive(stage))
    await snap(ctl, 'B-control-bots')
    check('B. Start', await advance(ctl, async () => obs.last?.phase === 'round-open'))
    let rounds = 0
    for (let guard = 0; guard < 12 && obs.last.phase !== 'finished'; guard++) {
      await obs.until((s) => s.phase === 'round-open' || s.phase === 'final-open', 20_000)
      const k = cakeInfo(obs.last.game.round.seed)
      await hostCut(ctl, k.cake, k.unique[2])
      await obs.until((s) => s.phase === 'round-closed' || s.phase === 'final-closed', 30_000)
      rounds++
      await advance(ctl, async () => obs.last?.phase === 'revealed' || obs.last?.phase === 'finished')
      if (obs.last.phase === 'finished') break
      await sleep(1200)
      await advance(ctl, async () => obs.last?.phase === 'round-open' || obs.last?.phase === 'final-open')
    }
    const final = obs.last.game?.final
    check('B. played to the final with the bots', obs.last.phase === 'finished' && !!final, `${rounds} rounds; ${final ? final.winner : 'no final'}`)
    check('B. all eight bots were in the game', obs.last.game?.n === 8 && obs.last.game?.bots === 8)
    await sleep(1500)
    await snap(stage, 'B-stage-final')
  }

  /* ---------- C. Solo: each solo game across three dates ---------- */
  if (part('C')) {
    const reset = await api('/api/admin/clock', { body: { days: 0 }, admin: true })
    if (reset.status !== 200) {
      check('C. the server allows the test clock (ALLOW_TEST_CLOCK=1) for the solo run across dates', false, String(reset.status))
    } else {
      const games = (await api('/api/games')).body.games.filter((g) => g.modes.includes('solo'))
      check('C. the solo games are listed', games.length >= 2, games.map((g) => g.id).join(', '))
      const before = (await api('/api/stats', { admin: true })).body.solo
      const phone = await open('C-phone', PHONE)
      const home = async () => {
        await phone.goto(`${base}/`)
        await phone.waitFor('document.querySelectorAll("#solo .solo").length > 0', 10_000)
        return JSON.parse(
          await phone.evaluate(
            'JSON.stringify([...document.querySelectorAll("#solo .solo")].map((s) => [s.querySelector("h2").textContent, [...s.querySelectorAll(".solo__step")].map((li) => li.textContent)]))',
          ),
        )
      }
      const stepsOf = (list, title) => list.find(([t]) => t === title)?.[1] ?? []
      /** Plays one step of a game on the solo page; returns what the result says. */
      const playStep = async (game, step) => {
        await phone.goto(`${base}/solo/${game}/${step}`)
        if (game === 'half-baked') {
          await phone.waitFor('document.querySelector("#play canvas") !== null', 10_000)
          await dragCut(phone, '#play canvas', 180, 80 + step * 4, 150, { x: 90, y: 288 })
          await phone.waitFor('!document.getElementById("after").hidden', 10_000)
          return live(phone)
        }
        await phone.waitFor('document.querySelector("#play .judge-card") !== null', 10_000)
        return judgeSolo(phone, (await phone.evaluate('document.getElementById("where").textContent')).includes('Practice'))
      }
      const plan = [
        // Day 1: Half Baked's first cake; The Judge's Rule's practice, which opens puzzle 1 at once.
        {
          day: 0,
          steps: [
            ['half-baked', 0],
            ['judge-rule', 0],
            ['judge-rule', 1],
          ],
        },
        {
          day: 1,
          steps: [
            ['half-baked', 1],
            ['judge-rule', 2],
          ],
        },
        {
          day: 2,
          steps: [
            ['half-baked', 2],
            ['judge-rule', 3],
          ],
        },
      ]
      for (const { day, steps } of plan) {
        await api('/api/admin/clock', { body: { days: day }, admin: true })
        const list = await home()
        if (day > 0) {
          check(
            `C. day ${day + 1}: the next step of each game is open`,
            steps.every(([g, s]) => /Play$/.test(stepsOf(list, games.find((x) => x.id === g)?.title)[s] ?? '')),
          )
        }
        for (const [g, s] of steps) {
          const said = await playStep(g, s)
          check(`C. day ${day + 1}: ${g} step ${s + 1} played to its result`, said.length > 0, said.slice(0, 80))
          if (day === 0 && s === 0) await snap(phone, `C-${g}-day1`)
        }
        const after = await home()
        const hb = stepsOf(after, games.find((x) => x.id === 'half-baked')?.title)
        check(
          `C. day ${day + 1}: Half Baked's next step waits for tomorrow`,
          (hb[plan[day].steps[0][1] + 1] ?? '').includes('Opens tomorrow'),
          hb.slice(0, 4).join(' | '),
        )
      }
      await snap(phone, 'C-home-day3')
      const afterStats = (await api('/api/stats', { admin: true })).body.solo
      const delta = (list0, list1, game, step, key) => {
        const get = (l) => l.find((g) => g.minigame === game)?.steps.find((s) => s.step === step)?.[key] ?? 0
        return get(list1) - get(list0)
      }
      for (const [game, steps] of [
        ['half-baked', [0, 1]],
        ['judge-rule', [1, 2]],
      ]) {
        for (const step of steps) {
          const d = ['started', 'finished', 'returnedLater', 'startedNext', 'finishedNext'].map((key) => delta(before, afterStats, game, step, key))
          check(
            `C. solo statistics, ${game} step ${step + 1}: +1 started, finished, back later, next started, next finished`,
            d.every((x) => x === 1),
            d.join(', '),
          )
        }
      }
      await api('/api/admin/clock', { body: { days: 0 }, admin: true })
    }
  }

  /* ---------- D. The Try page: one seed twice, a different own input ---------- */
  if (part('D')) {
    const tryPage = await tryPageReady()
    check('D. /try asks for the admin token, then lists every game', true)
    const pick = (game, role) => `document.querySelector('[data-game="${game}"] [data-role="${role}"]')`
    const trySolo = async (vx) => {
      await tryPage.waitFor('document.querySelector("#play canvas") !== null', 10_000)
      await dragCut(tryPage, '#play canvas', 180, vx, 150, { x: 90, y: 288 })
      await tryPage.waitFor('!document.getElementById("after").hidden', 10_000)
      return live(tryPage)
    }
    await tryPage.evaluate(
      `(() => { const s = ${pick('half-baked', 'step')}; s.value = 'seed'; s.dispatchEvent(new Event('change')); ${pick('half-baked', 'seed')}.value = '4242'; ${pick('half-baked', 'try-solo')}.click() })()`,
    )
    const first = await trySolo(70)
    await snap(tryPage, 'D-try-solo-1')
    await clickText(tryPage, '#after button', 'Play this round again')
    await tryPage.waitFor('document.getElementById("after").hidden', 5000)
    const second = await trySolo(112)
    await snap(tryPage, 'D-try-solo-2')
    const parts = (s) => ({ seed: s.match(/^Seed \d+/)?.[0], mine: s.match(/Your cut: [^B]+/)?.[0]?.trim(), best: s.match(/Best cut: .+$/)?.[0] })
    const a = parts(first)
    const b = parts(second)
    check(
      'D. solo: the same seed twice gives the same task (the same best cut)',
      a.seed === 'Seed 4242' && b.seed === 'Seed 4242' && a.best && a.best === b.best,
      `${a.best} | ${b.best}`,
    )
    check('D. solo: a different own input gives a different result', !!a.mine && a.mine !== b.mine, `${a.mine} | ${b.mine}`)
    await clickText(tryPage, '#after button', 'Back to the games')
    await tryPage.waitFor('!document.getElementById("home").hidden && document.querySelectorAll(".try__game").length >= 3', 10_000)
    await sleep(800)

    // The Judge's Rule, tried solo on its practice step, then again.
    await tryPage.evaluate(`${pick('judge-rule', 'try-solo')}.click()`)
    const judged = await judgeSolo(tryPage, true)
    check("D. The Judge's Rule tried solo (practice) to its result", judged.length > 0, judged)
    await tryPage.waitFor('!document.getElementById("after").hidden', 10_000)
    await clickText(tryPage, '#after button', 'Play this round again')
    const again = await judgeSolo(tryPage, true)
    check("D. The Judge's Rule: the same step again, played from the start", again.length > 0, again)
    await snap(tryPage, 'D-try-judge')
    await clickText(tryPage, '#after button', 'Back to the games')
    await tryPage.waitFor('!document.getElementById("home").hidden && document.querySelectorAll(".try__game").length >= 3', 10_000)
    await sleep(800)

    // A Try room of Think Like Everyone Else on seed 99 with three bots, played twice.
    await tryPage.evaluate(`(() => { ${pick('think-alike', 'seed')}.value = '99'; ${pick('think-alike', 'try-room')}.click() })()`)
    await tryPage.waitFor('!document.getElementById("room").hidden', 10_000)
    const hrefs = JSON.parse(
      await tryPage.evaluate(
        'JSON.stringify(Object.fromEntries([...document.querySelectorAll("#room a")].map((a) => [a.dataset.role, a.getAttribute("href")])))',
      ),
    )
    const code = await tryPage.evaluate('document.getElementById("room").dataset.room')
    const obs = await openStage(base, code, { transports: ['websocket'] })
    sockets.push(obs)
    const ctl = await open('D-control', PHONE)
    await ctl.goto(`${base}${hrefs.controls}`)
    const phone = await open('D-phone', PHONE)
    await phone.goto(`${base}${hrefs.player}`)
    await obs.until((s) => s.viewersJoined === 4, 10_000)
    const playOnce = async (picture) => {
      await vote(phone, picture)
      await obs.until((s) => s.phase === 'round-closed', 30_000)
      await advance(ctl, async () => obs.last?.phase === 'revealed')
      return obs.last.game.points.reveal.rows
    }
    check('D. Try room: Start', await advance(ctl, async () => obs.last?.phase === 'round-open'))
    check('D. Try room: the first round plays the chosen seed', obs.last.game.round.seed === 99)
    const rows1 = await playOnce(0)
    const gameId = obs.last.game.id
    await clickSel(ctl, '#try-again')
    await obs.until((s) => s.phase === 'round-open' && s.game.id !== gameId, 10_000)
    check('D. Try room: "Play this round again" starts the same round over', obs.last.game.round.seed === 99)
    const rows2 = await playOnce(1)
    await snap(phone, 'D-try-room-phone')
    const bots = (rows) => js(rows.filter((r) => r.label.startsWith('Bot')).map((r) => [r.label, r.entry?.picture]))
    const mine = (rows) => rows.find((r) => !r.label.startsWith('Bot'))?.entry?.picture
    check('D. Try room: the bots chose the same both times', bots(rows1) === bots(rows2), bots(rows1))
    check('D. Try room: your own entry is the only one that changed', mine(rows1) !== mine(rows2), `${mine(rows1)} then ${mine(rows2)}`)
    await clickText(tryPage, '#room button', 'Back to the games')
    await tryPage.waitFor('!document.getElementById("home").hidden', 10_000)
  }

  /* ---------- E. A mixed Party session: the upcoming game hidden after the start ---------- */
  let hiddenSession = null
  if (part('E')) {
    const room = await createRoom(base, ORGANIZER, 'rehearsal', { preset: 'party', playlist: ['half-baked', 'think-alike'] })
    const obs = await openStage(base, room.room, { transports: ['websocket'] })
    sockets.push(obs)
    const ctl = await open('E-control', PHONE)
    await ctl.goto(`${base}/control/${room.room}#k=${room.secret}`)
    const phone = await open('E-phone', PHONE)
    await phone.goto(`${base}/${room.room}`)
    await phone.waitFor('!document.getElementById("name-form").hidden', 10_000)
    await phone.evaluate(`(() => { document.getElementById('name').value = 'Eve'; document.querySelector('#name-form button').click() })()`)
    await ctl.waitFor('!document.getElementById("bots").hidden', 10_000)
    await ctl.evaluate(`(() => { document.getElementById('bot-count').value = '3'; document.getElementById('bots-button').click() })()`)
    await obs.until((s) => s.botsJoined === 3 && s.viewersJoined === 4, 10_000)
    check('E. Start (Half Baked, then Think Like Everyone Else)', await advance(ctl, async () => obs.last?.phase === 'round-open'))
    hiddenSession = obs.last.game.id
    // Hidden on the Try page while the first round is played.
    const tryPage = await tryPageReady()
    await tryPage.waitFor(`document.querySelector('[data-game="think-alike"] .badge') !== null`, 10_000)
    if ((await tryPage.evaluate(`document.querySelector('[data-game="think-alike"] .badge').textContent`)) === 'Visible') {
      await clickSel(tryPage, '[data-game="think-alike"] [data-role="visible"]')
    }
    await tryPage.waitFor(`document.querySelector('[data-game="think-alike"] .badge').textContent === "Hidden"`, 5000)
    const listed = (await api('/api/games')).body.games.map((g) => g.id)
    check('E. hidden on the Try page during the session: no longer listed', !listed.includes('think-alike'), listed.join(', '))
    const k = cakeInfo(obs.last.game.round.seed)
    await phoneCut(phone, k.cake, k.unique[1])
    await obs.until((s) => s.phase === 'round-closed', 30_000)
    await advance(ctl, async () => obs.last?.phase === 'revealed')
    check(
      'E. the running session goes on to the hidden game',
      await advance(ctl, async () => obs.last?.phase === 'round-open' && obs.last.game.round.game === 'think-alike'),
    )
    await vote(phone, 2)
    await obs.until((s) => s.phase === 'round-closed', 30_000)
    await advance(ctl, async () => obs.last?.phase === 'revealed')
    check("E. the hidden game's round is revealed", obs.last.game.points.reveal?.game === 'think-alike')
    check('E. the running session finishes', await advance(ctl, async () => obs.last?.phase === 'finished'))
    // A new session cannot pick it.
    await ctl.waitFor('(document.getElementById("primary")?.textContent ?? "").startsWith("Play again")', 10_000)
    await clickSel(ctl, '#primary')
    await ctl.waitFor('(document.getElementById("hint")?.textContent ?? "").includes("hidden")', 8000).catch(() => undefined)
    const hint = await ctl.evaluate('document.getElementById("hint").textContent')
    check(
      'E. Play again (a new session) is refused: "A game in this playlist is hidden now"',
      hint.includes('hidden now') && obs.last.phase === 'finished',
      hint,
    )
    await snap(ctl, 'E-control-refused')
    const host = await open('E-host', { width: 1280, height: 900 })
    await host.goto(`${base}/host`)
    await host.waitFor('document.querySelectorAll("#game option").length >= 1', 10_000)
    await host.evaluate(
      `(() => { const r = document.querySelector('input[name="preset"][value="party"]'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })) })()`,
    )
    await sleep(300)
    const options = JSON.parse(await host.evaluate('JSON.stringify([...document.querySelectorAll("#game option")].map((o) => o.value))'))
    check('E. /host does not offer the hidden game', !options.includes('think-alike') && options.length > 0, options.join(', '))
    const refused = await api('/api/rooms', { body: { organizerToken: ORGANIZER, mode: 'rehearsal', preset: 'party', playlist: ['think-alike'] } })
    check('E. creating a room with the hidden game is refused', refused.status === 400, String(refused.status))
  }

  /* ---------- F. The hidden game's folder removed in a temporary copy ---------- */
  if (!part('F')) {
    // Not asked for.
  } else if (!dataDir) notRun('F. the history after the game folder is removed', 'no --data folder given')
  else if (!local) notRun('F. the history after the game folder is removed', 'only against a local server')
  else {
    const tmp = path.join(ROOT, '.tmp')
    fs.mkdirSync(tmp, { recursive: true })
    const copy = fs.mkdtempSync(path.join(tmp, 'verify-games-'))
    let child = null
    try {
      const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
        .split('\0')
        .filter((f) => f && !f.startsWith('games/think-alike/') && fs.existsSync(path.join(ROOT, f)))
      for (const f of files) {
        fs.mkdirSync(path.dirname(path.join(copy, f)), { recursive: true })
        fs.copyFileSync(path.join(ROOT, f), path.join(copy, f))
      }
      fs.mkdirSync(path.join(copy, 'data'))
      for (const f of ['events.jsonl', 'solo.jsonl', 'visibility.json']) {
        if (fs.existsSync(path.join(dataDir, f))) fs.copyFileSync(path.join(dataDir, f), path.join(copy, 'data', f))
      }
      check('F. a temporary copy without games/think-alike', !fs.existsSync(path.join(copy, 'games', 'think-alike')))
      execFileSync(
        process.execPath,
        ['--experimental-strip-types', '--no-warnings', path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--configLoader', 'native'],
        {
          cwd: path.join(copy, 'client'),
          stdio: 'ignore',
        },
      )
      check('F. the copy builds without the game', fs.existsSync(path.join(copy, 'client', 'dist', 'index.html')))
      child = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', 'server/src/main.ts'], {
        cwd: copy,
        env: {
          ...process.env,
          APP_ENV: 'dev',
          PORT: '0',
          HOST: '127.0.0.1',
          LOG_DIR: path.join(copy, 'data'),
          ORGANIZER_TOKEN: ORGANIZER,
          ADMIN_TOKEN: ADMIN,
          ALLOW_TEST_CLOCK: '',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      const port = await new Promise((done, fail) => {
        let out = ''
        child.stdout.on('data', (b) => {
          out += b
          const m = /on port (\d+)/.exec(out)
          if (m) done(Number(m[1]))
        })
        child.stderr.on('data', (b) => {
          out += b
        })
        child.on('exit', () => fail(new Error(`the copy's server stopped: ${out.slice(0, 300)}`)))
        setTimeout(() => fail(new Error("the copy's server did not start")), 20_000)
      })
      const other = `http://127.0.0.1:${port}`
      const games = await fetch(`${other}/api/games`).then((r) => r.json())
      check(
        'F. the rest of the app works: the other games are listed',
        games.games.length >= 2 && !games.games.some((g) => g.id === 'think-alike'),
        games.games.map((g) => g.id).join(', '),
      )
      const page = await open('F-stats', { width: 1280, height: 900 })
      await page.goto(`${other}/`)
      await page.waitFor('document.querySelectorAll("#solo .solo").length > 0', 10_000)
      check('F. the home page loads', true)
      await page.goto(`${other}/stats`)
      await page.waitFor('document.getElementById("admin-token") !== null', 10_000)
      await page.evaluate(`(() => { document.getElementById('admin-token').value = ${js(ADMIN)}; document.querySelector('form').submit() })()`)
      await page.waitFor('document.querySelector("#rounds table") !== null', 15_000)
      await page.evaluate('document.getElementById("rehearsal").click()')
      await page.waitFor(`document.querySelector('[data-game="${hiddenSession}"]') !== null`, 15_000).catch(() => undefined)
      const row = await page.evaluate('document.querySelector("#rounds tr[data-minigame=\\"think-alike\\"]")?.textContent ?? ""')
      check('F. its rounds are still on the statistics page (by id, its title went with the folder)', row.startsWith('think-alike'), row.slice(0, 80))
      if (hiddenSession)
        check('F. the session that played it is still there', await page.evaluate(`document.querySelector('[data-game="${hiddenSession}"]') !== null`))
      await snap(page, 'F-stats-without-the-folder')
      // The copy's pages are this script's own; their errors are checked with the others below.
    } finally {
      if (child && child.exitCode === null) {
        await new Promise((done) => {
          child.once('exit', done)
          child.kill()
        })
      }
      try {
        fs.rmSync(copy, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      } catch (e) {
        console.log(`  (the temporary copy stays in .tmp/: ${e.message})`)
      }
    }
  }

  for (const [name, page] of Object.entries(pages)) {
    const foreign = page.requests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('about:'))
    check(`${name}: no requests to other origins`, foreign.length === 0, foreign.slice(0, 3).join(' '))
    // The admin pages answer 401 with the sign-in page until the form is sent: expected, not an error.
    const errors = page.errors.filter((e) => !/favicon/.test(e) && !/status of 401/.test(e))
    check(`${name}: no console errors or exceptions`, errors.length === 0, errors.slice(0, 3).join(' | '))
  }
} catch (e) {
  check('the pass ran to the end', false, String(e?.stack ?? e))
  for (const [name, page] of Object.entries(pages)) {
    const said = await page.evaluate('document.getElementById("live")?.textContent ?? document.title').catch((err) => `(no answer: ${err.message})`)
    console.log(`  ${name}: ${mask(said)}${page.errors.length ? `; errors: ${mask(page.errors.slice(0, 3).join(' | '))}` : ''}`)
  }
} finally {
  // Show the hidden game again (only when part E hid it), so the server is left as it was found.
  if (part('E')) await api('/api/admin/visibility', { body: { game: 'think-alike', visible: true }, admin: true }).catch(() => undefined)
  for (const s of sockets) s.socket.disconnect()
  await Promise.all(browsers.map((p) => p.close()))
}

const failed = results.filter((r) => !r.ok)
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2))
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Screenshots in .verify/games/`)
process.exit(failed.length ? 1 : 0)
