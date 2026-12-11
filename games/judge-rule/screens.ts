/**
 * The Judge's Rule in the browser: HTML screens with pixel-art cards, ported from the lab. Everything
 * shown comes from the server's views; the browser never knows a rule or a verdict before the Judge
 * gives it (the player's own asked cards) or before the run is done (solo) or revealed (rooms).
 *
 * Rooms: ask about cards privately, call it (or the clock calls at 60 s), answer the three final
 * cards (each answer is sent at once, so it counts even without a lock), lock the answers.
 * Solo: the lab's steps, with the theory field, and the result on its own screen (mountResult).
 */
import { copyText } from '../../client/src/common/copy.ts'
import type { InputContext, InputHandle, ResultContext } from '../../client/src/kit/contract.ts'
import { h, mount, reducedMotion, sleep } from '../../client/src/kit/dom.ts'
import { pixelCanvas, spriteCanvas } from '../../client/src/kit/pixels.ts'
import { cardGrid } from './card-art.ts'
import { type Card, cardLabel } from './cards.ts'
import { resultText, usefulSentence, usefulTitle } from './text.ts'
import type { JudgeTask, Reason, RunView } from './view.ts'
import './style.css'

const REASON_TEXT: Record<Reason, string> = {
  sure: 'I was sure',
  'two-theories': 'I had two theories and picked one',
  guessed: 'I guessed',
}

/** Under "Ask the Judge about", so a player looking for a missing card knows why it is missing. */
const HELD_BACK = 'Three cards are held back for the final verdicts.'

/** Scale for big cards: 3x where four fit in a row, otherwise 2x. */
const bigScale = (): number => (Math.min(window.innerWidth, 720) >= 340 ? 3 : 2)

export function cardArt(card: Card, scale: number): HTMLCanvasElement {
  return pixelCanvas(cardGrid(card), scale, cardLabel(card))
}

function stamp(yes: boolean, land: boolean): HTMLElement {
  return h(
    'span',
    { class: `stamp ${yes ? 'stamp--yes' : 'stamp--no'}${land ? ' stamp--land' : ''}` },
    h('span', { class: 'stamp__label' }, yes ? 'YES' : 'NO'),
  )
}

function rulesPanel(open: boolean): HTMLElement {
  return h(
    'details',
    { class: 'panel judge-rules', open },
    h('summary', null, 'The secret rule'),
    h('p', null, 'One condition, or two about different things that must both hold.'),
    h(
      'ul',
      null,
      h('li', null, 'Shape: triangle or square.'),
      h('li', null, 'Pattern: striped or plain.'),
      h('li', null, 'Dots under the shape: exactly one, two or three, or at least two.'),
    ),
  )
}

function bench(caption: string, ruling: HTMLElement | null): HTMLElement {
  return h(
    'section',
    { class: 'judge-bench', 'aria-live': 'polite' },
    spriteCanvas('cast-judge', window.innerWidth >= 720 ? 3 : 2, 'The Judge'),
    h('div', { class: 'judge-bench__side' }, ruling, caption ? h('p', { class: 'judge-caption' }, caption) : null),
  )
}

function piles(r: Pick<RunView, 'yes' | 'no' | 'asked'>, newest: string | null): HTMLElement {
  const pile = (title: string, yes: boolean, cards: Card[]): HTMLElement =>
    h(
      'section',
      { class: `judge-pile judge-pile--${yes ? 'yes' : 'no'}`, 'aria-label': `${title} pile` },
      h('h2', { class: 'judge-pile__title' }, stamp(yes, false)),
      h('div', { class: 'judge-pile__cards' }, ...cards.map((c) => h('div', { class: `judge-pile__card${c.id === newest ? ' is-new' : ''}` }, cardArt(c, 2)))),
    )
  const yes = [r.yes, ...r.asked.filter((a) => a.yes).map((a) => a.card)]
  const no = [r.no, ...r.asked.filter((a) => !a.yes).map((a) => a.card)]
  return h('div', { class: 'judge-piles' }, pile('YES', true, yes), pile('NO', false, no))
}

/* ---------- The input: rooms and solo ---------- */

export function mountInput(host: HTMLElement, ctx: InputContext): InputHandle {
  const solo = ctx.surface === 'solo'
  const root = h('div', { class: 'jr' })
  host.replaceChildren(root)
  let busy = false
  let error = ''
  let lastRuling: { card: Card; yes: boolean } | null = null
  let theoryDraft = ''
  /** Solo keeps the answers in the browser until the lock (as the lab did); a room sends each one. */
  const local: Array<boolean | null> = [null, null, null]
  let rendered = ''
  let clockEl: HTMLElement | null = null

  const run = (): RunView | null => ctx.mine() as RunView | null
  const task = ctx.task as JudgeTask

  async function send(action: Record<string, unknown>): Promise<unknown> {
    if (busy) return null
    busy = true
    error = ''
    update(true)
    try {
      return await ctx.act(action)
    } catch (e) {
      error = (e as Error).message
      return null
    } finally {
      busy = false
      update(true)
    }
  }

  async function ask(card: Card): Promise<void> {
    const reply = (await send({ type: 'ask', card: card.id })) as { card: Card; yes: boolean } | null
    if (reply) lastRuling = reply
    update(true)
  }

  /** Seconds to the next moment that matters: the call (while investigating) or the end. */
  function clockText(r: RunView): { text: string; soon: boolean } | null {
    const left = ctx.timeLeft()
    if (left === null) return null
    const elapsed = ctx.durationMs - left
    const call = ctx.checkpointsMs.find((cp) => cp > elapsed)
    if (r.phase === 'investigate' && call !== undefined) {
      const s = Math.max(0, Math.ceil((call - elapsed) / 1000))
      return { text: `Call within ${s} s`, soon: s <= 5 }
    }
    const s = Math.max(0, Math.ceil(left / 1000))
    return { text: `Lock within ${s} s`, soon: s <= 5 }
  }

  function phaseSection(r: RunView): HTMLElement {
    const lock = ctx.lockState()
    if (lock === 'locked' || lock === 'sending' || r.phase === 'reason' || r.phase === 'done') {
      const sending = lock === 'sending'
      return h(
        'section',
        { class: 'judge-phase stack' },
        h('h2', { class: 'judge-headline' }, sending ? 'Locking your answers' : 'Answers locked'),
        r.finals
          ? h(
              'div',
              { class: 'judge-finals' },
              ...r.finals.map((c, i) => h('div', { class: 'judge-final' }, cardArt(c, 2), h('p', { class: 'judge-final__guess' }, guessText(answerAt(r, i))))),
            )
          : null,
        h('p', { class: 'muted' }, solo ? 'The Judge is ready.' : 'Wait for the reveal.'),
      )
    }
    if (lock === 'failed')
      return h('section', { class: 'judge-phase stack' }, h('h2', { class: 'judge-headline' }, 'Too late'), h('p', null, 'Your answers did not count.'))
    switch (r.phase) {
      case 'investigate':
        return h(
          'section',
          { class: 'judge-phase' },
          r.table.length
            ? h(
                'div',
                null,
                h('h2', { class: 'section-label' }, 'Ask the Judge about'),
                h('p', { class: 'judge-held' }, HELD_BACK),
                h(
                  'div',
                  { class: 'judge-table' },
                  ...r.table.map((c) =>
                    h(
                      'button',
                      { class: 'judge-card', type: 'button', disabled: busy, 'aria-label': `Ask about: ${cardLabel(c)}`, onclick: () => void ask(c) },
                      cardArt(c, bigScale()),
                    ),
                  ),
                ),
              )
            : h('div', null, h('p', { class: 'muted' }, 'No cards left to ask about.'), h('p', { class: 'judge-held' }, HELD_BACK)),
          h('button', { class: 'btn btn--wide judge-call', type: 'button', disabled: busy, onclick: () => void send({ type: 'call' }) }, 'Call it'),
        )
      case 'theory': {
        const area = h('textarea', {
          id: 'judge-theory',
          class: 'judge-theory',
          rows: 3,
          maxLength: 300,
          value: theoryDraft,
          oninput: (e: Event) => {
            theoryDraft = (e.target as HTMLTextAreaElement).value
          },
        })
        return h(
          'section',
          { class: 'judge-phase stack' },
          h('label', { for: 'judge-theory', class: 'lead' }, 'Say the rule in your own words'),
          area,
          h('p', { class: 'muted' }, 'You can skip this, but it helps us a lot.'),
          h(
            'div',
            { class: 'cluster' },
            h(
              'button',
              { class: 'btn', type: 'button', disabled: busy, onclick: () => void send({ type: 'theory', text: theoryDraft.trim() || null }) },
              'Next',
            ),
            h('button', { class: 'btn btn--quiet', type: 'button', disabled: busy, onclick: () => void send({ type: 'theory', text: null }) }, 'Skip'),
          ),
        )
      }
      case 'predict': {
        const answers = [0, 1, 2].map((i) => answerAt(r, i))
        const ready = solo ? answers.every((a) => a !== null) : answers.some((a) => a !== null)
        return h(
          'section',
          { class: 'judge-phase stack' },
          r.calledByClock ? h('p', { class: 'badge badge--accent' }, 'Time to call: the final cards are open.') : null,
          h('h2', { class: 'lead' }, 'Will the Judge say YES or NO to these three cards?'),
          h('div', { class: 'judge-finals' }, ...(r.finals ?? []).map((c, i) => finalChoice(c, i, answers[i] ?? null))),
          solo ? null : h('p', { class: 'muted' }, 'Each answer counts as soon as you tap it. An unanswered card counts as wrong.'),
          h(
            'button',
            { class: 'btn btn--wide', type: 'button', disabled: busy || !ready, onclick: () => ctx.lock(solo ? { answers } : {}) },
            r.practice ? 'Show the verdicts' : 'Lock my answers',
          ),
        )
      }
    }
  }

  function answerAt(r: RunView, i: number): boolean | null {
    return solo ? (local[i] ?? null) : (r.answers[i] ?? null)
  }

  function guessText(a: boolean | null): string {
    return a === null ? 'No answer' : `You said ${a ? 'YES' : 'NO'}`
  }

  function finalChoice(card: Card, i: number, answered: boolean | null): HTMLElement {
    const choose = (yes: boolean) => {
      if (solo) {
        local[i] = yes
        update(true)
      } else void send({ type: 'answer', index: i, yes })
    }
    return h(
      'div',
      { class: 'judge-final', role: 'group', 'aria-label': `Card ${i + 1}: ${cardLabel(card)}` },
      cardArt(card, bigScale()),
      h(
        'div',
        { class: 'judge-final__choice' },
        h('button', { class: 'btn btn--yes', type: 'button', disabled: busy, 'aria-pressed': String(answered === true), onclick: () => choose(true) }, 'YES'),
        h('button', { class: 'btn btn--no', type: 'button', disabled: busy, 'aria-pressed': String(answered === false), onclick: () => choose(false) }, 'NO'),
      ),
    )
  }

  function render(r: RunView): void {
    let caption = ''
    let ruling: HTMLElement | null = null
    if (lastRuling && r.phase === 'investigate') {
      ruling = h('div', { class: 'judge-ruling' }, cardArt(lastRuling.card, 2), stamp(lastRuling.yes, true))
      caption = lastRuling.yes ? 'YES. The card goes on the YES pile.' : 'NO. The card goes on the NO pile.'
    } else if (r.phase === 'investigate') {
      caption = r.asked.length === 0 ? 'Pick a card for the Judge to rule on, or call it now.' : 'Pick another card, or call it.'
    }
    clockEl = h('p', { class: 'jr-clock' })
    mount(
      root,
      solo && task.label ? h('h1', null, task.label) : null,
      r.practice ? h('p', { class: 'badge badge--accent judge-practice' }, 'Practice round. It does not count.') : null,
      solo ? null : clockEl,
      rulesPanel(solo || ctx.surface === 'phone'),
      bench(caption, ruling),
      piles(r, lastRuling?.card.id ?? null),
      phaseSection(r),
      error ? h('p', { class: 'judge-error', role: 'alert' }, error) : null,
    )
    ctx.say([caption, error].filter(Boolean).join(' ') || "The Judge's Rule")
  }

  function updateClock(r: RunView): void {
    if (!clockEl) return
    const c = clockText(r)
    if (!c) return
    if (clockEl.textContent !== c.text) clockEl.textContent = c.text
    clockEl.className = `jr-clock${c.soon ? ' jr-clock--soon' : ''}`
  }

  function update(force = false): void {
    const r = run()
    if (!r) return
    const key = JSON.stringify([r, ctx.lockState(), busy, error, local, lastRuling?.card.id])
    if (force || key !== rendered) {
      rendered = key
      render(r)
    }
    updateClock(r)
  }

  update(true)
  return { update: () => update(), destroy: () => host.replaceChildren() }
}

/* ---------- Solo: the result screen (the reason question, then the verdicts) ---------- */

export function mountResult(host: HTMLElement, ctx: ResultContext): InputHandle {
  const root = h('div', { class: 'jr' })
  host.replaceChildren(root)
  let view = ctx.view
  let busy = false
  let error = ''
  let reveal: number | null = null
  const run = (): RunView | null => view.mine as RunView | null

  async function act(action: Record<string, unknown>): Promise<void> {
    if (busy) return
    busy = true
    error = ''
    render()
    const before = run()?.phase
    try {
      view = await ctx.act(action)
    } catch (e) {
      error = (e as Error).message
    }
    busy = false
    if (before !== 'done' && run()?.phase === 'done') return revealVerdicts()
    render()
  }

  /** The verdicts one by one beside the Judge, then the result. */
  async function revealVerdicts(): Promise<void> {
    reveal = 0
    render()
    const step = reducedMotion() ? 0 : 1100
    await sleep(reducedMotion() ? 400 : 500)
    for (let i = 1; i <= 3; i++) {
      reveal = i
      render()
      if (i < 3) await sleep(step)
    }
    await sleep(reducedMotion() ? 0 : 700)
    reveal = null
    render()
    root.querySelector<HTMLElement>('.judge-headline')?.focus({ preventScroll: true })
  }

  function finalCard(r: RunView, card: Card, i: number): HTMLElement {
    const shown = reveal === null || i < reveal
    const verdict = r.verdicts?.[i] as boolean
    const guess = r.answers[i] ?? null
    const right = guess === verdict
    return h(
      'div',
      { class: 'judge-final', role: 'group', 'aria-label': `Card ${i + 1}: ${cardLabel(card)}` },
      cardArt(card, bigScale()),
      h('p', { class: 'judge-final__guess' }, guess === null ? 'No answer' : `You said ${guess ? 'YES' : 'NO'}`),
      shown ? stamp(verdict, false) : h('span', { class: 'judge-final__wait' }, '...'),
      shown ? h('span', { class: `badge ${right ? 'badge--success' : 'badge--danger'}` }, right ? 'Right' : 'Wrong') : null,
    )
  }

  function shareBox(line: string): HTMLElement {
    const button = h(
      'button',
      { class: 'btn btn--secondary', type: 'button', onclick: (e: Event) => void copyText(line, e.currentTarget as HTMLElement) },
      'Copy',
    )
    return h('div', { class: 'panel jr-share' }, h('p', null, line), button)
  }

  function usefulSection(r: RunView): HTMLElement | null {
    const u = r.useful
    if (u) {
      return h(
        'section',
        { class: 'panel judge-useful stack' },
        h('h3', { class: 'judge-useful__title' }, usefulTitle(u)),
        h('div', { class: 'judge-ruling' }, cardArt(u.card, bigScale()), stamp(u.yes, false)),
        h('p', null, usefulSentence(u)),
      )
    }
    if (!r.usefulAvailable) return null
    return h(
      'button',
      { class: 'btn btn--secondary btn--wide judge-useful-button', type: 'button', disabled: busy, onclick: () => void act({ type: 'useful-card' }) },
      'Show a useful card',
    )
  }

  function render(): void {
    const r = run()
    if (!r) {
      mount(root, h('p', null, 'Nothing to show.'))
      return
    }
    const head = [r.practice ? h('p', { class: 'badge badge--accent judge-practice' }, 'Practice round. It does not count.') : null]
    if (r.phase === 'reason') {
      mount(
        root,
        ...head,
        h(
          'section',
          { class: 'judge-phase stack judge-reason' },
          h('p', { class: 'muted' }, 'Your answers are locked.'),
          h('h2', { class: 'lead' }, 'Why did you call it when you did?'),
          ...(Object.keys(REASON_TEXT) as Reason[]).map((k) =>
            h(
              'button',
              { class: 'btn btn--secondary btn--wide', type: 'button', disabled: busy, onclick: () => void act({ type: 'reason', reason: k }) },
              REASON_TEXT[k],
            ),
          ),
          h('button', { class: 'btn btn--quiet btn--wide', type: 'button', disabled: busy, onclick: () => void act({ type: 'see-result' }) }, 'See result'),
        ),
        error ? h('p', { class: 'judge-error', role: 'alert' }, error) : null,
      )
      ctx.say('Your answers are locked. Why did you call it when you did?')
      return
    }
    if (r.phase !== 'done' || !r.finals) {
      mount(root, h('p', null, 'Nothing to show yet.'))
      return
    }
    const finals = h('div', { class: 'judge-finals' }, ...r.finals.map((c, i) => finalCard(r, c, i)))
    if (reveal !== null) {
      const i = Math.max(0, reveal - 1)
      const card = r.finals[i] as Card
      mount(
        root,
        ...head,
        bench(
          reveal > 0 ? `Card ${reveal} of 3.` : 'The Judge rules on your three cards.',
          h('div', { class: 'judge-ruling' }, cardArt(card, 2), reveal > 0 ? stamp(r.verdicts?.[i] === true, true) : null),
        ),
        h('section', { class: 'judge-phase stack' }, h('h2', { class: 'lead' }, 'The verdicts'), finals),
      )
      return
    }
    const t = resultText(r)
    if (!t) return
    mount(
      root,
      ...head,
      h(
        'section',
        { class: 'judge-phase stack' },
        h('h2', { class: 'judge-headline', tabindex: -1 }, t.headline),
        finals,
        t.misses.length ? h('div', { class: 'judge-misses stack' }, ...t.misses.map((m) => h('p', null, m))) : null,
        h(
          'div',
          { class: 'panel judge-result stack' },
          t.theory ? h('p', { class: 'judge-result__theory' }, t.theory) : null,
          h('p', { class: 'lead' }, t.rule),
          h('p', null, t.called ? `${t.called} ${t.fit}` : t.fit),
          t.judge ? h('p', { class: 'muted' }, t.judge) : null,
        ),
        r.share ? shareBox(r.share) : null,
        r.practice ? null : usefulSection(r),
        error ? h('p', { class: 'judge-error', role: 'alert' }, error) : null,
      ),
    )
    ctx.say([t.headline, ...t.misses, t.rule, t.called ?? '', t.fit, t.judge ?? ''].filter(Boolean).join(' '))
  }

  // A practice is done at once: play its verdicts. A scored run asks the reason question first.
  if (run()?.phase === 'done' && ctx.fresh) void revealVerdicts()
  else render()
  return { update: () => render(), destroy: () => host.replaceChildren() }
}
