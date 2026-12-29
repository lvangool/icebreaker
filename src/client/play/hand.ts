import type { Vector3 } from 'three'
import { FRAME_HEIGHT } from '../../shared/layout.ts'
import type { GameEvent, Seat } from '../../shared/protocol.ts'
import { swingFor } from '../../shared/swing.ts'
import { handleAzimuth, type Mallet, restingPlace } from '../render/mallet.ts'
import { Spring } from '../render/spring.ts'

// moves one mallet: under the pointer in your own hand, and lazily in the air at the side. a swing follows the
// same curve as the simulation, so it touches the ice exactly when the hit happens.

type Swing = Extract<GameEvent, { type: 'swing' }>
/** let go but not swinging yet: the game has to agree first. after this long, give up */
const PATIENCE_MS = 700
/** mm above the ice while it points at something. low, or it seems to hang over the block behind */
const HOVER = 9
/** how much of the way up goes towards the eye. all of it would hide the ice, and none would lose the spot */
const TOWARDS_EYE = 0.45
/** seconds until a mallet that comes from far is firmly in the hand */
const GRASP = 0.25
/** mm the pointer may be away before it counts as far: a block, and more than a quick hand moves in one frame */
const FAR = 30
/** seconds it takes to close most of a gap while the hand is still open */
const REACH = 0.07

export class Hand {
  readonly seat: Seat
  /** where it points and how far it is raised, or null while it waits at the side */
  aim: { x: number; z: number; raise: number } | null = null
  /** whether the player at this screen has it. then it stays right under the pointer */
  held = false
  shown = true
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
  /** let go, and waiting up there for the swing */
  private released: { x: number; z: number; raise: number; since: number } | null = null
  /** where it was when the swing began, so that it does not jump */
  private from = { x: 0, z: 0, height: 0 }
  private grasp = 0
  /** 1 while it is moved towards the eye to look right, and 0 when it hangs straight above its spot */
  private lean = 0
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

  /** the player let go here. stay up until the swing itself arrives, wherever the pointer goes meanwhile */
  letGo(at: { x: number; z: number }, raise: number, now: number): void {
    this.released = { x: at.x, z: at.z, raise, since: now }
  }

  strike(swing: Swing): void {
    this.swing = swing
    this.released = null
    this.from = { x: this.x.value, z: this.z.value, height: this.height }
  }

  /** `now` is the time in the game in ms, `dt` in seconds, and `eye` is where the camera is */
  update(now: number, dt: number, eye: Vector3): void {
    this.clock += dt
    const rest = restingPlace(this.seat)
    if (this.released && now - this.released.since > PATIENCE_MS) this.released = null
    const { swing } = this
    if (swing) {
      this.swingDown(swing, now, dt, eye)
      return
    }

    const pointing = this.released ?? this.aim
    const place = pointing ?? rest
    this.x.target = place.x
    this.z.target = place.z
    this.surface.target = pointing ? FRAME_HEIGHT : rest.surface
    this.turnTo(place.x, place.z)
    const raise = pointing?.raise ?? 0
    // it breathes a little in the air, less when it is held up to strike
    const idle = Math.sin(this.clock * 1.7) * (pointing ? 0.8 : 3.2) * (1 - raise * 0.7)
    const shiver = raise > 0.9 ? Math.sin(this.clock * 52) * 0.7 : 0
    // the first bit of a press takes it from hanging over the ice to where the lightest swing starts
    const ready = this.released ? 1 : Math.min(1, raise * 6)
    this.lift.target = (pointing ? HOVER + (swingFor(raise).height - HOVER) * ready : 34) + idle + shiver
    this.height = Math.max(0.4, this.lift.step(dt))
    if (this.held && pointing) this.follow(dt)
    else {
      this.grasp = 0
      this.x.step(dt)
      this.z.step(dt)
    }
    this.settle(dt, eye)
  }

  /** a spring would trail behind the pointer. this only takes its time when it has to come from far */
  private follow(dt: number): void {
    const { x, z } = this
    if (Math.hypot(x.target - x.value, z.target - z.value) > FAR) this.grasp = Math.min(this.grasp, 0.5)
    this.grasp = Math.min(1, this.grasp + dt / GRASP)
    const part = this.grasp === 1 ? 1 : 1 - Math.exp(-dt / (REACH * (1 - this.grasp)))
    for (const spring of [x, z]) {
      const before = spring.value
      spring.value += (spring.target - before) * part
      spring.velocity = (spring.value - before) / dt
    }
  }

  private swingDown(swing: Swing, now: number, dt: number, eye: Vector3): void {
    const { height, speed, duration } = swingFor(swing.power)
    const t = now - swing.at
    this.turnTo(swing.x, swing.z)
    const { from } = this
    // whatever it is still off by melts away on the way down, and is gone when it lands
    const left = Math.max(0, Math.min(1, 1 - t / duration)) ** 2
    this.x.set(swing.x + (from.x - swing.x) * left)
    this.z.set(swing.z + (from.z - swing.z) * left)
    if (t < duration) {
      const down = Math.max(0, t)
      this.height = height - (0.5 * speed * down * down) / duration + (from.height - height) * left
      this.surface.value = this.surface.target = swing.surface
    } else {
      this.height = 0.4
      // it bounces back off the ice, faster after a harder hit
      this.lift.value = 0
      this.lift.velocity = 260 + speed * 150
      this.roll.velocity = (Math.random() - 0.5) * 1.1 * speed
      this.swing = null
      // the pointer may be somewhere else by now
      this.grasp = 0
    }
    this.settle(dt, eye)
  }

  private turnTo(x: number, z: number): void {
    const wanted = handleAzimuth(x, z, this.seat)
    // the short way round
    this.azimuth.target = this.azimuth.value + Math.atan2(Math.sin(wanted - this.azimuth.value), Math.cos(wanted - this.azimuth.value))
  }

  private settle(dt: number, eye: Vector3): void {
    this.surface.step(dt)
    this.azimuth.step(dt)
    // leaning into a move takes the face off its spot, so it hardly does that in the hand
    const most = this.held ? 0.03 : 0.16
    this.roll.target = Math.max(-most, Math.min(most, this.x.velocity * -0.0002))
    this.roll.step(dt)
    // seen at an angle, a mallet straight above its spot seems to hang over another one
    this.lean += ((this.held ? 1 : 0) - this.lean) * (1 - Math.exp(-dt / 0.06))
    const near = Math.min(this.height, HOVER)
    const part = (this.lean * (near + (this.height - near) * TOWARDS_EYE)) / (eye.y - this.surface.value)
    const x = this.x.value + (eye.x - this.x.value) * part
    const z = this.z.value + (eye.z - this.z.value) * part
    this.mallet.group.visible = this.shown
    this.mallet.pose(x, z, this.surface.value, this.height, this.azimuth.value, this.roll.value)
    this.face.x = x
    this.face.z = z
    this.face.y = this.surface.value + this.height
  }
}
