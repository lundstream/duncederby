/** The Markdown table of sprites in docs/graphic-profile.md, generated from the manifest. */
import { SPRITES } from './manifest.ts'

export const TABLE_START = '<!-- sprite-table:start -->'
export const TABLE_END = '<!-- sprite-table:end -->'

export function spriteTableMarkdown(): string {
  const rows = SPRITES.map((s) => `| \`${s.id}\` | ${s.placeholder.width} x ${s.placeholder.height} | ${s.description} |`)
  return ['| Sprite id | Size (px) | Use |', '|-----------|-----------|-----|', ...rows].join('\n')
}

/** Replaces the table between the markers in a Markdown document. */
export function withSpriteTable(markdown: string): string {
  const start = markdown.indexOf(TABLE_START)
  const end = markdown.indexOf(TABLE_END)
  if (start < 0 || end < start) throw new Error('sprite table markers not found')
  return `${markdown.slice(0, start + TABLE_START.length)}\n${spriteTableMarkdown()}\n${markdown.slice(end)}`
}
