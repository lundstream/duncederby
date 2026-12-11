/**
 * The rehearse command against a running server (the container, or the deployment through its port):
 *
 *   VERIFY_ORGANIZER_TOKEN=... VERIFY_ADMIN_TOKEN=... npm run verify:rehearse -- [baseUrl] [pages]
 *
 * (baseUrl defaults to VERIFY_BASE, then http://localhost:8090; the tokens and a non-local address
 * are never printed. "pages" is a plain word because PowerShell eats the "--" and npm would then
 * take "--pages" as its own option.)
 *
 * Without pages:
 * 1. the command refuses a Measured room, says why, and exits 1;
 * 2. scenario mixed and scenario clean: 8 bots from the command, two games each (a game and a
 *    rematch) with a scripted Host on the control socket; the numbers the command prints must be
 *    the numbers /api/stats computes (Rehearsal view).
 *
 * With pages: one whole Rehearsal game played with a stage page (1280 x 720) and a Host control
 * page (360 x 800, touch) in headless browsers, and the bots from the command. Screenshots go to
 * .verify/ (git-ignored).
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { launch, sleep } from './lib/cdp.mjs'
import { cakeInfo, hostCut, live, press, text, waitLive } from './lib/pages.mjs'

const { createRoom, driveHost, openHost, openStage } = await import('./lib/clients.ts')

const args = process.argv.slice(2)
const withPages = args.includes('pages') || args.includes('--pages')
const base = (args.find((a) => /^https?:\/\//.test(a)) ?? process.env.VERIFY_BASE ?? 'http://localhost:8090').replace(/\/+$/, '')
const ORGANIZER = process.env.VERIFY_ORGANIZER_TOKEN ?? ''
const ADMIN = process.env.VERIFY_ADMIN_TOKEN ?? ''
if (!ORGANIZER || !ADMIN) {
  console.error('Set VERIFY_ORGANIZER_TOKEN and VERIFY_ADMIN_TOKEN (the server ORGANIZER_TOKEN and ADMIN_TOKEN).')
  process.exit(2)
}
const url = new URL(base)
const local = ['localhost', '127.0.0.1'].includes(url.hostname)
const mask = (s) => (local ? String(s) : String(s).split(url.origin).join('<server>').split(url.host).join('<server>'))
const outDir = path.resolve('.verify')
fs.mkdirSync(outDir, { recursive: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: mask(detail) })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${mask(detail)})` : ''}`)
}

/** Runs `npm run rehearse` (the same script) and collects its output. */
function rehearse(room, extra) {
  const child = spawn(
    process.execPath,
    ['--experimental-strip-types', '--no-warnings', 'scripts/rehearse.ts', '--room', room, '--viewers', '8', '--url', base, ...extra],
    { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const lines = []
  const take = (chunk) => {
    for (const l of String(chunk).split(/\r?\n/)) if (l.trim()) lines.push(l)
  }
  child.stdout.on('data', take)
  child.stderr.on('data', take)
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)))
  return { child, lines, exited }
}

/** The command's last summary: "Game <id>: still connected at the final 4 / 6, rematch participation 2 / 6". */
function printedExpected(lines) {
  const out = {}
  for (const l of lines) {
    const m = /^\s+Game (\S+): still connected at the final (.+), rematch participation (.+)$/.exec(l)
    if (m) out[m[1]] = { still: m[2], rematch: m[3] }
  }
  return out
}

async function pageStats() {
  const res = await fetch(`${base}/api/stats?rehearsal=1`, { headers: { Authorization: `Bearer ${ADMIN}` } })
  return (await res.json()).games
}

const ratio = (r) => (r ? (r.of === 0 ? 'N/A (0 / 0)' : `${r.count} / ${r.of}`) : 'N/A')

async function scenarioRun(scenario, seed, games) {
  const created = await createRoom(base, ORGANIZER, 'rehearsal')
  const host = await openHost(base, created.room, { secret: created.secret }, { transports: ['websocket'] })
  const run = rehearse(created.room, ['--scenario', scenario, '--seed', String(seed), '--games', String(games)])
  await host.until((s) => s.viewersJoined === (scenario === 'mixed' ? 7 : 8), 30_000)
  const bots = host.last.botsJoined
  await driveHost(host, { games, cut: (s) => cakeInfo(s.game.round.cakeSeed).unique[4] })
  const code = await run.exited
  host.socket.disconnect()
  fs.writeFileSync(path.join(outDir, `rehearse-${scenario}.log`), `${run.lines.map(mask).join('\n')}\n`)
  return { room: created.room, code, lines: run.lines, bots }
}

try {
  if (!withPages) {
    /* ---- 1. A Measured room refuses the bots ---- */
    const measured = await createRoom(base, ORGANIZER, 'measured')
    const refused = rehearse(measured.room, ['--games', '1'])
    const code = await refused.exited
    const said = refused.lines.join(' ')
    check(
      'the command refuses a Measured room, says why, and exits 1',
      code === 1 && /Measured room\. Bots only join Rehearsal rooms/.test(said),
      said.slice(0, 160),
    )

    /* ---- 2. Both scenarios, a game and a rematch each ---- */
    for (const [scenario, seed] of [
      ['mixed', 11],
      ['clean', 12],
    ]) {
      const r = await scenarioRun(scenario, seed, 2)
      check(`${scenario}: the command ran two games and stopped by itself`, r.code === 0, `exit ${r.code}`)
      check(`${scenario}: the controls counted the bots as test bots`, r.bots === (scenario === 'mixed' ? 7 : 8), `${r.bots} bots`)
      check(
        `${scenario}: the command printed what each bot did per round`,
        r.lines.some((l) => /^\s+bot \d+: confirmed a cut after/.test(l)),
      )
      const printed = printedExpected(r.lines)
      const games = (await pageStats()).filter((g) => g.room === r.room).reverse()
      check(`${scenario}: two games in the statistics, both Rehearsal`, games.length === 2 && games.every((g) => g.mode === 'rehearsal'))
      for (const g of games) {
        const p = printed[g.game]
        check(
          `${scenario}: game ${g.game}: the numbers the command printed are the ones on the statistics page`,
          p && p.still === ratio(g.stillConnectedAtFinal) && p.rematch === ratio(g.rematchParticipation),
          `printed ${JSON.stringify(p)}; page still ${ratio(g.stillConnectedAtFinal)}, rematch ${ratio(g.rematchParticipation)}`,
        )
      }
      if (scenario === 'mixed') {
        const [g1] = games
        check(
          'mixed: one late joiner, two eliminated bots away at the final, some eliminated bots cut again in the rematch and some did not',
          g1 &&
            g1.lateJoiners === 1 &&
            g1.stillConnectedAtFinal.of - g1.stillConnectedAtFinal.count === 2 &&
            g1.rematchParticipation.count > 0 &&
            g1.rematchParticipation.count < g1.rematchParticipation.of,
          g1 ? `late ${g1.lateJoiners}, still ${ratio(g1.stillConnectedAtFinal)}, rematch ${ratio(g1.rematchParticipation)}` : '',
        )
      } else {
        const [g1] = games
        check(
          'clean: every eliminated bot stayed and cut again',
          g1 && g1.stillConnectedAtFinal.count === g1.stillConnectedAtFinal.of && g1.rematchParticipation.count === g1.rematchParticipation.of,
        )
      }
    }
  } else {
    /* ---- One whole Rehearsal game: stage page, control page, bots from the command ---- */
    const created = await createRoom(base, ORGANIZER, 'rehearsal')
    const stage = await launch({ width: 1280, height: 720 })
    const control = await launch({ width: 360, height: 800, mobile: true })
    const watcher = await openStage(base, created.room, { transports: ['websocket'] })
    let n = 0
    const shoot = async (name) => {
      n++
      await stage.screenshot(path.join(outDir, `deployed-${String(n).padStart(2, '0')}-${name}-stage.png`))
      await control.screenshot(path.join(outDir, `deployed-${String(n).padStart(2, '0')}-${name}-control.png`))
    }
    try {
      await stage.goto(`${base}/stage/${created.room}`)
      await control.goto(`${base}/control/${created.room}#k=${created.secret}`)
      await control.waitFor('document.getElementById("status").textContent.startsWith("Lobby")', 15_000)
      check('the control page opens with the secret and removes it from the address bar', (await control.evaluate('location.hash')) === '')
      const run = rehearse(created.room, ['--scenario', 'mixed', '--seed', '21', '--games', '1'])
      await waitLive(stage, '7 viewers · 7 test bots', 30_000)
      check('the stage shows how many viewers are test bots', true, await live(stage))
      check(
        'the controls show how many viewers are test bots',
        (await text(control, '#counts')) === 'Connected: 7 viewers · 7 test bots.',
        await text(control, '#counts'),
      )
      await shoot('lobby')
      await press(control, 'Start', (ms) => waitLive(stage, 'Round 1', ms))
      let played = 0
      let saves = 0
      for (let guard = 0; guard < 8; guard++) {
        const open = await watcher.until((s) => s.game?.round?.open && s.game.round.played === played, 30_000)
        const k = cakeInfo(open.game.round.cakeSeed)
        // The Host cuts badly in the first round (a save is likely) and well afterwards.
        await hostCut(control, k.cake, k.unique[guard === 0 ? 20 : 0])
        await waitLive(stage, 'Cuts are in', 30_000)
        await shoot(`round-${played}-closed`)
        await press(control, 'Reveal', (ms) => watcher.until((s) => s.phase === 'revealed' || s.phase === 'finished', ms))
        await sleep(5000)
        await shoot(`round-${played}-revealed`)
        if (watcher.last.phase === 'finished') break
        if (watcher.last.game.reveal.hostSaved) saves++
        played = watcher.last.game.round.played + 1
        const rv = watcher.last.game.reveal
        await press(control, rv.next === 'final' ? 'Final' : rv.replay ? 'New cake' : 'Next round', (ms) =>
          watcher.until((s) => s.game?.round?.open && s.game.round.played === played, ms),
        )
      }
      const final = await live(stage)
      check(
        'one whole Rehearsal game reaches its final result on the stage and the controls',
        final.startsWith('Final:') && (await text(control, '#status')).startsWith('Final:'),
        final,
      )
      check('the Host was saved by streamer privilege at least once (shown in sequence on the stage)', saves > 0, `${saves} saves`)
      const code = await run.exited
      fs.writeFileSync(path.join(outDir, 'deployed-rehearse.log'), `${run.lines.map(mask).join('\n')}\n`)
      check('the command played the game and stopped by itself', code === 0, `exit ${code}`)
      const printed = printedExpected(run.lines)
      const [g] = (await pageStats()).filter((x) => x.room === created.room)
      const p = g && printed[g.game]
      check(
        'the numbers the command printed are the ones on the statistics page',
        p && p.still === ratio(g.stillConnectedAtFinal) && p.rematch === ratio(g.rematchParticipation),
        `printed ${JSON.stringify(p)}; page still ${ratio(g?.stillConnectedAtFinal)}, rematch ${ratio(g?.rematchParticipation)}`,
      )
      for (const [name, page] of [
        ['stage', stage],
        ['control', control],
      ]) {
        const errors = page.errors.filter((e) => !/favicon/.test(e))
        check(`${name}: no console errors or exceptions`, errors.length === 0, errors.slice(0, 3).join(' | '))
      }
    } finally {
      watcher.socket.disconnect()
      await stage.close()
      await control.close()
    }
  }
  for (const p of ['/api/stats', '/api/log']) {
    const res = await fetch(`${base}${p}`)
    check(`${p} without the admin token is refused`, res.status === 401, String(res.status))
  }
} catch (e) {
  check('the check ran to the end', false, String(e?.stack ?? e))
}

const failed = results.filter((r) => !r.ok)
fs.writeFileSync(
  path.join(outDir, withPages ? 'results-deployed.json' : 'results-rehearse.json'),
  JSON.stringify({ at: new Date().toISOString(), results }, null, 2),
)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`)
process.exit(failed.length ? 1 : 0)
