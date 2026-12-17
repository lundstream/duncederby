/**
 * Names and labels. Every participant has a stable internal id, separate from any label.
 *
 * - Stream rooms show generated labels ("Lurker #4"), so an audience can follow a finalist; free-text
 *   names are off there by default.
 * - Party rooms ask for a name of at most 12 characters; duplicates are allowed and shown with a
 *   visible number ("Anna (2)"). No two participants of a room are shown with the same label.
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

/**
 * What two labels are compared by: the way they look. Case, the space between words, composed and
 * decomposed letters and signs that take no room on a screen make no difference.
 */
export function labelKey(label: string): string {
  return label
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * "Anna", or "Anna (2)" when someone in the room is already shown as "Anna". `taken` holds the labels
 * shown now, numbers included. A name typed with a number of its own is shown as typed while that
 * is free; when it is not, it gets the next free number like any other Anna: Anna, Anna and "Anna (2)"
 * become "Anna", "Anna (2)" and "Anna (3)".
 */
export function labelFor(name: string, taken: readonly string[]): string {
  const keys = new Set(taken.map(labelKey))
  if (!keys.has(labelKey(name))) return name
  const base = /^(.*?\S)(?: \(\d+\))+$/u.exec(name)?.[1] ?? name
  let n = 2
  while (keys.has(labelKey(`${base} (${n})`))) n++
  return `${base} (${n})`
}

/** A generated label in join order: "Lurker #4". */
export function generatedLabel(n: number): string {
  return `Lurker #${n}`
}
