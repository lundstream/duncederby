/**
 * A solo step (/solo/<game>/<step>): the step's task with the game's own input, no clock; once the
 * submission is locked, the result: the game's picture of the outcome and its own feedback, then
 * what comes next (the next step opens on the next calendar date, or at once after a practice).
 */
import '../profile/style.ts'
import './solo.css'
import { type LockState, type SoloView, actStep, openStep, opensText, submitStep } from '../common/solo-api.ts'
import type { Pen } from '../common/stage-draw.ts'
import type { GameClient, InputHandle, RoundPicture } from '../kit/contract.ts'
import { loadGame } from '../kit/games.ts'
import { PHONE_H, PHONE_W, type PhoneDraw, phoneOverlay, renderPhone } from '../phone/render.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette, initTheme } from '../profile/theme.ts'

initTheme()

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement
const where = $('where')
const playHost = $('play')
const resultHost = $('result')
const after = $('after')
const live = $('live')

const [, , gameId = '', stepText = ''] = location.pathname.split('/')
const step = Number(stepText)

function message(text: string): void {
  after.hidden = false
  const p = document.createElement('p')
  p.className = 'solo-page__error'
  p.textContent = text
  after.replaceChildren(p)
}

/** The result: the game's own result screen, or its picture with your entry and its feedback; then what comes next. */
function showResult(game: GameClient, view: SoloView, fresh = false): void {
  playHost.hidden = true
  resultHost.hidden = false
  if (game.mountResult) {
    // The game's own result screen: it may ask something first (a question after the lock).
    resultHost.classList.add('solo-page__result--page')
    game.mountResult(resultHost, {
      view,
      fresh,
      act: async (action) => {
        const next = (await actStep(view.game, view.step, action)).view
        if (next.result) whatNext(next)
        return next
      },
      say: (t) => {
        live.textContent = t
      },
    })
    if (view.result) whatNext(view)
    return
  }
  const result = view.result
  if (!result) return
  const stage = new PixelStage(resultHost, {
    width: PHONE_W,
    height: PHONE_H,
    maxHeight: () => window.innerHeight - 160,
    className: 'solo-page__canvas',
    onFit: () => draw(),
  })
  const picture: RoundPicture = {
    task: view.task,
    show: result.show,
    marks: result.entry ? [{ entry: result.entry, color: 'secondary', label: 'You' }] : [],
    others: null,
    stopAt: null,
    locked: null,
    winnerLabel: null,
    feedback: true,
  }
  const d: PhoneDraw = {
    screen: {
      headline: [view.label],
      lines: game.feedback(result.entry, result.show),
      scene: { kind: 'result', marks: picture.marks, others: null, final: false },
    },
    game,
    picture,
    timeLeft: 0,
    duration: 1,
  }
  function draw(): void {
    const pen: Pen = { ctx: stage.ctx, palette: currentPalette(), font: currentFont() }
    stage.ctx.clearRect(0, 0, PHONE_W, PHONE_H)
    renderPhone(pen, d)
    stage.overlay = (ctx, choice) => phoneOverlay(ctx, choice, d, pen.palette)
    stage.present()
  }
  redrawWhenFontsLoad(() => draw())
  draw()
  live.textContent = [view.label, ...d.screen.lines].join(' ')

  whatNext(view)
}

/** What comes next: the next step (or when it opens), and the way back. */
function whatNext(view: SoloView): void {
  after.hidden = false
  after.replaceChildren()
  const line = document.createElement('p')
  const next = view.next
  if (!next) line.textContent = 'That was the last one.'
  else if (next.status === 'locked') line.textContent = `${next.label}: ${opensText(next, new Date().toISOString().slice(0, 10)).toLowerCase()}.`
  else {
    const a = document.createElement('a')
    a.className = 'btn'
    a.href = `/solo/${encodeURIComponent(view.game)}/${view.step + 1}`
    a.textContent = `${next.status === 'finished' ? 'See' : 'Play'} ${next.label}`
    line.append(a)
  }
  const back = document.createElement('a')
  back.className = 'btn btn--secondary'
  back.href = '/'
  back.textContent = 'All games'
  after.append(line, back)
}

async function start(): Promise<void> {
  if (!gameId || !Number.isInteger(step)) {
    message('This step does not exist.')
    return
  }
  let view: SoloView
  try {
    view = await openStep(gameId, step)
  } catch (e) {
    message((e as Error).message)
    return
  }
  const game = await loadGame(view.game)
  if (!game) {
    message('This game is not available here.')
    return
  }
  where.textContent = `${view.title} · ${view.label}`
  document.title = `${view.title} · Dunce Derby`
  if (view.finished) {
    showResult(game, view)
    return
  }
  let lock: LockState = 'none'
  let locked: unknown | null = null
  let input: InputHandle | null = null
  let current = view
  input = game.mountInput(playHost, {
    surface: 'solo',
    task: view.task,
    locked: () => locked,
    lockState: () => lock,
    timeLeft: () => null,
    durationMs: 0,
    cue: () => false,
    intro: game.facts.instruction,
    notes: () => [],
    mine: () => current.mine,
    checkpointsMs: [],
    act: async (action) => {
      const r = await actStep(view.game, view.step, action)
      current = r.view
      input?.update()
      return r.reply
    },
    say: (t) => {
      live.textContent = t
    },
    lock: (submission) => {
      if (lock === 'sending' || lock === 'locked') return
      lock = 'sending'
      input?.update()
      submitStep(view.game, view.step, submission).then(
        (done) => {
          lock = 'locked'
          locked = done.locked
          input?.update()
          // Let the locked state show for a moment, then the result.
          setTimeout(() => {
            input?.destroy()
            input = null
            showResult(game, done, true)
          }, 700)
        },
        (e: Error) => {
          lock = 'none'
          input?.update()
          message(e.message)
        },
      )
    },
  })
}

void start()
