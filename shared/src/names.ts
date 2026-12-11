/**
 * Names and labels. Every participant has a stable internal id, separate from any label.
 *
 * - Stream rooms show generated labels ("Lurker #4"), so an audience can follow a finalist; free-text
 *   names are off there by default.
 * - Party rooms ask for a name of at most 12 characters; duplicates are allowed and shown with a
 *   visible number ("Anna (2)").
 * Names are rendered as plain text and never written to the statistics or the event log.
 */

export const NAME_MAX = 12

/** Control characters, zero-width and direction marks: never part of a shown name. */
function isHidden(cp: number): boolean {
  return (
    cp <= 0x1f ||
    (cp >= 0x7f && cp <= 0x9f) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x2028 && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2064) ||
    cp === 0xfeff
  )
}

/** A name as typed, cleaned: control characters out, spaces collapsed, at most 12 characters; null if empty. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const plain = [...raw].filter((ch) => !isHidden(ch.codePointAt(0) ?? 0)).join('')
  const collapsed = plain.replace(/\s+/g, ' ').trim()
  const chars = [...collapsed].slice(0, NAME_MAX).join('').trim()
  return chars ? chars : null
}

/** "Anna", or "Anna (2)" when an earlier participant already has the name. */
export function labelFor(name: string, earlier: readonly string[]): string {
  const same = earlier.filter((n) => n.toLowerCase() === name.toLowerCase()).length
  return same === 0 ? name : `${name} (${same + 1})`
}

/** A generated label in join order: "Lurker #4". */
export function generatedLabel(n: number): string {
  return `Lurker #${n}`
}
