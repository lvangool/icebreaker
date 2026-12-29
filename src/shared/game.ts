import { dealCards } from './dive-bar.ts'
import { blockAt, BLOCKS, LARGE, PITCH } from './layout.ts'
import { clamp } from './maths.ts'
import { DEFAULT_NAMES, other, type GameEvent, type GameState, type Seat } from './protocol.ts'
import { Sheet, type SheetTuning } from './sheet.ts'
import { swingFor } from './swing.ts'

// the rules of the toy: choose one block and hit it until it falls. whoever drops the penguin loses.
// a turn only passes once the ice is still again, so a late fall counts for the player who caused it.

/** the mallet has to come back up before it can fall again */
const SWING_GAP = 110
/** pass the turn anyway if a block keeps sliding. whatever a hit brings down falls within a third of a second */
const LONGEST_SETTLE = 2000
/** most turns pass sooner than this, and a message about the wait would only flash by */
const SETTLE_NOTICE = 500
/** the centre of the mallet stays this far inside the block a turn is tied to */
const AIM_MARGIN = 2
/** strength reported for the lightest tap, on a scale to 1 */
const GENTLEST_HIT = 0.12

export class Game {
  readonly state: GameState = {
    phase: 'waiting',
    turn: 0,
    committed: -1,
    settling: false,
    loser: null,
    round: 0,
    wins: [0, 0],
    cleared: [0, 0],
    names: [...DEFAULT_NAMES],
    connected: [false, false],
    ready: [false, false],
    inBar: [false, false],
    cards: [],
  }

  sheet: Sheet
  /** ms of play since this game was created; it keeps counting while the ice is still */
  clock = 0
  private readonly nextSeed: () => number
  private readonly tuning: Partial<SheetTuning>
  private events: GameEvent[] = []
  private sheetEpoch = 0
  private readyAt = 0
  private landedAt: number | null = null
  private power = 0
  /** one card a turn is enough */
  private cardPlayed = false

  constructor(nextSeed: () => number, tuning: Partial<SheetTuning> = {}) {
    this.nextSeed = nextSeed
    this.tuning = tuning
    this.sheet = new Sheet(nextSeed(), tuning)
  }

  /** build a fresh sheet and start. the loser of the last round goes first */
  start(first?: Seat): void {
    const { state } = this
    if (state.round > 0) this.sheet = new Sheet(this.nextSeed(), this.tuning)
    this.sheetEpoch = this.clock
    this.events = []
    this.landedAt = null
    this.readyAt = this.clock
    state.turn = first ?? state.loser ?? 0
    state.phase = 'playing'
    state.committed = -1
    state.settling = false
    this.cardPlayed = false
    state.loser = null
    state.round++
    state.cleared = [0, 0]
    state.ready = [false, false]
    this.deal()
  }

  /** a player walks into the dive bar, or out of it */
  visitBar(seats: Seat[], inside: boolean): void {
    const had = this.bothInBar
    for (const seat of seats) this.state.inBar[seat] = inside
    if (this.bothInBar !== had) this.deal()
  }

  /** nobody is dealt a card who did not pick the place for it */
  private get bothInBar(): boolean {
    return this.state.inBar.every(Boolean)
  }

  private deal(): void {
    const { state } = this
    state.cards = state.phase === 'waiting' || !this.bothInBar ? [] : dealCards(this.nextSeed(), this.sheet.present)
  }

  /** the block is out of the ice, and its card with it. only the first of a turn counts: a collapse should not take all night */
  playCard(block: number): void {
    const { state } = this
    const dealt = state.cards.find((card) => card.block === block)
    if (!dealt) return
    state.cards = state.cards.filter((card) => card !== dealt)
    if (this.cardPlayed) return
    this.cardPlayed = true
    this.events.push({ type: 'card', at: this.clock, seat: state.turn, card: dealt.card })
  }

  /** which block a player may hit from this point, or -1 */
  target(x: number, z: number): number {
    const { committed } = this.state
    if (committed >= 0) return this.sheet.present[committed] ? committed : -1
    const block = blockAt(x, z)
    return block >= 0 && block !== LARGE && this.sheet.present[block] ? block : -1
  }

  strike(seat: Seat, x: number, z: number, power: number): boolean {
    const { state, sheet } = this
    if (state.phase !== 'playing' || seat !== state.turn) return false
    if (sheet.striking || this.clock < this.readyAt) return false
    const block = this.target(x, z)
    if (block < 0) return false

    const swing = swingFor(power)
    const spot = keepOn(block, x, z)
    state.committed = block
    this.power = clamp(power, 0, 1)
    this.events.push({
      type: 'swing', at: this.clock, seat, x: spot.x, z: spot.z,
      power: this.power, surface: sheet.surfaceAt(spot.x, spot.z),
    })
    // the sheet's own clock stands still while it sleeps, so line it up again on waking
    if (sheet.asleep) this.sheetEpoch = this.clock - sheet.time
    sheet.hit(spot.x, spot.z, swing.speed, swing.height)
    this.readyAt = this.clock + swing.duration + SWING_GAP
    this.landedAt = null
    return true
  }

  /** move time forward. returns true if the state changed in a way both players should hear about */
  advance(duration: number): boolean {
    const before = JSON.stringify(this.state)
    this.clock += duration
    const { sheet, state } = this
    if (!sheet.asleep) sheet.advance(this.clock - this.sheetEpoch - sheet.time)
    this.collect()
    if (state.phase === 'playing') this.referee()
    return JSON.stringify(state) !== before
  }

  get moving(): boolean {
    return !this.sheet.asleep
  }

  takeEvents(): GameEvent[] {
    const events = this.events
    this.events = []
    return events
  }

  private collect(): void {
    const { sheet, state } = this
    for (const event of sheet.takeEvents()) {
      const at = this.clock
      if (event.type === 'hit') {
        // the sheet reports the push it felt, which says little about how hard a hit looked
        this.events.push({ ...event, strength: GENTLEST_HIT + (1 - GENTLEST_HIT) * this.power, at })
        continue
      }
      const i = event.block
      const middles = sheet.middles()
      this.events.push({
        type: 'gone', at, block: i,
        position: [middles[i * 3]!, middles[i * 3 + 1]!, middles[i * 3 + 2]!],
        rotation: [
          sheet.rotation[i * 4]!, sheet.rotation[i * 4 + 1]!, sheet.rotation[i * 4 + 2]!, sheet.rotation[i * 4 + 3]!,
        ],
        velocity: [sheet.velocity[i * 3]!, sheet.velocity[i * 3 + 1]!, sheet.velocity[i * 3 + 2]!],
        spin: [sheet.spin[i * 3]!, sheet.spin[i * 3 + 1]!, sheet.spin[i * 3 + 2]!],
      })
      if (state.phase === 'playing' && i !== LARGE) {
        state.cleared[state.turn]++
        this.playCard(i)
      }
    }
  }

  private referee(): void {
    const { state, sheet } = this
    if (!sheet.present[LARGE]) {
      state.phase = 'over'
      state.loser = state.turn
      state.committed = -1
      state.settling = false
      state.wins[other(state.turn)]++
      return
    }
    if (state.committed < 0 || sheet.present[state.committed]) return
    this.landedAt ??= this.clock
    const waited = this.clock - this.landedAt
    state.settling = waited > SETTLE_NOTICE
    if (sheet.asleep || waited > LONGEST_SETTLE) {
      state.committed = -1
      state.settling = false
      state.turn = other(state.turn)
      this.landedAt = null
      this.cardPlayed = false
    }
  }
}

/** the closest point to (x, z) that is still well on the block */
export function keepOn(block: number, x: number, z: number): { x: number; z: number } {
  const spec = BLOCKS[block]!
  const room = PITCH / 2 - AIM_MARGIN
  return {
    x: Math.min(spec.x + room, Math.max(spec.x - room, x)),
    z: Math.min(spec.z + room, Math.max(spec.z - room, z)),
  }
}
