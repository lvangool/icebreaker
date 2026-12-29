import { FRAME_HEIGHT } from '../../shared/layout.ts'
import type { GameEvent, Seat } from '../../shared/protocol.ts'
import { swingFor } from '../../shared/swing.ts'
import { handleAzimuth, type Mallet, restingPlace } from '../render/mallet.ts'
import { Spring } from '../render/spring.ts'

// moves one mallet. between swings it hangs in the air, light and a little lazy. in a swing it follows the
// same curve as the simulation, so it touches the ice exactly when the hit happens.

type Swing = Extract<GameEvent, { type: 'swing' }>
/** let go but not swinging yet: the game has to agree first. after this long, give up */
const PATIENCE_MS = 700

export class Hand {
  readonly seat: Seat
  /** where it points and how far it is raised, or null while it waits at the side */
  aim: { x: number; z: number; raise: number } | null = null
  /** height of its face above the ice, in mm */
  height = 60
  readonly face = { x: 0, y: 0, z: 0 }
  private readonly mallet: Mallet
  private readonly x: Spring
  private readonly z: Spring
  private readonly azimuth: Spring
  private readonly surface: Spring
  private readonly lift = new Spring(60, 4.2, 0.62)
  private readonly roll = new Spring(0, 5, 0.2)
  private swing: Swing | null = null
  private bounceFrom: number | null = null
  private heldSince: number | null = null
  private heldRaise = 0
  private clock = Math.random() * 9

  constructor(mallet: Mallet, seat: Seat) {
    this.mallet = mallet
    this.seat = seat
    const rest = restingPlace(seat)
    this.x = new Spring(rest.x, 5.5, 0.92)
    this.z = new Spring(rest.z, 5.5, 0.92)
    this.surface = new Spring(rest.surface, 4, 1)
    this.azimuth = new Spring(handleAzimuth(rest.x, rest.z, seat), 2.6, 0.95)
  }

  /** the player let go. stay up until the swing itself arrives */
  hold(raise: number, now: number): void {
    this.heldSince = now
    this.heldRaise = raise
  }

  strike(swing: Swing): void {
    this.swing = swing
    this.heldSince = null
    this.bounceFrom = null
  }

  /** `now` is the time in the game in ms, `dt` in seconds */
  update(now: number, dt: number): void {
    this.clock += dt
    const rest = restingPlace(this.seat)
    if (this.heldSince !== null && now - this.heldSince > PATIENCE_MS) this.heldSince = null
    const { swing } = this
    if (swing) {
      this.swingDown(swing, now, dt)
      return
    }

    const place = this.aim ?? rest
    this.x.target = place.x
    this.z.target = place.z
    this.surface.target = this.aim ? FRAME_HEIGHT : rest.surface
    this.turnTo(place.x, place.z)
    const raise = this.heldSince !== null ? this.heldRaise + 0.05 : this.aim?.raise ?? 0
    // it breathes a little in the air, less when it is held up to strike
    const idle = Math.sin(this.clock * 1.7) * (this.aim ? 1.3 : 3.2) * (1 - raise * 0.7)
    const shiver = raise > 0.9 ? Math.sin(this.clock * 52) * 0.7 : 0
    this.lift.target = (this.aim ? swingFor(raise).height + 3 : 34) + idle + shiver
    this.height = Math.max(0.4, this.lift.step(dt))
    this.settle(dt)
  }

  private swingDown(swing: Swing, now: number, dt: number): void {
    const { height, speed, duration } = swingFor(swing.power)
    const t = now - swing.at
    this.x.value = this.x.target = swing.x
    this.z.value = this.z.target = swing.z
    this.turnTo(swing.x, swing.z)
    if (t < 0) this.height = this.lift.value
    else if (t < duration) {
      this.height = height - (0.5 * speed * t * t) / duration
      this.surface.value = this.surface.target = swing.surface
    } else {
      // it bounces back off the ice, faster after a harder hit
      if (this.bounceFrom === null) {
        this.bounceFrom = now
        this.lift.value = 0
        this.lift.velocity = 260 + speed * 150
        this.roll.velocity = (Math.random() - 0.5) * 1.1 * speed
      }
      this.swing = null
    }
    this.settle(dt)
  }

  private turnTo(x: number, z: number): void {
    const wanted = handleAzimuth(x, z, this.seat)
    // the short way round
    this.azimuth.target = this.azimuth.value + Math.atan2(Math.sin(wanted - this.azimuth.value), Math.cos(wanted - this.azimuth.value))
  }

  private settle(dt: number): void {
    const [x, z] = [this.x.step(dt), this.z.step(dt)]
    this.surface.step(dt)
    this.azimuth.step(dt)
    this.roll.target = Math.max(-0.16, Math.min(0.16, this.x.velocity * -0.0002))
    this.roll.step(dt)
    this.mallet.pose(x, z, this.surface.value, this.height, this.azimuth.value, this.roll.value)
    this.face.x = x
    this.face.z = z
    this.face.y = this.surface.value + this.height
  }
}
