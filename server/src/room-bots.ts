/**
 * Server-run test bots: participants of a Rehearsal room that live inside the server (no socket).
 * The organizer adds them from the control page ("Add test bots"), and the Try page puts them in its
 * rooms. Measured rooms never have them.
 *
 * Each bot plays every round it is in with the round's own game bot (`games/<id>/bot.ts`), through
 * the same room actions a phone uses, and sees only what its phone would: the public task and its
 * own private view. Its skill and pace come from its number; its choices from the room's bot seed,
 * its number and the round's seed, so a round played again (the Try page) gets the same choices.
 * Nothing here names a game.
 */
import { botDelayMs, botProfile, botRoundSeed } from '@duncederby/shared/game/bots.ts'
import type { GameBot } from '@duncederby/shared/game/contract.ts'

/** What a bot needs from its room. */
export interface BotRoom {
  schedule(fn: () => void, ms: number): () => void
  bot(game: string): Promise<GameBot | null>
  /** The round `played` is the room's round and still open. */
  isOpen(played: number): boolean
  /** The participant's private view in the round, as its phone would get it. */
  view(id: string, played: number): unknown | null
  act(id: string, played: number, action: unknown): { ok: true; reply: unknown } | { ok: false; error: string }
  submit(id: string, played: number, input: unknown): { ok: boolean }
}

export interface BotRound {
  played: number
  game: string
  /** The game's public task. */
  task: unknown
  /** The round's task seed. */
  seed: number
  durationMs: number
  checkpointsMs: readonly number[]
  /** Everyone in the round; the server-run bots among them play. */
  participants: readonly string[]
}

export class ServerBots {
  private readonly numbers = new Map<string, number>()
  private cancels: Array<() => void> = []
  /** Moves on with every round, so a bot still thinking about an earlier round stops. */
  private generation = 0
  private readonly room: BotRoom
  private readonly runSeed: number

  constructor(room: BotRoom, runSeed: number) {
    this.room = room
    this.runSeed = runSeed >>> 0
  }

  /** Registers a bot; returns its number (1, 2, 3 ...). */
  add(id: string): number {
    const n = this.numbers.size + 1
    this.numbers.set(id, n)
    return n
  }

  has(id: string): boolean {
    return this.numbers.has(id)
  }

  get count(): number {
    return this.numbers.size
  }

  /** A round opened: every bot in it plays after its own share of the clock. */
  roundOpened(r: BotRound): void {
    this.stop()
    const generation = this.generation
    for (const id of r.participants) {
      const n = this.numbers.get(id)
      if (n === undefined) continue
      const profile = botProfile(n)
      const delay = botDelayMs(r.durationMs, 0, r.checkpointsMs, profile.wait)
      this.cancels.push(this.room.schedule(() => void this.play(id, n, profile.skill, r, generation), delay))
    }
  }

  /** Cancels every planned move (a round closed, the room is going). */
  stop(): void {
    this.generation++
    for (const c of this.cancels) c()
    this.cancels = []
  }

  private async play(id: string, n: number, skill: number, r: BotRound, generation: number): Promise<void> {
    const current = (): boolean => generation === this.generation && this.room.isOpen(r.played)
    if (!current()) return
    const bot = await this.room.bot(r.game)
    if (!bot || !current()) return
    let input: unknown
    try {
      input = await bot.play({
        task: r.task,
        seed: botRoundSeed(this.runSeed, n, r.seed),
        skill,
        view: () => (current() ? this.room.view(id, r.played) : null),
        act: async (action) => {
          if (!current()) throw new Error('The round is over.')
          const out = this.room.act(id, r.played, action)
          if (!out.ok) throw new Error(out.error)
          return out.reply
        },
      })
    } catch {
      return
    }
    if (input === null || input === undefined || !current()) return
    this.room.submit(id, r.played, input)
  }
}
