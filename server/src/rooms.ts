/** All rooms on this server, by code. */
import { createRng } from '@duncederby/shared/profile/rng.ts'
import { randomRoomCode } from '@duncederby/shared/room-code.ts'
import { Room, type RoomDeps } from './room.ts'

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>()
  private readonly deps: RoomDeps
  private readonly maxRooms: number
  private readonly idleSince = new Map<string, number>()

  constructor(deps: RoomDeps, maxRooms: number) {
    this.deps = deps
    this.maxRooms = maxRooms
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

  create(hostToken: string): Room | null {
    if (this.rooms.size >= this.maxRooms) return null
    const rng = createRng(this.deps.random32())
    let code = randomRoomCode(rng)
    for (let i = 0; this.rooms.has(code); i++) {
      if (i > 1000) return null
      code = randomRoomCode(rng)
    }
    const room = new Room(code, hostToken, this.deps)
    this.rooms.set(code, room)
    return room
  }

  /** Removes rooms nobody has been connected to for `idleMs`. Returns the removed codes. */
  sweep(idleMs: number): string[] {
    const now = this.deps.now()
    const removed: string[] = []
    for (const [code, room] of this.rooms) {
      if (room.connectedCount() > 0) {
        this.idleSince.delete(code)
        continue
      }
      const since = this.idleSince.get(code) ?? now
      this.idleSince.set(code, since)
      if (now - since >= idleMs) {
        room.dispose()
        this.rooms.delete(code)
        this.idleSince.delete(code)
        this.deps.log({ type: 'room_closed', room: code })
        removed.push(code)
      }
    }
    return removed
  }

  disposeAll(): void {
    for (const room of this.rooms.values()) room.dispose()
    this.rooms.clear()
  }
}
