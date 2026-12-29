import { Game } from './game.ts'
import { clamp } from './maths.ts'
import {
  cleanName, packSnapshot, type ClientMessage, type Seat, type ServerMessage,
} from './protocol.ts'

// one running game and the people watching it. the same class runs in a worker for two people at one
// screen, and on the server for two devices.

export const TICK_MS = 1000 / 60
/** after a hiccup, skip time instead of racing to catch up */
const LONGEST_TICK = 50
/** how often a sleeping sheet is sent anyway, to keep clocks aligned */
const HEARTBEAT = 500

export interface Audience {
  send(message: ServerMessage): void
  sendSnapshot(snapshot: ArrayBuffer): void
}

export class Session {
  readonly game: Game
  private readonly audience: Audience
  /** on a shared screen one person presses the button for both */
  private readonly shared: boolean
  private lastTick: number | null = null
  private lastSnapshot = -Infinity
  private wasMoving = true

  constructor(audience: Audience, shared: boolean, nextSeed: () => number) {
    this.audience = audience
    this.shared = shared
    this.game = new Game(nextSeed)
  }

  begin(first?: Seat): void {
    this.game.start(first)
    this.wasMoving = true
    this.lastSnapshot = -Infinity
    this.publishState()
  }

  handle(seat: Seat, message: ClientMessage): void {
    const { game } = this
    switch (message.type) {
      case 'aim':
        this.audience.send({
          type: 'aim', seat, x: bounded(message.x), z: bounded(message.z), raise: clamp(message.raise, 0, 1),
        })
        return
      case 'strike': {
        const { committed } = game.state
        if (game.strike(seat, message.x, message.z, message.power) && committed !== game.state.committed) {
          this.publishState()
        }
        return
      }
      case 'again':
        if (game.state.phase !== 'over') return
        game.state.ready[seat] = true
        if (this.shared || (game.state.ready[0] && game.state.ready[1])) this.begin()
        else this.publishState()
        return
      case 'bar':
        game.visitBar(this.shared ? [0, 1] : [seat], message.inside)
        this.publishState()
        return
      case 'name':
        game.state.names[seat] = cleanName(message.name, seat)
        this.publishState()
        return
    }
  }

  setConnected(seat: Seat, connected: boolean): void {
    this.game.state.connected[seat] = connected
    this.publishState()
  }

  publishState(): void {
    this.audience.send({ type: 'state', state: this.game.state })
  }

  snapshot(): ArrayBuffer {
    const { clock, sheet } = this.game
    return packSnapshot(clock, { present: sheet.present, position: sheet.middles(), rotation: sheet.rotation })
  }

  tick(now: number): void {
    const elapsed = this.lastTick === null ? TICK_MS : Math.min(LONGEST_TICK, now - this.lastTick)
    this.lastTick = now
    const { game } = this
    const changed = game.advance(elapsed)

    const events = game.takeEvents()
    if (events.length > 0) this.audience.send({ type: 'events', events })
    if (changed) this.publishState()

    // one more after the last movement, so everyone ends on the resting position
    const moving = game.moving
    if (moving || this.wasMoving || game.clock - this.lastSnapshot > HEARTBEAT) {
      this.lastSnapshot = game.clock
      this.audience.sendSnapshot(this.snapshot())
    }
    this.wasMoving = moving
  }
}

const bounded = (value: number): number => clamp(value, -400, 400)
