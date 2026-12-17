/**
 * A server as it is deployed, for the party checks and captures: the production build behind https and a
 * public-looking name (https-front.ts), a clock the script can move, and browsers that find it there.
 * Every phone and TV is its own browser with its own profile. The pages are driven as people drive them:
 * by touches and clicks on what is on the screen, and by typing.
 */
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { createGameServer, type GameServer } from '../../server/src/app.ts'
import type { AppEnv } from '../../server/src/app-env.ts'
import { DEFAULTS, type ServerConfig } from '../../server/src/config.ts'
import { sleep } from './clients.ts'
import { browserArgs, type HttpsFront, httpsFront } from './https-front.ts'
// @ts-expect-error: the CDP driver is plain JavaScript without types
import { launch } from './cdp.mjs'
// @ts-expect-error: page helpers are plain JavaScript without types
import { phoneCut as cutOnPhone } from './pages.mjs'
import { type ReadQr, readQrCodes } from './qr-read.ts'

export const HOSTING_KEY = 'synthetic-hosting-key-for-checks'
export const ADMIN_KEY = 'synthetic-admin-token-for-checks'
const clientDir = fileURLToPath(new URL('../../client/dist', import.meta.url))

/** What the scripts use of a page of cdp.mjs. */
export interface Page {
  goto(url: string): Promise<void>
  evaluate<T = string>(expr: string): Promise<T>
  waitFor(expr: string, ms?: number): Promise<void>
  send<T = unknown>(method: string, params?: object): Promise<T>
  on(method: string, fn: (p: never) => void): void
  key(key: string): Promise<void>
  mouse(type: string, x: number, y: number, button?: string): Promise<void>
  touch(type: string, x: number, y: number): Promise<void>
  screenshot(file: string, clip?: { x: number; y: number; width: number; height: number }): Promise<void>
  close(): Promise<void>
  errors: string[]
  requests: string[]
  /** Added here: driven by touch. */
  mobile: boolean
}

/** Every party server of a run, by its public name: browsers of one run find all of them. */
const fronts: Record<string, HttpsFront> = {}
const pages: Page[] = []

export interface World {
  server: GameServer
  /** "https://play.example.com" */
  base: string
  name: string
  /** Moves the server's clock forward; everything that falls due happens at once. */
  tick(ms: number): void
  stop(): Promise<void>
}

export async function openWorld(o: { appEnv: AppEnv; name: string; codes?: string[] } & Partial<ServerConfig>): Promise<World> {
  const { name, codes, ...config } = o
  let ahead = 0
  const timers = new Set<{ at: number; fn: () => void }>()
  const now = (): number => Date.now() + ahead
  const run = (): void => {
    for (const t of [...timers].sort((a, b) => a.at - b.at)) {
      if (t.at > now() || !timers.delete(t)) continue
      t.fn()
    }
  }
  const beat = setInterval(run, 10)
  // Seeded like the other captures: the same room code and the same cakes every time.
  let seed = 4242
  const server = await createGameServer(
    {
      ...DEFAULTS,
      port: 0,
      host: '127.0.0.1',
      logDir: null,
      clientDir,
      organizerToken: HOSTING_KEY,
      adminToken: ADMIN_KEY,
      publicUrl: `https://${name}`,
      ...config,
    },
    {
      quiet: true,
      ...(codes ? { randomCode: () => codes.shift() ?? String(Math.floor(Math.random() * 1e6)).padStart(6, '0') } : {}),
      deps: {
        now,
        schedule(fn, ms) {
          const t = { at: now() + ms, fn }
          timers.add(t)
          return () => void timers.delete(t)
        },
        random32: () => {
          seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
          return seed
        },
      },
    },
  )
  fronts[name] = await httpsFront(name, () => server.port)
  return {
    server,
    base: `https://${name}`,
    name,
    tick(ms) {
      ahead += ms
      run()
    },
    async stop() {
      clearInterval(beat)
      await fronts[name]?.close()
      delete fronts[name]
      await server.close()
    },
  }
}

/** A browser of its own, which finds the open worlds by their names. */
export async function browser(o: { width: number; height: number; dpr?: number; mobile?: boolean; reducedMotion?: boolean }): Promise<Page> {
  const page = (await launch({ ...o, args: browserArgs(fronts) })) as Page
  page.mobile = o.mobile === true
  pages.push(page)
  return page
}
export const tvPage = (width = 1280, height = 720): Promise<Page> => browser({ width, height })
export const phonePage = (): Promise<Page> => browser({ width: 360, height: 640, dpr: 2, mobile: true })

/** Every page that is open now (to say where a check got stuck). */
export const openPages = (): readonly Page[] => pages

export async function closeBrowsers(): Promise<void> {
  for (const p of pages.splice(0)) await p.close()
}

const js = (v: unknown): string => JSON.stringify(v)
export const text = (p: Page, sel: string): Promise<string> => p.evaluate(`document.querySelector(${js(sel)})?.textContent?.replace(/\\s+/g, ' ').trim() ?? ''`)
export const live = (p: Page): Promise<string> => p.evaluate('document.getElementById("live")?.textContent ?? ""')
export const waitLive = (p: Page, words: string, ms = 10_000): Promise<void> =>
  p.waitFor(`(document.getElementById("live")?.textContent ?? "").includes(${js(words)})`, ms)
/** On screen, with a size, and not hidden. */
export const visible = (p: Page, sel: string): Promise<boolean> =>
  p.evaluate<boolean>(`(() => { const e = document.querySelector(${js(sel)}); return !!e && e.checkVisibility() && e.getBoundingClientRect().width > 0 })()`)
export const waitVisible = (p: Page, sel: string, ms = 10_000): Promise<void> =>
  p.waitFor(`(() => { const e = document.querySelector(${js(sel)}); return !!e && e.checkVisibility() && e.getBoundingClientRect().width > 0 })()`, ms)
/** Everything a person can read on the page: its visible text, and the words of the canvas. */
export const readable = async (p: Page): Promise<string> => `${await p.evaluate('document.body.innerText')}\n${await live(p)}`

/** Presses what is in the middle of an element, by touch on a phone and by mouse elsewhere. Fails if something else is there. */
export async function press(p: Page, sel: string): Promise<void> {
  await waitVisible(p, sel)
  await p.waitFor(`!document.querySelector(${js(sel)}).disabled`, 10_000)
  const at = JSON.parse(
    await p.evaluate(`(() => {
      const e = document.querySelector(${js(sel)})
      e.scrollIntoView({ block: 'nearest' })
      const r = e.getBoundingClientRect()
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      const hit = document.elementFromPoint(x, y)
      return JSON.stringify({ x, y, ok: !!hit && (e === hit || e.contains(hit) || hit.contains(e)), hit: hit?.outerHTML?.slice(0, 80) })
    })()`),
  ) as { x: number; y: number; ok: boolean; hit?: string }
  if (!at.ok) throw new Error(`${sel} is covered by ${at.hit}`)
  await pressAt(p, at.x, at.y)
}

export async function pressAt(p: Page, x: number, y: number): Promise<void> {
  if (p.mobile) {
    await p.touch('touchStart', x, y)
    await p.touch('touchEnd', 0, 0)
  } else {
    await p.mouse('mousePressed', x, y, 'left')
    await p.mouse('mouseReleased', x, y, 'left')
  }
}

/** Types into a field, replacing what is in it. */
export async function type(p: Page, sel: string, value: string): Promise<void> {
  await waitVisible(p, sel)
  await p.evaluate(`(() => { const e = document.querySelector(${js(sel)}); e.focus(); e.select() })()`)
  await p.send('Input.insertText', { text: value })
}

/** The QR codes on the page as a camera would find them: read from a screenshot. */
export async function qrOn(p: Page, file: string): Promise<ReadQr[]> {
  await p.screenshot(file)
  return readQrCodes(PNG.sync.read(fs.readFileSync(file)))
}

/* ---------- The steps of a party ---------- */

/** "Start a party" pressed on the TV's home page; waits for its code. */
export async function startOnTv(w: World, tv: Page): Promise<string> {
  await tv.goto(`${w.base}/`)
  await press(tv, '#start')
  await waitLive(tv, 'Host, scan first', 15_000)
  await tv.waitFor('document.getElementById("stage").dataset.look === "painted"', 15_000)
  return codeOn(tv)
}

/** The six digits the TV shows. */
export async function codeOn(tv: Page): Promise<string> {
  return (
    /enter (\d{3}) (\d{3})/
      .exec(await live(tv))
      ?.slice(1)
      .join('') ?? ''
  )
}

/** "I'm the host", the key, Unlock; ends at the set-up. */
export async function unlock(phone: Page, o: { remember?: boolean; key?: string } = {}): Promise<void> {
  await press(phone, '#i-am-host')
  await type(phone, '#key', o.key ?? HOSTING_KEY)
  if (o.remember) await press(phone, '#remember')
  await press(phone, '#unlock')
  await waitVisible(phone, '#setup-step')
}

/** The set-up and "Open lobby"; returns the room's code once the host's lobby is on the phone. */
export async function openTheLobby(phone: Page, name: string | null): Promise<string> {
  await waitVisible(phone, '#setup-step')
  if (name === null) await press(phone, '#playing')
  else await type(phone, '#name', name)
  await press(phone, '#open')
  await waitVisible(phone, '#host-lobby', 15_000)
  return phone.evaluate('location.pathname.slice(1)')
}

/** A guest gives a name on the join form. */
export async function joinAs(phone: Page, name: string): Promise<void> {
  await type(phone, '#name', name)
  await press(phone, '#name-submit')
}

/** Waits for the host's bar to show `label` and to be ready, then presses it. */
export async function hostAction(phone: Page, label: string): Promise<void> {
  await phone.waitFor(
    `document.getElementById('host-action')?.checkVisibility() && document.getElementById('host-action').textContent === ${js(label)}`,
    20_000,
  )
  await press(phone, '#host-action')
}

/** Aims and confirms on a phone. The host's page takes no touch for half a second after the host pressed something. */
export async function phoneCut(phone: Page, cake: { width: number }, position: number): Promise<void> {
  await phone.waitFor('document.getElementById("host-shield")?.hidden !== false')
  await cutOnPhone(phone, cake, position)
}

export { sleep }
