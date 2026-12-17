/**
 * A room was created: its three separate things, in this order: the player link (safe to share), the
 * private controls, and the stage URL for streaming software. Addresses are built from the server's
 * PUBLIC_URL when it has one, otherwise from this page's own address.
 */
import { paths } from '@duncederby/shared/protocol.ts'
import { copyText } from '../common/copy.ts'

export interface Created {
  ok: true
  room: string
  mode: 'rehearsal' | 'measured'
  secret: string
  publicUrl: string | null
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

export function showCreated(c: Created, form: HTMLFormElement): void {
  const base = c.publicUrl ?? location.origin
  $('room-code').textContent = c.room
  $<HTMLInputElement>('player-link').value = `${base}${paths.player(c.room)}`
  $<HTMLInputElement>('stage-link').value = `${base}${paths.stage(c.room)}`
  $<HTMLAnchorElement>('open-control').href = `${base}${paths.control(c.room)}#k=${c.secret}`
  for (const [button, field] of [
    ['copy-player', 'player-link'],
    ['copy-stage', 'stage-link'],
  ] as const)
    $(button).addEventListener('click', (e) => void copyText($<HTMLInputElement>(field).value, e.currentTarget as HTMLElement))
  form.hidden = true
  $('created').hidden = false
  $('copy-player').focus()
}
