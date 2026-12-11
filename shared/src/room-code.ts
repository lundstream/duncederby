/**
 * Room codes: four letters from an alphabet of consonants only, so a code is never a word and
 * never contains letters that are easy to confuse on a stream (I, O, U and vowels in general).
 * 20^4 = 160 000 codes. A code is the whole join path: example.com/BCDF.
 */
import type { Rng } from './profile/rng.ts'

export const ROOM_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'
export const ROOM_CODE_LENGTH = 4

/** Matches a join path segment, case-insensitive. */
export const ROOM_CODE_PATTERN = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/i

export function isRoomCode(value: unknown): value is string {
  return typeof value === 'string' && ROOM_CODE_PATTERN.test(value)
}

/** Canonical (upper case) form of a code, or null if it is not one. */
export function normalizeRoomCode(value: unknown): string | null {
  return isRoomCode(value) ? value.toUpperCase() : null
}

export function randomRoomCode(rng: Rng): string {
  let code = ''
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[rng.int(0, ROOM_CODE_ALPHABET.length - 1)]
  return code
}
