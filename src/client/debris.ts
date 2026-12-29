import RAPIER from '@dimforge/rapier3d-compat'
import { Quaternion, Vector3 } from 'three'
import { BLOCK_HEIGHT, HALF_OPENING, LARGE, PITCH } from '../shared/layout.ts'

// what happens to things after they have dropped out of the sheet. this is only for show, so every
// player's browser works it out alone: blocks clatter onto the table, or splash into the sea and float.

/** the engine works best with things around 0.1 to 10 units big, so one unit is 100 mm */
const UNIT = 100
const GRAVITY = 98.1
const STEP = 1 / 120
/** index used for the penguin next to the blocks */
export const BIRD = LARGE + 1

export type Ground = 'table' | 'water'

export interface Impact {
  kind: 'ground' | 'block' | 'splash'
  index: number
  position: Vector3
  /** speed lost, in m/s */
  strength: number
}

interface Piece {
  index: number
  body: RAPIER.RigidBody
  half: Vector3
  mass: number
  wasUnder: boolean
}

const SUBMERGED = 0.9

export class Debris {
  readonly pieces = new Map<number, Piece>()
  onImpact: (impact: Impact) => void = () => {}
  private world!: RAPIER.World
  private ground: Ground
  private spare = 0
  private time = 0
  private readonly before = new Float32Array((BIRD + 1) * 3)
  private readonly v = new Vector3()
  private readonly q = new Quaternion()

  static async create(ground: Ground): Promise<Debris> {
    await RAPIER.init()
    return new Debris(ground)
  }

  private constructor(ground: Ground) {
    this.ground = ground
    this.reset(ground)
  }

  /** clear everything away. a different ground needs a fresh start too */
  reset(ground: Ground): void {
    this.world?.free()
    this.pieces.clear()
    this.ground = ground
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 })
    this.world.timestep = STEP
    const wall = (x: number, y: number, z: number, hx: number, hy: number, hz: number, grip = 0.25): void => {
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx / UNIT, hy / UNIT, hz / UNIT).setTranslation(x / UNIT, y / UNIT, z / UNIT).setFriction(grip).setRestitution(0.18),
      )
    }
    // the ring around the opening keeps falling blocks inside
    const ring = HALF_OPENING + 14
    for (const side of [-1, 1]) {
      wall(side * ring, 98, 0, 12, 17, 120, 0.05)
      wall(0, 98, side * ring, 120, 17, 12, 0.05)
    }
    if (ground === 'table') {
      wall(0, -20, 0, 850, 20, 525, 0.16)
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        wall(x * 95, 44, z * 106, 19, 44, 6)
        wall(x * 106, 44, z * 95, 6, 44, 19)
      }
      return
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      this.world.createCollider(
        RAPIER.ColliderDesc.cylinder(0.7, 0.21).setTranslation((x * 103) / UNIT, 0.2, (z * 103) / UNIT).setFriction(0.05),
      )
    }
  }

  /** velocity in mm per ms and spin in radians per ms, as the sheet reports them */
  drop(index: number, position: Vector3, rotation: Quaternion, velocity: Vector3, spin: Vector3): void {
    const half = index === BIRD ? new Vector3(12, 33, 12)
      : index === LARGE ? new Vector3(PITCH - 0.4, BLOCK_HEIGHT / 2, PITCH - 0.4) : new Vector3(PITCH / 2 - 0.4, BLOCK_HEIGHT / 2, PITCH / 2 - 0.4)
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(position.x / UNIT, position.y / UNIT, position.z / UNIT).setRotation(rotation)
        .setLinvel((velocity.x * 1000) / UNIT, (velocity.y * 1000) / UNIT, (velocity.z * 1000) / UNIT)
        .setAngvel({ x: spin.x * 1000, y: spin.y * 1000, z: spin.z * 1000 })
        // feathers don't slide the way wet ice does
        .setCcdEnabled(true).setLinearDamping(index === BIRD ? 1.6 : 0.05).setAngularDamping(index === BIRD ? 1.5 : 0.4),
    )
    const shape = index === BIRD
      ? RAPIER.ColliderDesc.capsule(0.2, 0.13).setFriction(1.4).setRestitution(0.1).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max)
      : RAPIER.ColliderDesc.roundCuboid(half.x / UNIT - 0.012, half.y / UNIT - 0.012, half.z / UNIT - 0.012, 0.012).setFriction(0.1).setRestitution(0.22)
    this.world.createCollider(shape.setDensity(0.9), body)
    const old = this.pieces.get(index)
    if (old) this.world.removeRigidBody(old.body)
    this.pieces.set(index, { index, body, half, mass: body.mass(), wasUnder: position.y < 0 })
  }

  /** time in seconds */
  advance(dt: number): void {
    if (this.pieces.size === 0) return
    this.spare = Math.min(this.spare + dt, 0.1)
    while (this.spare >= STEP) {
      this.spare -= STEP
      this.time += STEP
      for (const piece of this.pieces.values()) {
        if (this.ground === 'water') this.float(piece)
        const { x, y, z } = piece.body.linvel()
        this.before.set([x, y, z], piece.index * 3)
      }
      this.world.step()
      for (const piece of this.pieces.values()) this.feel(piece)
    }
  }

  /** stop simulating something: from here on it moves by itself */
  release(index: number): void {
    const piece = this.pieces.get(index)
    if (piece) this.world.removeRigidBody(piece.body)
    this.pieces.delete(index)
  }

  place(piece: Piece, position: Vector3, rotation: Quaternion): void {
    const { x, y, z } = piece.body.translation()
    position.set(x * UNIT, y * UNIT, z * UNIT)
    const r = piece.body.rotation()
    rotation.set(r.x, r.y, r.z, r.w)
  }

  private float(piece: Piece): void {
    const { body, half, mass } = piece
    const at = body.translation()
    if (at.y * UNIT > half.y + 24) return
    const turn = body.rotation()
    this.q.set(turn.x, turn.y, turn.z, turn.w)
    const speed = body.linvel()
    const spin = body.angvel()
    body.resetForces(false)
    body.resetTorques(false)
    // the water lifts every corner that is under by itself, so blocks bob, tip and right themselves
    let under = 0
    const deep = piece.index === BIRD ? 0.62 : SUBMERGED
    for (let c = 0; c < 8; c++) {
      this.v.set(c & 1 ? half.x : -half.x, c & 2 ? half.y : -half.y, c & 4 ? half.z : -half.z).applyQuaternion(this.q)
      const y = at.y * UNIT + this.v.y
      const swell = Math.sin(this.time * 1.9 + (at.x + this.v.x / UNIT) * 1.7 + at.z) * 1.3
      const share = Math.min(1, Math.max(0, (swell - y) / (half.y * 0.9) + 0.5)) / 8
      if (share === 0) continue
      under += share
      const px = at.x + this.v.x / UNIT, py = at.y + this.v.y / UNIT, pz = at.z + this.v.z / UNIT
      // speed of this corner, so the drag also stops the spinning
      const vx = speed.x + spin.y * (pz - at.z) - spin.z * (py - at.y)
      const vy = speed.y + spin.z * (px - at.x) - spin.x * (pz - at.z)
      const vz = speed.z + spin.x * (py - at.y) - spin.y * (px - at.x)
      const drag = mass * share * 5.5
      body.addForceAtPoint({ x: -vx * drag * 0.5, y: (mass * GRAVITY * share) / deep - vy * drag, z: -vz * drag * 0.5 }, { x: px, y: py, z: pz }, true)
    }
    if (under > 0) {
      // drift out from under the ice to where it can be seen, but stay off the shore
      const r = Math.hypot(at.x, at.z) || 0.01
      const angle = piece.index * 2.4
      const [ox, oz] = r < 0.4 ? [Math.sin(angle), Math.cos(angle)] : [at.x / r, at.z / r]
      const push = mass * (r < 1.9 ? 0.34 : r > 2.5 ? -0.9 * (r - 2.5) : 0) * under
      body.addForce({ x: ox * push + oz * mass * 0.05, y: 0, z: oz * push - ox * mass * 0.05 }, true)
    }
    const isUnder = at.y < 0
    // the penguin always counts as splashing, or it would try to stand on the water
    if (isUnder && !piece.wasUnder && (speed.y < -2 || piece.index === BIRD)) this.report('splash', piece, -speed.y * UNIT / 1000)
    piece.wasUnder = isUnder
  }

  /** a sudden change of speed means it hit something */
  private feel(piece: Piece): void {
    const o = piece.index * 3
    const { x, y, z } = piece.body.linvel()
    const jump = Math.hypot(x - this.before[o]!, y - this.before[o + 1]! + GRAVITY * STEP, z - this.before[o + 2]!) * (UNIT / 1000)
    if (jump < 0.16) return
    const height = piece.body.translation().y * UNIT
    const onGround = this.ground === 'table' && height < Math.max(piece.half.x, piece.half.y) + 7
    if (this.ground === 'water' && height < piece.half.y && jump < 0.35) return
    this.report(onGround ? 'ground' : 'block', piece, jump)
  }

  private report(kind: Impact['kind'], piece: Piece, strength: number): void {
    const { x, y, z } = piece.body.translation()
    this.onImpact({ kind, index: piece.index, position: new Vector3(x * UNIT, y * UNIT, z * UNIT), strength })
  }
}
