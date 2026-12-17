/**
 * One solo play, on any page: the task with the game's own input (no clock); once the submission is
 * locked, the result: the game's own result screen, or its picture with your entry and its feedback.
 * Used by the solo page (/solo/<game>/<step>) and the admin's Try page, which differ only in where
 * the calls go and what comes after the result.
 */
import type { LockState, SoloView } from '../common/solo-api.ts'
import type { Pen } from '../common/stage-draw.ts'
import type { GameClient, InputHandle, RoundPicture } from '../kit/contract.ts'
import { PHONE_H, PHONE_W, type PhoneDraw, phoneOverlay, renderPhone } from '../phone/render.ts'
import { PixelStage } from '../profile/pixel-stage.ts'
import { redrawWhenFontsLoad } from '../profile/pixel-text.ts'
import { currentFont, currentPalette } from '../profile/theme.ts'

/** Where the calls go: the solo routes, or the Try page's. */
export interface SoloCalls {
  act(action: unknown): Promise<{ view: SoloView; reply: unknown }>
  submit(submission: unknown): Promise<SoloView>
}

export interface SoloHosts {
  play: HTMLElement
  result: HTMLElement
  /** What comes after the result. */
  after: HTMLElement
  /** A polite live region for screen readers. */
  live: HTMLElement
}

export interface SoloPlayOptions {
  /** Fills `hosts.after` once the result shows. */
  whatNext(view: SoloView): void
  /** Shows an error under the play area. */
  message(text: string): void
}

/** Empties the hosts for a new play (the Try page plays again on the same page). */
export function resetSolo(hosts: SoloHosts): void {
  hosts.play.replaceChildren()
  hosts.result.replaceChildren()
  hosts.after.replaceChildren()
  hosts.play.hidden = false
  hosts.result.hidden = true
  hosts.after.hidden = true
  hosts.result.classList.remove('solo-page__result--page')
}

/** The result: the game's own result screen, or its picture with your entry and its feedback. */
function showResult(game: GameClient, view: SoloView, hosts: SoloHosts, calls: SoloCalls, o: SoloPlayOptions, fresh: boolean): void {
  hosts.play.hidden = true
  hosts.result.hidden = false
  if (game.mountResult) {
    // The game's own result screen: it may ask something first (a question after the lock).
    hosts.result.classList.add('solo-page__result--page')
    game.mountResult(hosts.result, {
      view,
      fresh,
      act: async (action) => {
        const next = (await calls.act(action)).view
        if (next.result) o.whatNext(next)
        return next
      },
      say: (t) => {
        hosts.live.textContent = t
      },
    })
    if (view.result) o.whatNext(view)
    return
  }
  const result = view.result
  if (!result) return
  const stage = new PixelStage(hosts.result, {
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
  hosts.live.textContent = [view.label, ...d.screen.lines].join(' ')
  o.whatNext(view)
}

/** Plays `view` (or shows its result when it is finished). */
export function playSolo(game: GameClient, view: SoloView, hosts: SoloHosts, calls: SoloCalls, o: SoloPlayOptions): void {
  if (view.finished) {
    showResult(game, view, hosts, calls, o, false)
    return
  }
  let lock: LockState = 'none'
  let locked: unknown | null = null
  let input: InputHandle | null = null
  let current = view
  input = game.mountInput(hosts.play, {
    surface: 'solo',
    task: view.task,
    locked: () => locked,
    lockState: () => lock,
    timeLeft: () => null,
    durationMs: 0,
    tv: false,
    cue: () => false,
    intro: game.facts.instruction,
    notes: () => [],
    mine: () => current.mine,
    checkpointsMs: [],
    act: async (action) => {
      const r = await calls.act(action)
      current = r.view
      input?.update()
      return r.reply
    },
    say: (t) => {
      hosts.live.textContent = t
    },
    lock: (submission) => {
      if (lock === 'sending' || lock === 'locked') return
      lock = 'sending'
      input?.update()
      calls.submit(submission).then(
        (done) => {
          lock = 'locked'
          locked = done.locked
          input?.update()
          // Let the locked state show for a moment, then the result.
          setTimeout(() => {
            input?.destroy()
            input = null
            showResult(game, done, hosts, calls, o, true)
          }, 700)
        },
        (e: Error) => {
          lock = 'none'
          input?.update()
          o.message(e.message)
        },
      )
    },
  })
}
