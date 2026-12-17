// Minimal Chrome DevTools Protocol driver for browser checks (no dependencies; Node 22+ has WebSocket).
// Launches headless Edge or Chrome (or $BROWSER) with a throwaway profile and drives one page:
// navigate, evaluate, click, type keys, touch, screenshot, and record console errors and requests.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const CANDIDATES = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].filter(Boolean)

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const PROFILE_PREFIX = 'duncederby-cdp-'

/**
 * @param {object} o
 * @param {number} [o.width] CSS px
 * @param {number} [o.height] CSS px
 * @param {number} [o.dpr] device scale factor
 * @param {boolean} [o.mobile] mobile viewport + touch emulation
 * @param {boolean} [o.reducedMotion]
 * @param {string[]} [o.args] extra command line switches (a test server's names and certificate)
 */
export async function launch({ width = 1280, height = 900, dpr = 1, mobile = false, reducedMotion = false, args = [] } = {}) {
  const exe = CANDIDATES.find((p) => fs.existsSync(p))
  if (!exe) throw new Error('No Edge or Chrome found; set BROWSER')
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX))
  // A port nothing answers on: another browser on it would be driven instead of ours.
  let port = 0
  for (let i = 0; i < 40 && !port; i++) {
    const p = 9300 + Math.floor(Math.random() * 500)
    const busy = await fetch(`http://127.0.0.1:${p}/json/version`, { signal: AbortSignal.timeout(500) }).then(
      () => true,
      () => false,
    )
    if (!busy) port = p
  }
  if (!port) throw new Error('No free debugging port between 9300 and 9800')
  const proc = spawn(
    exe,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      `--window-size=${width},${height}`,
      ...args,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  const killTree = () => {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' })
    else proc.kill()
  }
  // If the script dies before close(), stop every browser process that uses this run's profile.
  const onExit = () => {
    if (process.platform !== 'win32') return killTree()
    const name = path.basename(profile).replace(/'/g, '')
    spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe' OR Name = 'chrome.exe'" | Where-Object { $_.CommandLine -like '*${name}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
      ],
      { stdio: 'ignore', timeout: 20_000 },
    )
  }
  process.once('exit', onExit)

  let wsUrl
  for (let i = 0; i < 50 && !wsUrl; i++) {
    await sleep(200)
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl
    } catch {
      /* not up yet */
    }
  }
  if (!wsUrl) throw new Error('Browser did not start')

  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => {
    ws.onopen = res
    ws.onerror = rej
  })
  let seq = 0
  const pending = new Map()
  const errors = []
  const requests = []
  /** Extra listeners for protocol events: method -> handlers (page.on). */
  const handlers = new Map()
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.method) for (const fn of handlers.get(msg.method) ?? []) fn(msg.params)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`)
    } else if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning')) {
      errors.push(`console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`)
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      errors.push(`log: ${msg.params.entry.text} ${msg.params.entry.url ?? ''}`)
    } else if (msg.method === 'Network.requestWillBeSent') {
      requests.push(msg.params.request.url)
    } else if (msg.method === 'Network.loadingFailed' && !msg.params.canceled) {
      errors.push(`loadingFailed: ${msg.params.errorText} ${msg.params.blockedReason ?? ''}`)
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Network.enable')
  // Windows here runs in dark mode; pin the scheme so pictures do not depend on the OS.
  const media = async (reduced) =>
    send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: 'light' },
        { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' },
      ],
    })
  await media(reducedMotion)
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile })
  if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
    return r.result.value
  }

  const KEYS = {
    ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
    ArrowRight: { code: 'ArrowRight', keyCode: 39 },
    ArrowUp: { code: 'ArrowUp', keyCode: 38 },
    ArrowDown: { code: 'ArrowDown', keyCode: 40 },
    Enter: { code: 'Enter', keyCode: 13, text: '\r' },
    Tab: { code: 'Tab', keyCode: 9 },
    ' ': { code: 'Space', keyCode: 32, text: ' ' },
    Home: { code: 'Home', keyCode: 36 },
    End: { code: 'End', keyCode: 35 },
  }

  const page = {
    errors,
    requests,
    send,
    evaluate,
    setReducedMotion: media,
    /** Calls `fn` with the parameters of every protocol event `method`. */
    on(method, fn) {
      handlers.set(method, [...(handlers.get(method) ?? []), fn])
    },
    async goto(url) {
      await send('Page.navigate', { url })
      await page.waitFor('document.readyState === "complete"')
      await sleep(300)
    },
    async waitFor(expr, timeoutMs = 10_000) {
      const end = Date.now() + timeoutMs
      for (;;) {
        if (await evaluate(`!!(${expr})`).catch(() => false)) return
        if (Date.now() > end) throw new Error(`timed out waiting for: ${expr}`)
        await sleep(100)
      }
    },
    async key(key, { shift = false } = {}) {
      const k = KEYS[key]
      if (!k) throw new Error(`unknown key ${key}`)
      const base = { key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers: shift ? 8 : 0 }
      await send('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', ...base, text: k.text })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    },
    async mouse(type, x, y, button = 'none') {
      await send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: type === 'mouseMoved' ? 0 : 1 })
    },
    async touch(type, x, y) {
      await send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    },
    async screenshot(file, clip) {
      const params = { format: 'png' }
      if (clip) {
        params.clip = { ...clip, scale: 1 }
        // Without this, any part of the clip below the viewport comes back blank.
        params.captureBeyondViewport = true
      }
      const r = await send('Page.captureScreenshot', params)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
    },
    async close() {
      try {
        ws.close()
      } catch {
        /* ignore */
      }
      try {
        const v = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) })).json()
        const bws = new WebSocket(v.webSocketDebuggerUrl)
        await new Promise((res, rej) => {
          bws.onopen = res
          bws.onerror = rej
          setTimeout(rej, 2000)
        })
        bws.send(JSON.stringify({ id: 1, method: 'Browser.close' }))
        await sleep(500)
        try {
          bws.close()
        } catch {
          /* ignore */
        }
      } catch {
        /* already gone */
      }
      killTree()
      process.off('exit', onExit)
      await sleep(300)
      try {
        fs.rmSync(profile, { recursive: true, force: true })
      } catch {
        /* locked; leave it */
      }
    },
  }
  return page
}
