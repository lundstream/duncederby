/** All rooms on this server, by code. */
import type { RoomMode, RoomPreset } from '@duncederby/shared/protocol.ts'
import { createRng } from '@duncederby/shared/profile/rng.ts'
import { randomRoomCode } from '@duncederby/shared/room-code.ts'
import { newSecret } from './control-auth.ts'
import { Room, type RoomDeps, type RoomOptions } from './room.ts'

export interface CreatedRoom {
  room: Room
  /** The control link's secret. Returned once, to the organizer; only its digest is kept. */
  secret: string
}

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>()
  private readonly deps: RoomDeps
  private readonly maxRooms: number
  private readonly maxControlSessions: number
  /** Told about every room that is removed (the socket layer closes its connections), and why. */
  onRemove: ((room: Room, reason: 'idle' | 'ended') => void) | null = null

  constructor(deps: RoomDeps, maxRooms: number, maxControlSessions = 16) {
    this.deps = deps
    this.maxRooms = maxRooms
    this.maxControlSessions = maxControlSessions
  }

  get count(): number {
    return this.rooms.size
  }

  players(): number {
    let n = 0
    for (const r of this.rooms.values()) n += r.size
    return n
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code)
  }

  create(
    mode: RoomMode,
    setup: { preset: RoomPreset; playlist: readonly string[]; names?: boolean; trial?: { seed: number }; party?: RoomOptions['party']; testing?: boolean },
  ): CreatedRoom | null {
    if (this.rooms.size >= this.maxRooms) return null
    const rng = createRng(this.deps.random32())
    let code = randomRoomCode(rng)
    for (let i = 0; this.rooms.has(code); i++) {
      if (i > 1000) return null
      code = randomRoomCode(rng)
    }
    const secret = newSecret()
    const room = new Room(code, this.deps, { mode, ...setup, controlSecret: secret, maxControlSessions: this.maxControlSessions })
    this.rooms.set(code, room)
    return { room, secret }
  }

  /** Removes rooms without any activity for `idleMs`. Returns the removed codes. */
  sweep(idleMs: number): string[] {
    const now = this.deps.now()
    const removed: string[] = []
    for (const [code, room] of this.rooms) {
      if (now - room.lastActivity < idleMs) continue
      this.remove(room, 'idle')
      removed.push(code)
    }
    return removed
  }

  /** The host ended the party. Ending it again does nothing. */
  end(room: Room): void {
    if (this.rooms.get(room.code) === room) this.remove(room, 'ended')
  }

  private remove(room: Room, reason: 'idle' | 'ended'): void {
    room.dispose()
    this.rooms.delete(room.code)
    this.deps.log({ type: 'room_closed', room: room.code, reason })
    this.onRemove?.(room, reason)
  }

  disposeAll(): void {
    for (const room of this.rooms.values()) room.dispose()
    this.rooms.clear()
  }
}
