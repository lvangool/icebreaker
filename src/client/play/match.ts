import { blockAt, BLOCKS, LARGE, PITCH } from '../../shared/layout.ts'
import { keepOn } from '../../shared/game.ts'
import type { ClientMessage, GameEvent, GameState, Refusal, Seat, ServerMessage } from '../../shared/protocol.ts'
import { type Link, type LinkStatus, LocalLink, RemoteLink } from './link.ts'
import type { Input } from './input.ts'
import { Playback } from './playback.ts'
import type { Replay } from './replay.ts'
import { SEAT_COLOR, type Theatre } from './theatre.ts'

// one game as this screen sees it: who may move, where the mallets point, and what gets sent.

export interface MatchEvents {
  state(state: GameState, before: GameState | null): void
  welcome(room: string, seat: Seat | null): void
  refused(reason: Refusal): void
  status(status: LinkStatus): void
  card(seat: Seat, card: number): void
}

const AIM_GAP_MS = 45
/** a mallet with nothing to point at waits above this spot, on its player's side */
const READY = { x: -PITCH / 2, z: PITCH * 2.5 }

export class Match {
  readonly shared: boolean
  /** the state as it is shown, a moment behind the state as it is */
  state: GameState | null = null
  seat: Seat | null = null
  private readonly theatre: Theatre
  private readonly input: Input
  private readonly events: MatchEvents
  private readonly playback: Playback
  private readonly link: Link
  private replay: { film: Replay; done: () => void } | null = null
  private aimed: { x: number; z: number } | null = null
  private remoteAim: { x: number; z: number; raise: number } | null = null
  private lastSent = { when: 0, text: '' }

  constructor(theatre: Theatre, input: Input, where: 'shared' | { room: string | null }, events: MatchEvents) {
    this.theatre = theatre
    this.input = input
    this.events = events
    this.shared = where === 'shared'
    this.playback = new Playback(this.shared)
    theatre.playback = this.playback
    const heard = {
      message: (message: ServerMessage) => this.receive(message),
      snapshot: (data: ArrayBuffer) => this.playback.addSnapshot(data),
      status: (status: LinkStatus) => events.status(status),
    }
    this.link = where === 'shared' ? new LocalLink(heard) : new RemoteLink(where.room, heard)
  }

  close(): void {
    this.link.close()
    this.replay = null
    this.input.mayStrike = false
    this.theatre.playback = null
    for (const hand of this.theatre.hands) {
      hand.aim = null
      hand.held = false
      hand.shown = true
    }
  }

  send(message: ClientMessage, seat?: Seat): void {
    this.link.send(message, seat)
  }

  /** the seat this screen may move right now */
  get acting(): Seat | null {
    const { state } = this
    if (!state || state.phase !== 'playing') return null
    return this.shared || state.turn === this.seat ? state.turn : null
  }

  aim(at: { x: number; z: number } | null): void {
    if (at) this.aimed = { ...at }
  }

  strike(at: { x: number; z: number }, power: number): void {
    const seat = this.acting
    const block = this.target(at)
    if (seat === null || block < 0) return
    this.theatre.hands[seat].letGo(keepOn(block, at.x, at.z), power, this.playback.now)
    this.link.send({ type: 'strike', x: at.x, z: at.z, power })
  }

  /** show the last hit again, if all of it was seen. returns where that hit was, or null */
  startReplay(done: () => void): { x: number; z: number } | null {
    const film = this.playback.recorder.replay()
    if (!film || !this.theatre.rewind()) return null
    this.replay = { film, done }
    this.theatre.playback = film
    return film.swing
  }

  /** go straight to the end of a replay */
  skipReplay(): void {
    if (!this.replay) return
    const { film, done } = this.replay
    film.finish((event) => this.theatre.onEvent(event))
    this.replay = null
    this.theatre.playback = this.playback
    done()
  }

  /** the live game waits meanwhile: whatever arrives is shown afterwards */
  private stepReplay({ film }: { film: Replay }, dt: number): void {
    film.advance(dt * 1000, (event) => this.theatre.onEvent(event))
    this.input.mayStrike = false
    const { swing, now } = film
    for (const hand of this.theatre.hands) {
      hand.held = false
      // on its way home a mallet would pass right in front of the camera. so one stays up there, and the other is gone
      hand.shown = hand.seat === swing.seat
      hand.aim = { x: swing.x, z: swing.z, raise: now < swing.at ? swing.power : 0.85 }
    }
    this.theatre.marker.update(dt, false)
    if (film.over) this.skipReplay()
  }

  /** `dt` in real seconds */
  update(dt: number): void {
    if (this.replay) {
      this.stepReplay(this.replay, dt)
      return
    }
    this.playback.advance(dt * 1000, (event) => this.happen(event), (state) => this.show(state))
    const acting = this.acting
    this.input.mayStrike = acting !== null
    this.input.follow()
    for (const hand of this.theatre.hands) {
      hand.held = hand.seat === acting
      hand.shown = true
      if (hand.seat === acting) hand.aim = this.ownAim(hand.seat)
      else hand.aim = this.state?.phase === 'playing' && hand.seat === this.state.turn ? this.remoteAim ?? ready(hand.seat) : null
    }
    this.mark(dt, acting)
    if (acting !== null && !this.shared) this.tell(this.theatre.hands[acting].aim!)
  }

  private receive(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome':
        this.seat = message.seat
        this.events.welcome(message.room, message.seat)
        return
      case 'state':
        this.playback.addState(message.state)
        return
      case 'events':
        this.playback.addEvents(message.events)
        return
      case 'aim':
        this.remoteAim = { x: message.x, z: message.z, raise: message.raise }
        return
      case 'refused':
        this.events.refused(message.reason)
    }
  }

  private happen(event: GameEvent): void {
    this.theatre.onEvent(event)
    if (event.type === 'card') this.events.card(event.seat, event.card)
  }

  private show(state: GameState): void {
    const before = this.state
    this.state = state
    if (state.round !== before?.round) this.theatre.newRound(state.round * 977 + 13)
    if (state.turn !== before?.turn) this.aimed = this.remoteAim = null
    this.events.state(state, before)
  }

  private ownAim(seat: Seat): { x: number; z: number; raise: number } {
    const at = this.aimed ?? ready(seat)
    const committed = this.state!.committed
    const spot = committed >= 0 ? keepOn(committed, at.x, at.z) : at
    return { ...spot, raise: this.input.raise }
  }

  /** the block a hit here would count for, or -1 */
  private target(at: { x: number; z: number }): number {
    const committed = this.state?.committed ?? -1
    const block = committed >= 0 ? committed : blockAt(at.x, at.z)
    return block !== LARGE && this.theatre.isStanding(block) ? block : -1
  }

  private mark(dt: number, acting: Seat | null): void {
    const { marker, hands } = this.theatre
    const turn = this.state?.turn ?? 0
    const aim = acting !== null ? hands[acting].aim : this.remoteAim
    // only while the mallet is going up. the rest of the time the mallet itself shows where it is
    const block = this.state?.phase === 'playing' && aim !== null && aim.raise > 0 ? this.target(aim) : -1
    if (block >= 0 && aim) {
      const spot = keepOn(block, aim.x, aim.z)
      const place = this.theatre.blockPlace(block)
      marker.show(SEAT_COLOR[turn], place, spot.x - BLOCKS[block]!.x, spot.z - BLOCKS[block]!.z, aim.raise)
    }
    marker.update(dt, block >= 0)
  }

  /** let the other player see this mallet move */
  private tell(aim: { x: number; z: number; raise: number }): void {
    const now = performance.now()
    if (now - this.lastSent.when < AIM_GAP_MS) return
    const text = `${aim.x.toFixed(1)},${aim.z.toFixed(1)},${aim.raise.toFixed(2)}`
    if (text === this.lastSent.text) return
    this.lastSent = { when: now, text }
    this.link.send({ type: 'aim', ...aim })
  }
}

const ready = (seat: Seat): { x: number; z: number; raise: number } =>
  seat === 0 ? { ...READY, raise: 0 } : { x: -READY.x, z: -READY.z, raise: 0 }
