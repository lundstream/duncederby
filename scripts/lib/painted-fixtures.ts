/**
 * What the painted reveal says and shows for every synthetic round of party-fixtures.ts, read from the
 * real component (painted-page.ts): the text it draws, the words it gives a screen reader and its pixels.
 */
import type { PointsView } from '../../shared/src/protocol.ts'
import type { Frame, PaintedPage } from './painted-page.ts'
import { type Fixture, partyFixtures } from './party-fixtures.ts'

export interface Check {
  ok: boolean
  name: string
  detail: string
}

/** Moments of a full race, in ms from the release: one inside every beat before the verdict. */
const BEFORE = [0, 400, 1200, 1700, 2300, 2800, 3300, 3690]
/** A moment after the gavel of the longest race, then 1.5, 10 and 60 seconds after its verdict at 3700. */
const AFTER = [4150, 5200, 13_700, 63_700]

/** Anything that only the verdict may say. */
const VERDICT = /\+\d|Overall|Total|Closest|Furthest|closest|furthest|THE VERDICT|All cuts tied|Only cut|\b\d+(st|nd|rd|th)\b/

export async function checkFixtures(painted: PaintedPage): Promise<Check[]> {
  const out: Check[] = []
  const all = partyFixtures()
  const note = (ok: boolean, name: string, detail = ''): void => {
    out.push({ ok, name: `fixture ${name}`, detail })
  }
  const pv = (f: Fixture): PointsView => f.view.snap.game?.points as PointsView
  const file = (f: Fixture, age: number, size = ''): string => `.verify/fixtures/${f.id}-${age}${size}.png`

  for (const f of all) {
    const reveal = pv(f).reveal as NonNullable<PointsView['reveal']>
    const rows = reveal.rows
    const places = [...new Set(rows.flatMap((r) => (r.place === null ? [] : [r.place])))]
    const race = places.length > 1
    // The verdict's own moment depends on how many batches of names there are.
    const verdictAt = race ? 1600 + Math.min(3, places.length - 2) * 500 + 600 : 0

    const before: Array<[number, Frame]> = []
    for (const age of BEFORE) if (age < verdictAt) before.push([age, await painted.draw(f.view, age, { file: file(f, age) })])
    const names = new Set(rows.map((r) => r.label))
    const early = before.filter(([, x]) => VERDICT.test(x.said) || x.texts.some((t) => VERDICT.test(t)))
    const unnamed = before.filter(([age, x]) => age < 1600 && x.texts.some((t) => names.has(t)))
    if (race)
      note(
        early.length === 0 && unnamed.length === 0,
        `${f.id}: no place, point, total or extreme before the verdict, and no name before its batch`,
        [...early, ...unnamed].map(([age, x]) => `${age}: ${x.said} ${x.texts.join('|')}`).join(' // '),
      )

    const after: Frame[] = []
    for (const age of AFTER) after.push(await painted.draw(f.view, age, { file: file(f, age) }))
    const settled = after[0] as Frame
    note(
      after.every((x) => x.digest === settled.digest && x.said === settled.said) && settled.settledAtMs === (race ? verdictAt + 420 : 0),
      `${f.id}: the settled picture is the same 1.5, 10 and 60 s after the verdict`,
      `settled at ${settled.settledAtMs}, digests ${after.map((x) => x.digest.slice(0, 8)).join()}`,
    )

    // The table: the server's standings in the server's order, with this round's points beside them.
    const table = pv(f).standings
    const shown = table.length > 8 ? table.slice(0, 7) : table
    const at = shown.map((s) => settled.texts.lastIndexOf(s.total))
    const listed = shown.every((s) => settled.texts.includes(s.label)) && at.every((i) => i >= 0)
    const order = settled.texts.filter((t, i) => shown.some((s) => s.label === t) && i > settled.texts.indexOf('Overall'))
    note(
      listed && order.join('|') === shown.map((s) => s.label).join('|'),
      `${f.id}: ${shown.length} players in the official order with their totals${table.length > 8 ? ', the others counted' : ''}`,
      settled.texts.join(' | '),
    )
    if (table.length > 8) note(settled.texts.includes(`+${table.length - 7} more`), `${f.id}: "+${table.length - 7} more"`, settled.texts.join(' | '))
    // At the sizes of a small TV nothing about the words changes.
    for (const [w, h] of [
      [1280, 720],
      [1366, 768],
    ] as const) {
      const small = await painted.draw(f.view, 63_700, { w, h, file: file(f, 63_700, `-${w}x${h}`) })
      note(small.said === settled.said && small.texts.join('|') === settled.texts.join('|'), `${f.id}: the same words at ${w} x ${h}`, small.texts.join(' | '))
    }
  }

  const by = (id: string): Fixture => all.find((f) => f.id === id) as Fixture
  const settledOf = (id: string, o: { reduced?: boolean } = {}): Promise<Frame> => painted.draw(by(id).view, 63_700, o)
  const says = async (id: string, what: string, yes: RegExp[], no: RegExp[] = []): Promise<void> => {
    const x = await settledOf(id)
    const board = x.texts.join('\n')
    const wrong = [...yes.filter((re) => !re.test(board) || !re.test(x.said)), ...no.filter((re) => re.test(board) || re.test(x.said))]
    note(wrong.length === 0, `${id}: ${what}`, `${wrong.join(' ')} in ${x.said} // ${x.texts.join(' | ')}`)
  }
  await says(
    'eight',
    'a unique closest and furthest, with their splits',
    [/Closest this round · Bartholomew [\d.]+% \/ [\d.]+%/, /Furthest · Fitzgerald [\d.]+% \/ [\d.]+%/],
    [/px|Off by/],
  )
  await says('tied-best-same-cut', 'a shared best place is counted', [/Joint closest · 2 players/, /\+6\.5/], [/Closest this round/])
  await says('tied-best-opposite', 'a best place shared on two sides is counted', [/Joint closest · 2 players/])
  await says('tied-worst-opposite', 'a last place shared on two sides is counted', [/Joint furthest · 2 players/], [/Furthest ·/])
  await says('winner-on-best', 'three winners on the best boundary', [/Joint closest · 3 players/])
  await says('same-rounded', 'two ranks that print the same get two decimals', [/Anna \d+\.\d\d% \/ \d+\.\d\d%/, /Bo \d+\.\d\d% \/ \d+\.\d\d%/])
  await says('perfect', '"Perfect split" for equal areas', [/Perfect split/], [/Best cut/])
  await says('all-tied', 'all tied, no furthest', [/All cuts tied/, /No cut · Anastasia/], [/urthest/, /THE VERDICT/])
  await says('one-valid', 'one valid cut, no furthest', [/Only cut · Bartholomew [\d.]+% \/ [\d.]+%/], [/urthest/, /THE VERDICT/])
  await says('none-valid', 'nobody cut', [/No cuts this round/], [/urthest|losest/, /THE VERDICT/])
  await says('one-missing', 'a missing entry is named apart and is not the furthest', [/No cut · Fitzgerald/, /Furthest · Gwendolyn/], [/\b0\.0%/])

  // Two places on either side of the best cut: all of their lines are marked, none is picked.
  for (const [id, word] of [
    ['tied-best-opposite', 'Closest'],
    ['tied-worst-opposite', 'Furthest'],
  ] as const) {
    const x = await settledOf(id)
    note(x.texts.filter((t) => t === word).length === 2, `${id}: both lines are marked "${word}"`, x.texts.join(' | '))
  }

  // Labels that cannot be told apart: the official standings without this round's points.
  {
    const x = await settledOf('ambiguous-labels')
    const twin = pv(by('ambiguous-labels')).standings.filter((s) => s.label === 'Bartholomew')
    note(
      !x.texts.includes('Round') &&
        !x.texts.some((t) => /^\+[\d.]+$/.test(t)) &&
        !/\+\d/.test(x.said) &&
        x.texts.includes('Overall') &&
        x.texts.includes('Total'),
      'ambiguous-labels: no Round column and no award for anyone',
      x.texts.join(' | '),
    )
    note(
      twin.length === 2 &&
        x.texts.filter((t) => t === 'Bartholomew').length === 2 &&
        twin.every((s) => x.texts.includes(s.total)) &&
        /Closest this round · Bartholomew/.test(x.said),
      'ambiguous-labels: the standings, the cake and the round in words are still there',
      x.texts.join(' | '),
    )
  }

  // The names of a beat stand alone: the batch before them is gone, and nobody else is named.
  {
    const f = by('eight')
    const named = async (age: number): Promise<string> => {
      const x = await painted.draw(f.view, age)
      return x.texts.filter((t) => pv(f).standings.some((s) => s.label === t)).join()
    }
    const beats = [await named(1700), await named(2300), await named(2800), await named(3300)]
    note(
      beats.join(' / ') === 'Fitzgerald,Gwendolyn / Christopher,Anastasia (2) / Maximiliano,Anastasia / Bartholomew,Wilhelmina',
      'eight: one batch of names at a time, in the order of their lines',
      beats.join(' / '),
    )
  }

  // Reduced motion: the same beats and words; only the gavel and the glow stand still.
  {
    const f = by('eight')
    const ages = [...BEFORE, 3900, ...AFTER]
    const frames = await Promise.all(
      [false, true].map(async (reduced) => {
        const list: Frame[] = []
        for (const age of ages) list.push(await painted.draw(f.view, age, { reduced }))
        return list
      }),
    )
    const [full, calm] = frames as [Frame[], Frame[]]
    note(
      full.every((x, i) => x.said === calm[i]?.said && x.texts.join('|') === calm[i]?.texts.join('|')) && full.at(-1)?.digest === calm.at(-1)?.digest,
      'eight: reduced motion has the same beats, words and settled picture',
    )
    const moving = full[ages.indexOf(3900)]?.digest !== full.at(-1)?.digest
    const still = calm[ages.indexOf(3900)]?.digest === calm.at(-1)?.digest
    note(moving && still, 'eight: the gavel moves at the verdict, and not with reduced motion', `${moving}, ${still}`)
  }
  return out
}
