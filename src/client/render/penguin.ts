import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { FRAME_HEIGHT } from '../../shared/layout.ts'
import { clamp, smooth } from '../../shared/maths.ts'
import type { PenguinModel } from './penguin-model.ts'
import { Spring } from './spring.ts'

// how the penguin behaves. nothing is a recorded animation: every movement is a target that a spring chases,
// so habits, balance and fright mix freely. it stands on the big block and feels that block move.

export type PenguinSound = 'call' | 'alarm' | 'squeak' | 'flap' | 'shake' | 'step' | 'splash' | 'mutter'

export interface Footing {
  position: Vector3
  rotation: Quaternion
}

type Habit = 'none' | 'preen' | 'shake' | 'flap' | 'wag' | 'call' | 'peer' | 'stretch'
type Mode = 'standing' | 'falling' | 'dazed' | 'rising' | 'landed' | 'swimming'

const HABITS: Array<[habit: Habit, share: number, seconds: number]> = [
  ['preen', 3, 3.4], ['shake', 2, 1.1], ['flap', 2, 1.5], ['wag', 3, 0.8], ['call', 1, 1.9], ['peer', 2, 2.2], ['stretch', 1.4, 2.4],
]
/** height of the middle of the body, which is what tumbles */
export const MIDDLE = 33
/** how far its middle is off the ground when it lies down */
const LYING = 13
/** this much sinking or tilting of the block and it knows what is coming */
const ALARM_SINK = 1.3
const ALARM_TILT = 0.075

export class Penguin {
  readonly model: PenguinModel
  onSound: (sound: PenguinSound, strength: number) => void = () => {}
  /** what it may look at, in world coordinates. the first one is the most interesting */
  sights: Vector3[] = []
  /** how high the active mallet is raised, 0 to 1 */
  threat = 0
  /** it had a long night: heavy eyelids, and not quite steady on its feet */
  hungover = false

  mode: Mode = 'standing'
  private clock = Math.random() * 10
  private modeTime = 0
  private fear = 0
  private panic = 0
  private habit: Habit = 'none'
  private habitTime = 0
  private habitLength = 1
  private nextHabit = 4
  private nextGlance = 0
  private nextBlink = 1.5
  private blink = 1
  private sight: Vector3 | null = null
  private readonly wander = new Vector3()
  private heading = 0
  private stride = 0
  private nextCry = 0
  /** seconds it is still talking */
  private talking = 0

  private readonly springs = {
    leanX: new Spring(0, 1.7, 0.24), leanZ: new Spring(0, 1.7, 0.24),
    crouch: new Spring(0, 3.2, 0.5), hop: new Spring(0, 5, 0.9),
    yaw: new Spring(0, 3.4, 0.75), pitch: new Spring(0, 3.2, 0.7), roll: new Spring(0, 2.6, 0.6),
    stretch: new Spring(0, 2, 0.7), beak: new Spring(0, 7, 0.7), bend: new Spring(0, 1.8, 0.75),
    wingL: new Spring(0.32, 3, 0.45), wingR: new Spring(0.32, 3, 0.45), sweep: new Spring(0, 2.4, 0.5),
    tail: new Spring(0, 5, 0.3), wide: new Spring(0, 5, 0.8),
  }
  private readonly footing: Footing = { position: new Vector3(), rotation: new Quaternion() }
  private readonly lastTilt = new Vector3()
  /** how it lay when it stopped tumbling, and where it stands up from there */
  private readonly settled = { position: new Vector3(), rotation: new Quaternion(), heading: 0, floor: 0 }
  private readonly scratch = {
    a: new Vector3(), b: new Vector3(), c: new Vector3(), q: new Quaternion(), r: new Quaternion(), e: new Euler(), m: new Matrix4(),
  }

  constructor(model: PenguinModel) {
    this.model = model
  }

  reset(): void {
    this.mode = 'standing'
    this.modeTime = this.fear = this.panic = this.stride = this.talking = 0
    this.heading = 0
    this.habit = 'none'
    this.nextHabit = 3
    this.sight = null
    this.model.setWet(0)
    for (const spring of Object.values(this.springs)) spring.velocity = 0
  }

  /** a hit on the ice at (x, z), with its feet at the middle */
  jolt(strength: number, x: number, z: number): void {
    if (this.mode !== 'standing') return
    const away = Math.hypot(x, z) || 1
    const felt = strength * Math.min(1.3, 46 / away)
    const { springs } = this
    // the ice kicks its feet sideways, so the body lags behind
    springs.leanX.velocity += (z / away) * felt * 1.7
    springs.leanZ.velocity -= (x / away) * felt * 1.7
    springs.crouch.velocity += felt * 7
    springs.tail.velocity += (Math.random() - 0.5) * felt * 20
    springs.wide.value = Math.min(1, springs.wide.value + felt * 1.2)
    this.fear = Math.min(1, this.fear + felt * 0.34)
    if (felt > 0.45) {
      springs.hop.velocity += felt * 70
      springs.wingL.velocity += felt * 14
      springs.wingR.velocity += felt * 14
      if (this.habit !== 'none') this.stopHabit()
      if (Math.random() < 0.55) this.onSound('squeak', felt)
    }
    // look where that came from
    if (felt > 0.2) {
      this.sight = this.wander.set(x * 2, 112, z * 2)
      this.nextGlance = 0.45 + Math.random() * 0.5
    }
  }

  /** move its beak to words that are shown on the screen */
  talk(seconds: number): void {
    this.talking = seconds
    if (this.habit !== 'none') this.stopHabit()
    this.onSound('mutter', seconds)
  }

  /** is the ice under it giving way? */
  get doomed(): boolean {
    return this.mode === 'standing' && this.panic > 0.6
  }

  /** seconds since it last changed what it was doing */
  get sinceChange(): number {
    return this.modeTime
  }

  startFalling(): void {
    this.enter('falling')
    this.stopHabit()
    this.panic = 1
    this.onSound('alarm', 1)
  }

  land(): void {
    if (this.mode === 'falling') this.enter('dazed')
  }

  splash(): void {
    if (this.mode !== 'falling') return
    this.enter('swimming')
    this.model.setWet(1)
  }

  /** time in seconds. `footing` is the top of its block, or the middle of its body once it tumbles */
  update(dt: number, footing: Footing): void {
    this.clock += dt
    this.modeTime += dt
    this.talking = Math.max(0, this.talking - dt)
    this.footing.position.copy(footing.position)
    this.footing.rotation.copy(footing.rotation)
    if (this.mode === 'standing') this.balance(dt)
    this.feel(dt)
    this.look(dt)
    this.act(dt)
    this.pose(dt)
  }

  private enter(mode: Mode): void {
    this.mode = mode
    this.modeTime = 0
  }

  private stopHabit(): void {
    this.habit = 'none'
    this.nextHabit = 2.5 + Math.random() * 5
  }

  /** keep upright on a block that tilts and drops */
  private balance(dt: number): void {
    const { e } = this.scratch
    e.setFromQuaternion(this.footing.rotation, 'YXZ')
    const { springs } = this
    springs.leanX.velocity -= (e.x - this.lastTilt.x) * 9
    springs.leanZ.velocity -= (e.z - this.lastTilt.z) * 9
    this.lastTilt.set(e.x, 0, e.z)
    springs.leanX.target = -e.x * 0.85
    springs.leanZ.target = -e.z * 0.85
    if (this.hungover) {
      springs.leanX.target += Math.sin(this.clock * 0.9) * 0.05
      springs.leanZ.target += Math.sin(this.clock * 0.63) * 0.075
    }

    const tilt = Math.hypot(e.x, e.z)
    const sunk = FRAME_HEIGHT - this.footing.position.y
    const doom = Math.max(sunk / ALARM_SINK, tilt / ALARM_TILT)
    if (doom > 1 && this.panic < 0.5) this.onSound('alarm', 0.7)
    this.panic = doom > 1 ? Math.min(1, this.panic + dt * 6) : Math.max(0, this.panic - dt * 0.9)
    this.fear = Math.max(this.fear, Math.min(0.75, doom * 0.6))
  }

  private feel(dt: number): void {
    this.fear = Math.max(0, this.fear - dt * 0.085)
    if (this.panic > 0.6 && this.clock > this.nextCry) {
      this.nextCry = this.clock + 0.5 + Math.random() * 0.35
      this.springs.beak.velocity += 16
      this.onSound('alarm', 0.6 + Math.random() * 0.4)
    }
  }

  private look(dt: number): void {
    this.nextGlance -= dt
    this.nextBlink -= dt
    this.blink = Math.min(1, this.blink + dt / 0.16)
    if (this.nextBlink < 0) {
      this.blink = 0
      this.nextBlink = 0.8 + Math.random() * 4.5
    }
    if (this.nextGlance > 0) return
    // birds look in jumps: hold still, then snap to the next thing
    const watching = this.threat > 0.12 || this.fear > 0.35
    this.nextGlance = watching ? 0.25 + Math.random() * 0.5 : 0.7 + Math.random() * 2.4
    const pick = Math.random()
    if (this.sights.length > 0 && pick < (watching ? 0.94 : 0.62)) this.sight = this.sights[0]!
    else if (this.sights.length > 1 && pick < 0.8) this.sight = this.sights[1 + Math.floor(Math.random() * (this.sights.length - 1))]!
    else {
      const angle = this.heading + (Math.random() - 0.5) * 3
      this.sight = this.wander.set(Math.sin(angle) * 300, 60 + Math.random() * 190, Math.cos(angle) * 300)
    }
  }

  private act(dt: number): void {
    if (this.mode !== 'standing' && this.mode !== 'landed') return
    if (this.habit !== 'none') {
      this.habitTime += dt
      if (this.habitTime > this.habitLength) this.stopHabit()
      return
    }
    if (this.fear > 0.3 || this.threat > 0.1) return
    this.nextHabit -= dt
    if (this.nextHabit > 0) return
    let pick = Math.random() * HABITS.reduce((sum, [, share]) => sum + share, 0)
    const [habit, , seconds] = HABITS.find(([, share]) => (pick -= share) < 0) ?? HABITS[0]!
    this.habit = habit
    this.habitTime = 0
    this.habitLength = seconds * (0.85 + Math.random() * 0.4)
    if (habit === 'flap') this.onSound('flap', 0.6)
    if (habit === 'shake') this.onSound('shake', 0.5)
    if (habit === 'call') this.onSound('call', 0.8)
  }

  /** how far through a habit, as a smooth hill from 0 to 1 and back */
  private swell(ease = 0.2): number {
    const t = this.habitTime / this.habitLength
    return smooth(Math.min(1, t / ease)) * smooth(Math.min(1, (1 - t) / ease))
  }

  private pose(dt: number): void {
    const { springs, clock, model, mode } = this
    const { bones, rest, group } = model
    const { a, b, q, r, e } = this.scratch
    const upright = mode === 'standing' || mode === 'landed'
    const fear = this.fear
    const flail = mode === 'falling' ? 1 : upright ? this.panic : 0

    // --- where the whole bird is
    let lie = 0
    if (upright) {
      group.position.copy(this.footing.position)
      group.quaternion.copy(this.footing.rotation)
      if (mode === 'landed') {
        group.position.copy(this.settled.position).setY(this.settled.floor)
        group.quaternion.setFromAxisAngle(UP, this.settled.heading)
      }
    } else if (mode === 'rising') {
      // push up from lying down: the feet find the ground first, then the body follows
      const t = smooth(Math.min(1, this.modeTime / 1.15))
      q.setFromAxisAngle(UP, this.settled.heading)
      group.quaternion.copy(this.settled.rotation).slerp(q, t)
      a.copy(this.settled.position)
      b.set(0, MIDDLE, 0).applyQuaternion(group.quaternion)
      a.y = lerp(this.settled.position.y, this.settled.floor, t) + Math.sin(t * Math.PI) * 3
      group.position.copy(a).sub(b.multiplyScalar(1 - t))
      lie = 1 - t
      if (this.modeTime > 1.15) this.enter('landed')
    } else {
      group.quaternion.copy(this.footing.rotation)
      group.position.set(0, -MIDDLE, 0).applyQuaternion(group.quaternion).add(this.footing.position)
      lie = 0.4
      if (mode === 'swimming') {
        // it rolls onto its belly and floats like a duck, chest first
        a.set(0, 1, 0).applyQuaternion(this.footing.rotation)
        const heading = Math.atan2(a.x, a.z)
        q.setFromEuler(e.set(1.28 + Math.sin(clock * 1.9) * 0.05, heading, Math.sin(clock * 1.3) * 0.08, 'YXZ'))
        group.quaternion.copy(this.footing.rotation).slerp(q, smooth(Math.min(1, this.modeTime / 1.1)))
        group.position.set(0, -MIDDLE, 0).applyQuaternion(group.quaternion).add(this.footing.position)
      }
    }

    // --- what it wants to do with its body
    const breath = Math.sin(clock * (2.3 + fear * 7 + flail * 6))
    let [yaw, pitch, roll, stretch, bend, beak] = [0, 0, 0, 0, 0, 0]
    let [wings, sweep, tail, crouch] = [0.3 + fear * 0.25, 0, 0, fear * 0.35]
    const body = this.heading
    if (this.sight) {
      bones.neck.getWorldPosition(a)
      b.copy(this.sight).sub(a)
      group.getWorldQuaternion(q).invert()
      b.applyQuaternion(q)
      const wanted = turn(Math.atan2(b.x, b.z) - body)
      yaw = clamp(wanted, -1.35, 1.35)
      pitch = clamp(-Math.atan2(b.y, Math.hypot(b.x, b.z)), -0.75, 0.75)
      // too far round for the neck: shuffle the feet
      if (upright && Math.abs(wanted) > 0.8 && this.panic < 0.3) {
        this.heading += Math.sign(wanted) * dt * 1.5
        this.walk(dt, 1)
      } else this.stride = Math.max(0, this.stride - dt * 4)
    }
    // duck away from a raised mallet
    if (upright && this.threat > 0.35) {
      crouch += (this.threat - 0.35) * 0.9
      pitch -= (this.threat - 0.35) * 0.35
    }

    if (upright && this.habit !== 'none') {
      const s = this.swell()
      const t = this.habitTime
      switch (this.habit) {
        case 'preen':
          yaw = lerp(yaw, 1.5, s); pitch = lerp(pitch, 0.95 + Math.sin(t * 15) * 0.1, s); roll = 0.35 * s
          bend = 0.12 * s; beak = s * (0.25 + 0.25 * Math.sin(t * 30)); wings += 0.35 * s
          break
        case 'shake':
          yaw += Math.sin(t * 42) * 0.42 * s; roll = Math.cos(t * 42) * 0.3 * s; tail = Math.sin(t * 46) * 0.7 * s
          wings += 0.2 * s + Math.sin(t * 44) * 0.09 * s
          break
        case 'flap':
          stretch = s; pitch -= 0.4 * s; wings = lerp(wings, 1.05 + Math.sin(t * 25) * 0.55, s)
          break
        case 'wag':
          tail = Math.sin(t * 34) * 0.9 * s; crouch += 0.25 * s
          break
        case 'call':
          stretch = 1.1 * s; pitch = lerp(pitch, -1.05, s); yaw *= 1 - s; wings += 0.5 * s; sweep = -0.3 * s
          beak = s * (0.55 + 0.45 * Math.sin(t * 21)); bend = -0.1 * s
          break
        case 'peer':
          pitch = lerp(pitch, 0.95, s); bend = 0.3 * s; yaw = lerp(yaw, Math.sin(t * 2.4) * 0.5, s); wings += 0.25 * s
          break
        case 'stretch':
          stretch = 0.8 * s; wings = lerp(wings, 1.35, s); sweep = -0.5 * s; pitch -= 0.25 * s
          break
      }
    }

    if (this.talking > 0) {
      // syllables of uneven length, with a nod and a wave of the wing on the loud ones
      const loud = Math.max(0, Math.sin(clock * 21) * 0.6 + Math.sin(clock * 13.7) * 0.5)
      beak = Math.max(beak, 0.15 + loud * 0.75)
      pitch -= loud * 0.13
      wings += loud * 0.22
    }

    if (flail > 0) {
      const beat = clock * 31
      wings = lerp(wings, 1.25 + Math.sin(beat) * 0.75, flail)
      sweep = lerp(sweep, Math.cos(beat) * 0.35, flail)
      yaw = lerp(yaw, Math.sin(clock * 9) * 0.7, flail * 0.7)
      pitch = lerp(pitch, -0.45, flail * 0.7)
      stretch = lerp(stretch, 0.7, flail)
      beak = lerp(beak, 0.6 + 0.4 * Math.sin(clock * 17), flail)
      if (upright) this.walk(dt, 2.6 * flail)
    }
    if (mode === 'dazed') {
      wings = 0.9; beak = 0.3; yaw = Math.sin(clock * 3) * 0.3
      if (this.modeTime > 1.1) {
        const forward = a.set(0, 0, 1).applyQuaternion(this.footing.rotation)
        const up = b.set(0, 1, 0).applyQuaternion(this.footing.rotation)
        // face the way the head is lying
        this.settled.rotation.copy(this.footing.rotation)
        this.settled.position.copy(this.footing.position)
        const flat = Math.hypot(up.x, up.z) > 0.5 ? up : forward
        this.settled.heading = Math.atan2(flat.x, flat.z)
        this.settled.floor = this.settled.position.y - LYING
        this.heading = 0
        this.enter('rising')
      }
    }
    if (mode === 'rising') {
      wings = 0.5 + lie; pitch = -0.4 * lie
    }
    if (mode === 'swimming') {
      const paddle = Math.sin(clock * 5.2)
      wings = 0.95 + paddle * 0.4; sweep = Math.cos(clock * 5.2) * 0.35; pitch = -1.15 + Math.sin(clock * 0.9) * 0.15
      yaw = Math.sin(clock * 0.55) * 0.8; tail = Math.sin(clock * 2.1) * 0.4; stretch = 0.3
    }

    springs.yaw.target = yaw; springs.pitch.target = pitch; springs.roll.target = roll + yaw * 0.08
    springs.stretch.target = stretch; springs.bend.target = bend; springs.beak.target = beak
    springs.crouch.target = crouch; springs.sweep.target = sweep; springs.tail.target = tail; springs.hop.target = 0
    // wings also go out to catch its balance, more on the side it is falling to
    const [leanX, leanZ] = [springs.leanX.step(dt), springs.leanZ.step(dt)]
    const unsteady = Math.min(1, Math.hypot(leanX, leanZ) * 5 + Math.hypot(springs.leanX.velocity, springs.leanZ.velocity) * 0.5)
    springs.wingL.target = wings + (upright ? unsteady * 0.9 + leanZ * 2 : 0)
    springs.wingR.target = wings + (upright ? unsteady * 0.9 - leanZ * 2 : 0)
    springs.wide.target = Math.min(1, fear * 0.8 + flail)
    for (const [name, spring] of Object.entries(springs)) if (name !== 'leanX' && name !== 'leanZ') spring.step(dt)

    // --- and the bones that follow
    const s = springs
    const duck = Math.max(0, s.crouch.value) * 3.2
    const lift = Math.max(0, s.hop.value)
    const tremble = Math.sin(clock * 74) * fear * 0.006
    const waddle = Math.sin(this.stride * Math.PI) * Math.min(1, this.stride * 3) * 0.1
    q.setFromEuler(e.set(upright ? leanX : 0, body, (upright ? leanZ : 0) + waddle + tremble, 'YXZ'))
    bones.hips.quaternion.copy(q).multiply(r.setFromAxisAngle(RIGHT, s.bend.value))
    // tip over about the feet, not about the hips
    bones.hips.position.copy(rest.hips).applyQuaternion(q)
    bones.hips.position.y += lift - duck
    const full = 1 + breath * (0.008 + fear * 0.008)
    bones.chest.scale.set(full, 1, full)
    bones.chest.position.copy(rest.chest).setY(rest.chest.y * (1 + s.stretch.value * 0.05 - duck * 0.012))
    bones.chest.rotation.set(-s.stretch.value * 0.06 + breath * 0.006, s.yaw.value * 0.12, 0)
    bones.neck.position.copy(rest.neck).setY(rest.neck.y * (1 + s.stretch.value * 0.07 - duck * 0.02))
    bones.neck.rotation.set(s.pitch.value * 0.35, s.yaw.value * 0.34, s.roll.value * 0.35, 'YXZ')
    bones.head.position.copy(rest.head).setY(rest.head.y * (1 + s.stretch.value * 0.24 - duck * 0.03))
    bones.head.rotation.set(s.pitch.value * 0.65, s.yaw.value * 0.54, s.roll.value * 0.65, 'YXZ')
    bones.beak.rotation.x = Math.max(0, s.beak.value) * 0.36
    bones.wingL.rotation.set(0, s.sweep.value, s.wingL.value - 0.3 - 0.12)
    bones.wingR.rotation.set(0, -s.sweep.value, -(s.wingR.value - 0.3 - 0.12))
    bones.tipL.rotation.z = -s.wingL.velocity * 0.012
    bones.tipR.rotation.z = s.wingR.velocity * 0.012
    bones.tail.rotation.set(-0.05 + breath * 0.02, s.tail.value * 0.5, 0)
    this.plantFeet(upright, lift, flail)

    const shut = this.blink < 1 ? Math.sin(this.blink * Math.PI) : 0
    const hurt = mode === 'dazed' ? 0.75 + 0.25 * Math.sin(clock * 9) : 0
    model.setEyes({
      closed: Math.max(shut, hurt, (this.hungover ? 0.42 : 0.12) * (1 - s.wide.value)) - s.wide.value * 0.12,
      x: clamp(yaw - s.yaw.value, -0.5, 0.5), y: clamp(s.pitch.value - pitch, -0.5, 0.5),
    })
    if (mode === 'landed') model.setWet(0)
  }

  /** the feet stay where they are on the ice while the body leans over them */
  private plantFeet(upright: boolean, lift: number, flail: number): void {
    const { bones, rest } = this.model
    const { a, b, q, r } = this.scratch
    q.copy(bones.hips.quaternion).invert()
    for (const [bone, side] of [[bones.footL, 1], [bones.footR, -1]] as const) {
      const home = b.copy(rest.hips).add(side > 0 ? rest.footL : rest.footR)
      if (!upright) {
        // legs trail behind and kick
        bone.position.copy(side > 0 ? rest.footL : rest.footR)
        bone.rotation.set(1.1 + Math.sin(this.clock * (this.mode === 'swimming' ? 5 : 26) + side) * 0.45, 0, 0)
        continue
      }
      const phase = (this.stride + (side > 0 ? 0 : 1)) % 2
      const step = phase < 1 && this.stride > 0 ? Math.sin(phase * Math.PI) : 0
      home.applyAxisAngle(UP, this.heading)
      home.y += lift * 0.9 + step * (3 + flail * 3)
      a.copy(home).sub(bones.hips.position).applyQuaternion(q)
      bone.position.copy(a)
      bone.quaternion.copy(q).multiply(r.setFromAxisAngle(UP, this.heading)).multiply(TOES.setFromAxisAngle(RIGHT, step * 0.35))
    }
  }

  private walk(dt: number, pace: number): void {
    const before = Math.floor(this.stride)
    this.stride += dt * 5.5 * pace
    if (Math.floor(this.stride) !== before) this.onSound('step', 0.25 * pace)
    if (this.stride > 40) this.stride -= 40
  }
}

const UP = new Vector3(0, 1, 0)
const RIGHT = new Vector3(1, 0, 0)
const TOES = new Quaternion()
const { lerp } = MathUtils
const turn = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle))
