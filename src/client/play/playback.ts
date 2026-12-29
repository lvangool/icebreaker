import { Quaternion, Vector3 } from 'three'
import { clamp } from '../../shared/maths.ts'
import { type GameEvent, type GameState, type Snapshot, unpackSnapshot } from '../../shared/protocol.ts'

// what arrives from the game is shown a moment later, on one steady clock. that way the picture is smooth
// even when messages come in bunches, and a hit is seen, heard and felt in the same frame.

type Queued = { at: number; event: GameEvent } | { at: number; state: GameState }

/** how much to hold back, in ms: enough to always have the next picture ready */
const LOCAL_DELAY = 26
const LEAST_REMOTE_DELAY = 45
const MOST_REMOTE_DELAY = 240
/** so far behind that catching up smoothly makes no sense */
const TOO_LATE = 2500
/** how far back to judge the connection: long enough to catch a bad spell, short enough to forget it */
const JUDGED_MS = 4000
const JUDGED_MESSAGES = 90
/** before anything is known, expect an ordinary home network */
const UNKNOWN_LATENESS = 60

export class Playback {
  /** 1 is normal speed. slow motion sets it lower, and it catches up afterwards */
  rate = 1
  now = 0
  private readonly local: boolean
  private readonly queue: Queued[] = []
  private readonly snapshots: Snapshot[] = []
  private readonly arrivals: Array<{ when: number; lead: number }> = []
  private started = false

  constructor(local: boolean) {
    this.local = local
  }

  addSnapshot(data: ArrayBuffer): void {
    const snapshot = unpackSnapshot(data)
    this.sync(snapshot.at)
    const last = this.snapshots.at(-1)
    if (last && snapshot.at < last.at) return
    this.snapshots.push(snapshot)
  }

  addEvents(events: GameEvent[]): void {
    for (const event of events) this.queue.push({ at: event.at, event })
  }

  /** a new state has no time of its own: it belongs with whatever is arriving right now */
  addState(state: GameState): void {
    this.queue.push({ at: this.live(), state })
  }

  private sync(at: number): void {
    const when = performance.now()
    this.arrivals.push({ when, lead: at - when })
    while (this.arrivals.length > JUDGED_MESSAGES || (this.arrivals.length > 1 && when - this.arrivals[0]!.when > JUDGED_MS)) this.arrivals.shift()
  }

  /** the time in the game at this moment, judged by the messages that had the shortest journey */
  private live(): number {
    if (this.arrivals.length === 0) return this.now
    return performance.now() + this.arrivals.reduce((most, { lead }) => Math.max(most, lead), -Infinity)
  }

  private delay(): number {
    if (this.local) return LOCAL_DELAY
    // wait for all but the slowest twentieth of the messages. waiting for those too would delay every hit
    const leads = this.arrivals.map(({ lead }) => lead).sort((a, b) => a - b)
    const late = leads.length > 8 ? leads.at(-1)! - leads[Math.floor(leads.length * 0.05)]! : UNKNOWN_LATENESS
    // a snapshot comes every 17 ms, so this leaves the next one ready even when it is a little late
    return clamp(28 + late * 1.15, LEAST_REMOTE_DELAY, MOST_REMOTE_DELAY)
  }

  /** move the clock on, and hand out everything that has become due. times in ms */
  advance(elapsed: number, onEvent: (event: GameEvent) => void, onState: (state: GameState) => void): void {
    const wanted = this.live() - this.delay()
    if (!this.started || wanted - this.now > TOO_LATE) {
      this.now = wanted
      this.started = this.arrivals.length > 0
    } else if (this.rate < 1) {
      this.now += elapsed * this.rate
    } else {
      // drift towards the right time: too little to notice, except after slow motion, when it must catch up
      const behind = wanted - (this.now + elapsed)
      const pull = clamp(behind / 160, -0.12, behind > 150 ? 0.6 : 0.12)
      this.now += elapsed * (1 + pull)
    }
    while (this.queue.length > 0 && this.queue[0]!.at <= this.now) {
      const due = this.queue.shift()!
      if ('event' in due) onEvent(due.event)
      else onState(due.state)
    }
    while (this.snapshots.length > 2 && this.snapshots[1]!.at <= this.now) this.snapshots.shift()
  }

  isPresent(block: number): boolean {
    return this.snapshots[0]?.present[block] === 1
  }

  /** where a block is right now. false when there is nothing to show yet */
  read(block: number, position: Vector3, rotation: Quaternion): boolean {
    const [a, b] = this.snapshots
    if (!a) return false
    const p = block * 3
    const r = block * 4
    position.fromArray(a.position, p)
    rotation.fromArray(a.rotation, r)
    if (b && b.present[block] && b.at > a.at) {
      const t = Math.min(1, Math.max(0, (this.now - a.at) / (b.at - a.at)))
      position.lerp(NEXT.fromArray(b.position, p), t)
      rotation.slerp(TURN.fromArray(b.rotation, r), t)
    }
    return true
  }
}

const NEXT = new Vector3()
const TURN = new Quaternion()
