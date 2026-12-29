import { LARGE } from '../../shared/layout.ts'
import type { GameEvent, Snapshot } from '../../shared/protocol.ts'
import { Film, slowMotion } from './film.ts'

// the hit that brought the penguin down, once more and in slow motion. the recorder keeps what arrived since
// the last swing, and the replay hands it out again just as the live game did.

type Swing = Extract<GameEvent, { type: 'swing' }>

/** ms of the game to show before the swing, and after the penguin has dropped */
const LEAD = 420
const TAIL = 640
/** a penguin that falls later than this after a swing fell because of a hit we never heard about */
const LONGEST = 12_000
/** how gradually it slows down and speeds up again, in ms */
const EASE = 260

export class Recorder {
  private snapshots: Snapshot[] = []
  private events: GameEvent[] = []

  addSnapshot(snapshot: Snapshot): void {
    this.snapshots.push(snapshot)
  }

  addEvent(event: GameEvent): void {
    if (event.type === 'card') return
    if (event.type === 'swing') {
      this.events = []
      // one from before the start has to stay, or there would be no picture to start with
      const first = this.snapshots.findLastIndex(({ at }) => at <= event.at - LEAD)
      this.snapshots.splice(0, Math.max(0, first))
    }
    this.events.push(event)
  }

  /** null when there was no fall, or when part of it was missed */
  replay(): Replay | null {
    const swing = this.events[0]
    const fall = this.events.find((event) => event.type === 'gone' && event.block === LARGE)
    if (swing?.type !== 'swing' || !fall || fall.at - swing.at > LONGEST || this.snapshots.length === 0) return null
    return new Replay(this.snapshots, this.events, swing, fall.at)
  }
}

export class Replay extends Film {
  override pace = 1
  readonly swing: Swing
  private readonly events: GameEvent[]
  private readonly hitAt: number
  private readonly fallAt: number

  constructor(snapshots: Snapshot[], events: GameEvent[], swing: Swing, fallAt: number) {
    super()
    this.snapshots = [...snapshots]
    this.events = [...events]
    this.swing = swing
    this.fallAt = fallAt
    this.hitAt = events.find((event) => event.type === 'hit')?.at ?? swing.at
    this.now = swing.at - LEAD
  }

  get over(): boolean {
    return this.now >= this.fallAt + TAIL
  }

  /** `elapsed` in real ms */
  advance(elapsed: number, onEvent: (event: GameEvent) => void): void {
    this.pace = this.wantedPace()
    this.now += elapsed * this.pace
    this.handOut(onEvent)
    this.dropOldSnapshots()
  }

  /** stop here, with everything that was still to come */
  finish(onEvent: (event: GameEvent) => void): void {
    this.now = Math.max(this.now, this.fallAt + TAIL, this.events.at(-1)?.at ?? 0)
    this.handOut(onEvent)
    this.dropOldSnapshots()
  }

  private handOut(onEvent: (event: GameEvent) => void): void {
    while (this.events.length > 0 && this.events[0]!.at <= this.now) onEvent(this.events.shift()!)
  }

  /** slow around the hit and around the fall, normal in between */
  private wantedPace(): number {
    const outside = (from: number, to: number): number => Math.max(0, from - this.now, this.now - to)
    const away = Math.min(outside(this.hitAt - 90, this.hitAt + 260), outside(this.fallAt - 160, this.fallAt + 420))
    return slowMotion(away / EASE)
  }
}
