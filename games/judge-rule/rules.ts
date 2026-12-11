/**
 * Rules the Judge can have: one condition, or two conditions that must both hold and concern
 * different properties.
 *
 *   Shape: triangle or square. Pattern: striped or plain.
 *   Dots under the shape: exactly one, exactly two, exactly three, or at least two.
 *
 * That is 8 single rules and 20 pairs, 28 in all.
 */
import type { Card } from './cards.ts'

export type Condition =
  | { prop: 'shape'; value: 'triangle' | 'square' }
  | { prop: 'pattern'; value: 'striped' | 'plain' }
  | { prop: 'dots'; value: 'one' | 'two' | 'three' | 'at-least-two' }

export type Rule = readonly Condition[]

export const CONDITIONS: readonly Condition[] = [
  { prop: 'shape', value: 'triangle' },
  { prop: 'shape', value: 'square' },
  { prop: 'pattern', value: 'striped' },
  { prop: 'pattern', value: 'plain' },
  { prop: 'dots', value: 'one' },
  { prop: 'dots', value: 'two' },
  { prop: 'dots', value: 'three' },
  { prop: 'dots', value: 'at-least-two' },
]

export function holds(c: Condition, card: Card): boolean {
  switch (c.prop) {
    case 'shape':
      return card.shape === c.value
    case 'pattern':
      return card.pattern === c.value
    case 'dots':
      if (c.value === 'at-least-two') return card.dots >= 2
      return card.dots === { one: 1, two: 2, three: 3 }[c.value]
  }
}

/** The Judge's verdict on a card: YES when every condition holds. */
export function verdict(rule: Rule, card: Card): boolean {
  return rule.every((c) => holds(c, card))
}

export function isAllowedRule(rule: Rule): boolean {
  if (rule.length === 1) return true
  return rule.length === 2 && rule[0]!.prop !== rule[1]!.prop
}

/** Every allowed rule. */
export function allRules(): Rule[] {
  const out: Rule[] = CONDITIONS.map((c) => [c])
  for (let i = 0; i < CONDITIONS.length; i++) {
    for (let j = i + 1; j < CONDITIONS.length; j++) {
      const pair = [CONDITIONS[i]!, CONDITIONS[j]!]
      if (isAllowedRule(pair)) out.push(pair)
    }
  }
  return out
}

const DOT_WORDS = { one: 'exactly one dot', two: 'exactly two dots', three: 'exactly three dots', 'at-least-two': 'at least two dots' }
const SHAPE_WORDS = { triangle: 'triangles', square: 'squares' }

/** The rule in plain words, as the Judge states it at the end. */
export function ruleWords(rule: Rule): string {
  const shape = rule.find((c) => c.prop === 'shape')
  const pattern = rule.find((c) => c.prop === 'pattern')
  const dots = rule.find((c) => c.prop === 'dots')
  const dotsText = dots ? DOT_WORDS[dots.value as keyof typeof DOT_WORDS] : ''
  if (shape && pattern) return `${pattern.value} ${SHAPE_WORDS[shape.value as keyof typeof SHAPE_WORDS]}`
  if (shape && dots) return `${SHAPE_WORDS[shape.value as keyof typeof SHAPE_WORDS]} with ${dotsText}`
  if (pattern && dots) return `${pattern.value}, with ${dotsText}`
  if (shape) return SHAPE_WORDS[shape.value as keyof typeof SHAPE_WORDS]
  if (pattern) return pattern.value
  return dotsText
}
