import {
  blockAt, BLOCKS, BLOCK_HEIGHT, BODY_COUNT, FRAME_HEIGHT, HALF_OPENING, LARGE, PITCH, SHEET_Y,
} from './layout.ts'
import { around, createRandom, type Random } from './random.ts'

// the wedged sheet of ice: rigid blocks that touch through small contacts, which remember how far they
// were stretched. nothing here is scripted: blocks sink, tilt and fall because of the forces. see docs/ARCHITECTURE.md

export interface SheetTuning {
  /** mass of a small block, and of the large one with the penguin on it */
  smallMass: number
  largeMass: number
  /** how far the penguin lifts the centre of mass of the large block */
  penguinLift: number
  /** stiffness of a joint between two blocks, over the whole face */
  jointStiffness: number
  /** stiffness of one frame finger, and how far a full row bends it */
  fingerStiffness: number
  fingerBend: number
  staticFriction: number
  slidingFriction: number
  /** spread between blocks: some always sit looser than others */
  frictionSpread: number
  /** no two hits are quite the same: how far the speed varies, and the aim in mm */
  hitSpread: number
  aimSpread: number
  fingerSpread: number
  gravity: number
}

export const DEFAULT_TUNING: SheetTuning = {
  smallMass: 4,
  largeMass: 28,
  penguinLift: 14,
  jointStiffness: 14,
  fingerStiffness: 4.8,
  fingerBend: 0.9,
  staticFriction: 0.42,
  slidingFriction: 0.33,
  frictionSpread: 0.16,
  hitSpread: 0.15,
  aimSpread: 0.8,
  fingerSpread: 0.22,
  gravity: 9.81e-3,
}

export const TIME_STEP = 0.25

const MALLET_MASS = 18
/** the flat face is a little smaller than a real 25 mm disc, so a centred hit clears the neighbours */
export const MALLET_RADIUS = 10.5
const MALLET_STIFFNESS = 60
const MALLET_DAMPING = 9

const GONE_DROP = BLOCK_HEIGHT + 2.5
/** cosine of the tilt at which the penguin can no longer stand on the large block */
const PENGUIN_SLIPS_AT = Math.cos((42 * Math.PI) / 180)
/** the ice rests once no block has gone further than this, in mm, for REST_TIME ms.
 * speed cannot tell: a wedged block may tremble in its place, fast but going nowhere */
const REST_DRIFT = 0.1
const REST_TIME = 200
const PAIR_REFRESH_STEPS = 16
/** a contact that was not felt for this many steps has let go, and starts unstretched */
const MEMORY_STEPS = 2
const NEVER = -10
/** deeper than this, in mm, a point is not pressing on a surface but has passed it */
const DEEPEST_IN_WALL = 12
const DEEPEST_IN_BLOCK = 7

/** sample points sit in from the edges, so rounded corners never catch on each other */
const INSET_SIDE = 3
const INSET_END = 1.5

export type SheetEvent =
  | { type: 'hit'; block: number; x: number; z: number; strength: number }
  | { type: 'gone'; block: number }

export interface SheetState {
  time: number
  stepCount: number
  restSince: number
  asleep: boolean
  arrays: Array<Float64Array | Uint8Array | Int16Array | Int32Array>
}

interface Strike {
  x: number
  z: number
  y: number
  velocity: number
  /** lowest point the hand allows before it pulls back */
  floor: number
  push: number
  touched: Set<number>
}

export class Sheet {
  readonly position = new Float64Array(BODY_COUNT * 3)
  readonly rotation = new Float64Array(BODY_COUNT * 4)
  readonly velocity = new Float64Array(BODY_COUNT * 3)
  readonly spin = new Float64Array(BODY_COUNT * 3)
  readonly present = new Uint8Array(BODY_COUNT)
  readonly tuning: SheetTuning

  time = 0
  asleep = false

  private readonly force = new Float64Array(BODY_COUNT * 3)
  private readonly torque = new Float64Array(BODY_COUNT * 3)
  private readonly matrix = new Float64Array(BODY_COUNT * 9)
  private readonly mass = new Float64Array(BODY_COUNT)
  private readonly inertia = new Float64Array(BODY_COUNT * 3)
  private readonly half = new Float64Array(BODY_COUNT * 3)
  /** height of the box centre above the centre of mass, along the block's own up axis */
  private readonly boxOffset = new Float64Array(BODY_COUNT)
  private readonly grip = new Float64Array(BODY_COUNT)
  private readonly reach = new Float64Array(BODY_COUNT)

  // contact points, grouped per block and then per side: +x, -x, +z, -z
  private readonly pointStart = new Int32Array(BODY_COUNT + 1)
  private readonly pointsPerSide = new Int32Array(BODY_COUNT)
  private readonly pointLocal: Float64Array
  private readonly pointArm: Float64Array
  private readonly pointStiffness = new Float64Array(BODY_COUNT)

  // two memory slots per point for other blocks, one for the frame
  private readonly slotOther: Int16Array
  private readonly slotSeen: Int32Array
  private readonly slotStretch: Float64Array
  private readonly wallSeen: Int32Array
  private readonly wallStretch: Float64Array

  /** stiffness of the six fingers on each of the four walls: +x, -x, +z, -z */
  private readonly fingers = new Float64Array(24)

  private pairs = new Int16Array(BODY_COUNT * BODY_COUNT)
  private pairCount = 0
  private stepCount = 0
  private restSince = 0
  /** where every block was at `restSince` */
  private readonly restPosition = new Float64Array(BODY_COUNT * 3)
  private readonly restRotation = new Float64Array(BODY_COUNT * 4)
  private strike: Strike | null = null
  private frictionScale = 1
  private events: SheetEvent[] = []
  private readonly peak = new Float64Array(BODY_COUNT)
  private readonly middle = new Float64Array(BODY_COUNT * 3)

  /** the unsteady hand of whoever swings */
  private readonly luck: Random

  constructor(seed = 1, tuning: Partial<SheetTuning> = {}) {
    this.tuning = { ...DEFAULT_TUNING, ...tuning }
    const random = createRandom(seed)
    // its own stream, so a seed still builds exactly the same sheet
    this.luck = createRandom(seed ^ 0x5eed)
    const local: number[] = []

    for (const block of BLOCKS) {
      const i = block.index
      const large = i === LARGE
      const h = BLOCK_HEIGHT / 2
      const lift = large ? this.tuning.penguinLift : 0
      this.half.set([block.half, h, block.half], i * 3)
      this.boxOffset[i] = -lift
      this.position.set([block.x, SHEET_Y + lift, block.z], i * 3)
      this.rotation[i * 4 + 3] = 1
      this.present[i] = 1
      this.reach[i] = Math.hypot(block.half, h, block.half)
      this.grip[i] = around(random, this.tuning.frictionSpread)

      const m = large ? this.tuning.largeMass : this.tuning.smallMass
      this.mass[i] = m
      // hollow box: the mass sits in the walls, so it resists turning more than a solid one
      const w = block.half * 2
      const side = 0.13 * m * (w * w + BLOCK_HEIGHT * BLOCK_HEIGHT) + m * lift * lift * 0.5
      this.inertia.set([side, 0.13 * m * 2 * w * w, side], i * 3)

      this.pointStart[i] = local.length / 3
      const along = large ? [-27, -3, 3, 27] : [-(block.half - INSET_SIDE), block.half - INSET_SIDE]
      const upright = [-(h - INSET_END), h - INSET_END]
      this.pointsPerSide[i] = along.length * upright.length
      // both blocks of a joint bring 4 points per 30 mm of face
      this.pointStiffness[i] = this.tuning.jointStiffness / 8
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        for (const a of along) {
          for (const y of upright) {
            local.push(nx !== 0 ? nx * block.half : a, y - lift, nz !== 0 ? nz * block.half : a)
          }
        }
      }
    }
    this.pointStart[BODY_COUNT] = local.length / 3

    const points = local.length / 3
    this.pointLocal = Float64Array.from(local)
    this.pointArm = new Float64Array(points * 3)
    this.slotOther = new Int16Array(points * 2).fill(-1)
    this.slotSeen = new Int32Array(points * 2).fill(NEVER)
    this.slotStretch = new Float64Array(points * 2 * 3)
    this.wallSeen = new Int32Array(points).fill(NEVER)
    this.wallStretch = new Float64Array(points * 3)

    for (let f = 0; f < this.fingers.length; f++) {
      this.fingers[f] = this.tuning.fingerStiffness * around(random, this.tuning.fingerSpread)
    }

    this.settle()
  }

  /**
   * wedge the blocks in, then let them carry their own weight. the squeeze builds up without friction,
   * because by hand every block is pushed into its own place and no row is shielded by the next one
   */
  private settle(): void {
    const { gravity } = this.tuning
    this.tuning.gravity = 0
    this.frictionScale = 0
    for (let n = 0; n < SQUEEZE_STEPS; n++) this.step()
    this.tuning.gravity = gravity
    this.frictionScale = 1
    this.wake()
    for (let n = 0; n < 4000 && !this.asleep; n++) this.step()
    this.events = []
    this.time = 0
    this.restartRest()
    this.asleep = true
  }

  /** everything that changes while playing, so a sheet can be put back exactly as it was */
  save(): SheetState {
    return {
      time: this.time,
      stepCount: this.stepCount,
      restSince: this.restSince,
      asleep: this.asleep,
      arrays: this.stateArrays().map((array) => array.slice()),
    }
  }

  restore(state: SheetState): void {
    this.stateArrays().forEach((array, n) => array.set(state.arrays[n]!))
    this.time = state.time
    this.stepCount = state.stepCount
    this.restSince = state.restSince
    this.asleep = state.asleep
    this.pairCount = 0
    this.strike = null
    this.events = []
    this.peak.fill(0)
    this.refreshPairs()
  }

  private stateArrays() {
    return [
      this.position, this.rotation, this.velocity, this.spin, this.present,
      this.slotOther, this.slotSeen, this.slotStretch, this.wallSeen, this.wallStretch,
      this.restPosition, this.restRotation,
    ]
  }

  get striking(): boolean {
    return this.strike !== null
  }

  wake(): void {
    this.asleep = false
    this.restartRest()
  }

  /** measure from here again: something moved, or is about to */
  private restartRest(): void {
    this.restSince = this.time
    this.restPosition.set(this.position)
    this.restRotation.set(this.rotation)
  }

  /** bring the mallet down near a point. `wanted` is in m/s, which equals mm per ms; an unsteady hand varies both */
  hit(aimX: number, aimZ: number, wanted: number, height: number): void {
    const { aimSpread, hitSpread } = this.tuning
    const x = aimX + (this.luck() * 2 - 1) * aimSpread
    const z = aimZ + (this.luck() * 2 - 1) * aimSpread
    const speed = wanted * around(this.luck, hitSpread)
    const top = this.surfaceAt(x, z)
    // a tap stops just under the surface. a full swing, near 5 m/s, follows through until the block is out
    const eager = Math.min(1, speed / 5)
    this.strike = {
      x, z,
      y: Math.max(top, FRAME_HEIGHT) + height,
      velocity: 0,
      floor: top - 2.5 - 26 * eager * eager,
      // the steady push that reaches this speed over this height
      push: (speed * speed) / (2 * Math.max(height, 1)),
      touched: new Set(),
    }
    this.wake()
  }

  /** height of the ice under a point, or of the frame's rim where there is none */
  surfaceAt(x: number, z: number): number {
    const block = blockAt(x, z)
    if (block < 0 || !this.present[block]) return FRAME_HEIGHT
    const o = block * 3
    const nx = this.up(block, 0), ny = this.up(block, 1), nz = this.up(block, 2)
    const top = this.half[o + 1]! + this.boxOffset[block]!
    const rx = x - this.position[o]!, rz = z - this.position[o + 2]!
    return this.position[o + 1]! + (top - nx * rx - nz * rz) / Math.max(ny, 0.3)
  }

  private up(index: number, axis: 0 | 1 | 2): number {
    const o = index * 4
    const x = this.rotation[o]!, y = this.rotation[o + 1]!, z = this.rotation[o + 2]!, w = this.rotation[o + 3]!
    if (axis === 0) return 2 * (x * y - z * w)
    if (axis === 1) return 1 - 2 * (x * x + z * z)
    return 2 * (y * z + x * w)
  }

  /** take a block out by hand, for tests */
  remove(index: number): void {
    this.present[index] = 0
    this.forgetPairs()
    this.wake()
  }

  /** look for touching blocks again at the next step. the count only goes up: contacts tell old from new by it */
  private forgetPairs(): void {
    this.pairCount = 0
    this.stepCount = Math.ceil(this.stepCount / PAIR_REFRESH_STEPS) * PAIR_REFRESH_STEPS
  }

  takeEvents(): SheetEvent[] {
    const events = this.events
    this.events = []
    return events
  }

  /** cosine of how far a block leans */
  upright(index: number): number {
    const o = index * 4
    const x = this.rotation[o]!, z = this.rotation[o + 2]!
    return 1 - 2 * (x * x + z * z)
  }

  /** centre of the block itself, as opposed to its centre of mass */
  boxHeight(index: number): number {
    return this.position[index * 3 + 1]! + this.boxOffset[index]! * this.upright(index)
  }

  /** the middle of every block, which is what a picture needs. the penguin's weight moves the centre of mass off it */
  middles(): Float64Array {
    for (let i = 0; i < BODY_COUNT; i++) {
      for (let axis = 0; axis < 3; axis++) {
        this.middle[i * 3 + axis] = this.position[i * 3 + axis]! + this.boxOffset[i]! * this.up(i, axis as 0 | 1 | 2)
      }
    }
    return this.middle
  }

  advance(duration: number): void {
    const steps = Math.round(duration / TIME_STEP)
    for (let n = 0; n < steps && !this.asleep; n++) this.step()
  }

  private step(): void {
    if (this.stepCount % PAIR_REFRESH_STEPS === 0) this.refreshPairs()
    this.stepCount++
    this.time += TIME_STEP

    this.prepare()
    for (let p = 0; p < this.pairCount; p++) {
      const a = this.pairs[p * 2]!
      const b = this.pairs[p * 2 + 1]!
      this.pressInto(a, b)
      this.pressInto(b, a)
    }
    this.pressWalls()
    if (this.strike) this.moveMallet(this.strike)
    this.integrate()

    if (this.strike || this.hasDrifted()) this.restartRest()
    else if (this.time - this.restSince > REST_TIME) this.asleep = true
  }

  private hasDrifted(): boolean {
    const { position: pos, rotation: q, restPosition: pos0, restRotation: q0 } = this
    for (let i = 0; i < BODY_COUNT; i++) {
      if (!this.present[i]) continue
      const o = i * 3, r = i * 4
      const dx = pos[o]! - pos0[o]!, dy = pos[o + 1]! - pos0[o + 1]!, dz = pos[o + 2]! - pos0[o + 2]!
      const qx = q[r]! - q0[r]!, qy = q[r + 1]! - q0[r + 1]!, qz = q[r + 2]! - q0[r + 2]!, qw = q[r + 3]! - q0[r + 3]!
      // a small turn is twice the change of the quaternion, and moves a side face by that times half the width
      const turned = 2 * Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) * this.half[o]!
      if (Math.sqrt(dx * dx + dy * dy + dz * dz) + turned > REST_DRIFT) return true
    }
    return false
  }

  private refreshPairs(): void {
    let count = 0
    for (let a = 0; a < BODY_COUNT; a++) {
      if (!this.present[a]) continue
      for (let b = a + 1; b < BODY_COUNT; b++) {
        if (!this.present[b]) continue
        const dx = this.position[a * 3]! - this.position[b * 3]!
        const dy = this.position[a * 3 + 1]! - this.position[b * 3 + 1]!
        const dz = this.position[a * 3 + 2]! - this.position[b * 3 + 2]!
        const far = this.reach[a]! + this.reach[b]!
        if (dx * dx + dy * dy + dz * dz > far * far) continue
        this.pairs[count * 2] = a
        this.pairs[count * 2 + 1] = b
        count++
      }
    }
    this.pairCount = count
  }

  private prepare(): void {
    const { rotation: q, matrix: m, force, torque, pointLocal: local, pointArm: arm } = this
    torque.fill(0)
    for (let i = 0; i < BODY_COUNT; i++) {
      if (!this.present[i]) continue
      force[i * 3] = 0
      force[i * 3 + 1] = -this.mass[i]! * this.tuning.gravity
      force[i * 3 + 2] = 0

      const x = q[i * 4]!, y = q[i * 4 + 1]!, z = q[i * 4 + 2]!, w = q[i * 4 + 3]!
      const o = i * 9
      const m0 = 1 - 2 * (y * y + z * z), m1 = 2 * (x * y - z * w), m2 = 2 * (x * z + y * w)
      const m3 = 2 * (x * y + z * w), m4 = 1 - 2 * (x * x + z * z), m5 = 2 * (y * z - x * w)
      const m6 = 2 * (x * z - y * w), m7 = 2 * (y * z + x * w), m8 = 1 - 2 * (x * x + y * y)
      m[o] = m0; m[o + 1] = m1; m[o + 2] = m2
      m[o + 3] = m3; m[o + 4] = m4; m[o + 5] = m5
      m[o + 6] = m6; m[o + 7] = m7; m[o + 8] = m8

      const end = this.pointStart[i + 1]!
      for (let p = this.pointStart[i]!; p < end; p++) {
        const lx = local[p * 3]!, ly = local[p * 3 + 1]!, lz = local[p * 3 + 2]!
        arm[p * 3] = m0 * lx + m1 * ly + m2 * lz
        arm[p * 3 + 1] = m3 * lx + m4 * ly + m5 * lz
        arm[p * 3 + 2] = m6 * lx + m7 * ly + m8 * lz
      }
    }
  }

  /**
   * push the side points of block a out of block b: the squeeze across the joint, and friction along it.
   * one long function on purpose. it runs millions of times a second, and splitting it doubles the cost
   */
  private pressInto(a: number, b: number): void {
    const { position: pos, matrix: m, pointArm: arm, half, velocity: v, spin: w, force, torque } = this
    const { slotStretch: stretch, slotOther, slotSeen } = this
    const now = this.stepCount
    const ao = a * 3, bo = b * 3, am = a * 9, bm = b * 9
    const dx = pos[bo]! - pos[ao]!, dy = pos[bo + 1]! - pos[ao + 1]!, dz = pos[bo + 2]! - pos[ao + 2]!
    // direction to b in the frame of a: only the sides that face b can touch it
    const towardX = m[am]! * dx + m[am + 3]! * dy + m[am + 6]! * dz
    const towardZ = m[am + 2]! * dx + m[am + 5]! * dy + m[am + 8]! * dz
    const threshold = Math.sqrt(dx * dx + dy * dy + dz * dz) * 0.36

    const hx = half[bo]!, hy = half[bo + 1]!, hz = half[bo + 2]!
    const offset = this.boxOffset[b]!
    const perSide = this.pointsPerSide[a]!
    const b0 = m[bm]!, b1 = m[bm + 1]!, b2 = m[bm + 2]!
    const b3 = m[bm + 3]!, b4 = m[bm + 4]!, b5 = m[bm + 5]!
    const b6 = m[bm + 6]!, b7 = m[bm + 7]!, b8 = m[bm + 8]!
    // only a block that is almost clear of the other can ride on its rim
    const overRim = Math.abs(dy) > BLOCK_HEIGHT * 0.8

    const k = this.pointStiffness[a]!
    const kt = k * SHEAR_RATIO
    const friction = this.grip[a]! * this.grip[b]! * this.frictionScale
    const holds = this.tuning.staticFriction * friction
    const slides = this.tuning.slidingFriction * friction

    const vx = v[ao]! - v[bo]!, vy = v[ao + 1]! - v[bo + 1]!, vz = v[ao + 2]! - v[bo + 2]!
    const wax = w[ao]!, way = w[ao + 1]!, waz = w[ao + 2]!
    const wbx = w[bo]!, wby = w[bo + 1]!, wbz = w[bo + 2]!
    let fxSum = 0, fySum = 0, fzSum = 0
    let axSum = 0, aySum = 0, azSum = 0
    let bxSum = 0, bySum = 0, bzSum = 0

    for (let side = 0; side < 4; side++) {
      const facing = side === 0 ? towardX : side === 1 ? -towardX : side === 2 ? towardZ : -towardZ
      if (facing < threshold) continue
      const start = this.pointStart[a]! + side * perSide
      for (let p = start; p < start + perSide; p++) {
        const rx = arm[p * 3]!, ry = arm[p * 3 + 1]!, rz = arm[p * 3 + 2]!
        const ex = rx - dx, ey = ry - dy, ez = rz - dz
        const lx = b0 * ex + b3 * ey + b6 * ez
        const px = hx - Math.abs(lx)
        if (px <= 0) continue
        const lz = b2 * ex + b5 * ey + b8 * ez
        const pz = hz - Math.abs(lz)
        if (pz <= 0) continue
        const ly = b1 * ex + b4 * ey + b7 * ez - offset
        const py = hy - Math.abs(ly)
        if (py <= 0) continue

        let depth: number, nx: number, ny: number, nz: number
        if (overRim && py < px && py < pz) {
          const s = ly > 0 ? 1 : -1
          depth = py; nx = b1 * s; ny = b4 * s; nz = b7 * s
        } else if (px < pz) {
          const s = lx > 0 ? 1 : -1
          depth = px; nx = b0 * s; ny = b3 * s; nz = b6 * s
        } else {
          const s = lz > 0 ? 1 : -1
          depth = pz; nx = b2 * s; ny = b5 * s; nz = b8 * s
        }

        const ux = vx + way * rz - waz * ry - wby * ez + wbz * ey
        const uy = vy + waz * rx - wax * rz - wbz * ex + wbx * ez
        const uz = vz + wax * ry - way * rx - wbx * ey + wby * ex
        const un = ux * nx + uy * ny + uz * nz
        const press = k * depth - JOINT_DAMPING * un
        if (press <= 0) continue

        // a new touch starts unstretched, in whichever of the point's two slots is stale
        let slot = p * 2
        if (slotOther[slot] !== b || slotSeen[slot]! < now - MEMORY_STEPS) {
          if (slotOther[slot + 1] === b && slotSeen[slot + 1]! >= now - MEMORY_STEPS) {
            slot++
          } else {
            if (slotSeen[slot]! >= now - MEMORY_STEPS) slot++
            slotOther[slot] = b
            stretch[slot * 3] = stretch[slot * 3 + 1] = stretch[slot * 3 + 2] = 0
          }
        }
        slotSeen[slot] = now

        const s = slot * 3
        const tx = ux - un * nx, ty = uy - un * ny, tz = uz - un * nz
        let sx = stretch[s]! + tx * TIME_STEP
        let sy = stretch[s + 1]! + ty * TIME_STEP
        let sz = stretch[s + 2]! + tz * TIME_STEP
        const sn = sx * nx + sy * ny + sz * nz
        sx -= sn * nx; sy -= sn * ny; sz -= sn * nz

        let fx = -kt * sx, fy = -kt * sy, fz = -kt * sz
        const pull = Math.sqrt(fx * fx + fy * fy + fz * fz)
        if (pull > holds * press) {
          const scale = (slides * press) / pull
          fx *= scale; fy *= scale; fz *= scale
          sx *= scale; sy *= scale; sz *= scale
        } else {
          fx -= SHEAR_DAMPING * tx
          fy -= SHEAR_DAMPING * ty
          fz -= SHEAR_DAMPING * tz
        }
        stretch[s] = sx; stretch[s + 1] = sy; stretch[s + 2] = sz

        fx += press * nx; fy += press * ny; fz += press * nz
        fxSum += fx; fySum += fy; fzSum += fz
        axSum += ry * fz - rz * fy; aySum += rz * fx - rx * fz; azSum += rx * fy - ry * fx
        bxSum += ey * fz - ez * fy; bySum += ez * fx - ex * fz; bzSum += ex * fy - ey * fx
      }
    }

    force[ao]! += fxSum; force[ao + 1]! += fySum; force[ao + 2]! += fzSum
    force[bo]! -= fxSum; force[bo + 1]! -= fySum; force[bo + 2]! -= fzSum
    torque[ao]! += axSum; torque[ao + 1]! += aySum; torque[ao + 2]! += azSum
    torque[bo]! -= bxSum; torque[bo + 1]! -= bySum; torque[bo + 2]! -= bzSum
  }

  /** the frame: six springy fingers on each inner wall */
  private pressWalls(): void {
    const face = HALF_OPENING - this.tuning.fingerBend
    for (let i = 0; i < BODY_COUNT; i++) {
      if (!this.present[i]) continue
      const o = i * 3
      const nearX = Math.abs(this.position[o]!) + this.reach[i]! > face
      const nearZ = Math.abs(this.position[o + 2]!) + this.reach[i]! > face
      if (!nearX && !nearZ) continue

      const perSide = this.pointsPerSide[i]!
      const begin = this.pointStart[i]!
      const cy = this.position[o + 1]!
      for (let side = 0; side < 4; side++) {
        const alongX = side < 2
        if (alongX ? !nearX : !nearZ) continue
        const axis = alongX ? 0 : 2
        for (let p = begin + side * perSide; p < begin + (side + 1) * perSide; p++) {
          const reach = this.position[o + axis]! + this.pointArm[p * 3 + axis]!
          const depth = Math.abs(reach) - face
          if (depth <= 0 || depth > DEEPEST_IN_WALL) continue
          const y = cy + this.pointArm[p * 3 + 1]!
          if (y > FRAME_HEIGHT || y < FRAME_HEIGHT - BLOCK_HEIGHT) continue
          const across = alongX
            ? this.position[o + 2]! + this.pointArm[p * 3 + 2]!
            : this.position[o]! + this.pointArm[p * 3]!
          const row = Math.min(5, Math.max(0, Math.floor((across + HALF_OPENING) / PITCH)))
          const wall = alongX ? (reach > 0 ? 0 : 1) : reach > 0 ? 2 : 3
          this.wallContact(i, p, axis, reach > 0 ? -1 : 1, depth, this.fingers[wall * 6 + row]! / 4)
        }
      }
    }
  }

  private wallContact(
    i: number, p: number, axis: number, normal: number, depth: number, k: number,
  ): void {
    const { velocity: v, spin: w, force, torque, wallStretch: stretch } = this
    const o = i * 3
    const rx = this.pointArm[p * 3]!, ry = this.pointArm[p * 3 + 1]!, rz = this.pointArm[p * 3 + 2]!
    const wx = w[o]!, wy = w[o + 1]!, wz = w[o + 2]!
    const ux = v[o]! + wy * rz - wz * ry
    const uy = v[o + 1]! + wz * rx - wx * rz
    const uz = v[o + 2]! + wx * ry - wy * rx
    const un = (axis === 0 ? ux : uz) * normal
    const press = k * depth - JOINT_DAMPING * un
    if (press <= 0) return

    const s = p * 3
    if (this.wallSeen[p]! < this.stepCount - MEMORY_STEPS) stretch[s] = stretch[s + 1] = stretch[s + 2] = 0
    this.wallSeen[p] = this.stepCount
    // a finger bends easily sideways to its face but is stiff along it, like a joint between blocks
    const kt = (this.tuning.jointStiffness / 8) * SHEAR_RATIO
    const across = axis === 0 ? uz : ux
    let sa = stretch[s]! + across * TIME_STEP
    let sy = stretch[s + 1]! + uy * TIME_STEP
    let fa = -kt * sa, fy = -kt * sy
    const pull = Math.sqrt(fa * fa + fy * fy)
    const friction = this.grip[i]! * this.frictionScale
    if (pull > this.tuning.staticFriction * friction * press) {
      const scale = (this.tuning.slidingFriction * friction * press) / pull
      fa *= scale; fy *= scale; sa *= scale; sy *= scale
    } else {
      fa -= SHEAR_DAMPING * across
      fy -= SHEAR_DAMPING * uy
    }
    stretch[s] = sa; stretch[s + 1] = sy

    const fx = axis === 0 ? press * normal : fa
    const fz = axis === 0 ? fa : press * normal
    force[o]! += fx; force[o + 1]! += fy; force[o + 2]! += fz
    torque[o]! += ry * fz - rz * fy
    torque[o + 1]! += rz * fx - rx * fz
    torque[o + 2]! += rx * fy - ry * fx
  }

  /** a mallet head falling under the hand, meeting whatever lies under its flat face */
  private moveMallet(strike: Strike): void {
    const { position: pos, matrix: m, velocity: v, spin: w, force, torque } = this
    let up = 0
    for (let i = 0; i < BODY_COUNT; i++) {
      if (!this.present[i]) continue
      const o = i * 3
      const dx = strike.x - pos[o]!, dz = strike.z - pos[o + 2]!
      const near = this.reach[i]! + MALLET_RADIUS
      if (dx * dx + dz * dz > near * near) continue

      const mo = i * 9
      const top = this.half[o + 1]! + this.boxOffset[i]!
      const nx = m[mo + 1]!, ny = m[mo + 4]!, nz = m[mo + 7]!
      if (ny < 0.2) continue
      for (let c = 0; c < MALLET_POINTS.length; c += 2) {
        const rx = dx + MALLET_POINTS[c]!, rz = dz + MALLET_POINTS[c + 1]!
        // height of the block's top plane right under this point of the mallet
        const ry = (top - nx * rx - nz * rz) / ny
        const lx = m[mo]! * rx + m[mo + 3]! * ry + m[mo + 6]! * rz
        const lz = m[mo + 2]! * rx + m[mo + 5]! * ry + m[mo + 8]! * rz
        if (Math.abs(lx) > this.half[o]! || Math.abs(lz) > this.half[o + 2]!) continue
        const depth = pos[o + 1]! + ry - strike.y
        if (depth <= 0 || depth > DEEPEST_IN_BLOCK) continue

        const closing = strike.velocity - (v[o + 1]! + w[o + 2]! * rx - w[o]! * rz)
        const press = (MALLET_STIFFNESS * depth - MALLET_DAMPING * closing) / (MALLET_POINTS.length / 2)
        if (press <= 0) continue
        up += press
        this.peak[i]! += press * TIME_STEP
        strike.touched.add(i)
        const fx = -press * nx, fy = -press * ny, fz = -press * nz
        force[o]! += fx; force[o + 1]! += fy; force[o + 2]! += fz
        torque[o]! += ry * fz - rz * fy
        torque[o + 1]! += rz * fx - rx * fz
        torque[o + 2]! += rx * fy - ry * fx
      }
    }

    // full swing on the way down, a light follow-through once it has landed
    const landed = strike.touched.size > 0
    const drive = landed ? FOLLOW_THROUGH : strike.push * MALLET_MASS
    strike.velocity += ((up - drive) / MALLET_MASS) * TIME_STEP
    strike.y += strike.velocity * TIME_STEP

    if (strike.y < strike.floor || (landed && strike.velocity > 0.02)) {
      for (const block of strike.touched) {
        this.events.push({ type: 'hit', block, x: strike.x, z: strike.z, strength: this.peak[block]! })
        this.peak[block] = 0
      }
      this.strike = null
    }
  }

  private integrate(): void {
    const { position: pos, rotation: q, velocity: v, spin: w, force, torque, matrix: m } = this
    for (let i = 0; i < BODY_COUNT; i++) {
      if (!this.present[i]) continue
      const o = i * 3, mo = i * 9
      const push = TIME_STEP / this.mass[i]!
      v[o]! += force[o]! * push
      v[o + 1]! += force[o + 1]! * push
      v[o + 2]! += force[o + 2]! * push
      pos[o]! += v[o]! * TIME_STEP
      pos[o + 1]! += v[o + 1]! * TIME_STEP
      pos[o + 2]! += v[o + 2]! * TIME_STEP

      // turn the torque into the block's own axes, where the inertia is a plain diagonal
      const tx = torque[o]!, ty = torque[o + 1]!, tz = torque[o + 2]!
      const ax = ((m[mo]! * tx + m[mo + 3]! * ty + m[mo + 6]! * tz) / this.inertia[o]!) * TIME_STEP
      const ay = ((m[mo + 1]! * tx + m[mo + 4]! * ty + m[mo + 7]! * tz) / this.inertia[o + 1]!) * TIME_STEP
      const az = ((m[mo + 2]! * tx + m[mo + 5]! * ty + m[mo + 8]! * tz) / this.inertia[o + 2]!) * TIME_STEP
      w[o]! += m[mo]! * ax + m[mo + 1]! * ay + m[mo + 2]! * az
      w[o + 1]! += m[mo + 3]! * ax + m[mo + 4]! * ay + m[mo + 5]! * az
      w[o + 2]! += m[mo + 6]! * ax + m[mo + 7]! * ay + m[mo + 8]! * az

      const hx = w[o]! * TIME_STEP * 0.5, hy = w[o + 1]! * TIME_STEP * 0.5, hz = w[o + 2]! * TIME_STEP * 0.5
      const r = i * 4
      const qx = q[r]!, qy = q[r + 1]!, qz = q[r + 2]!, qw = q[r + 3]!
      const nx = qx + hx * qw + hy * qz - hz * qy
      const ny = qy + hy * qw + hz * qx - hx * qz
      const nz = qz + hz * qw + hx * qy - hy * qx
      const nw = qw - hx * qx - hy * qy - hz * qz
      const size = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw)
      q[r] = nx * size; q[r + 1] = ny * size; q[r + 2] = nz * size; q[r + 3] = nw * size

      if (this.hasFallen(i)) {
        this.present[i] = 0
        this.forgetPairs()
        this.events.push({ type: 'gone', block: i })
      }
    }
  }

  private hasFallen(i: number): boolean {
    if (SHEET_Y - this.boxHeight(i) > GONE_DROP) return true
    return i === LARGE && this.upright(i) < PENGUIN_SLIPS_AT
  }
}

const SQUEEZE_STEPS = 400
const SHEAR_RATIO = 0.8
// more damping than this makes the explicit steps chatter, and a chattering sheet creeps
const JOINT_DAMPING = 0.28
const SHEAR_DAMPING = 0.14
const FOLLOW_THROUGH = 1.2

/** the mallet face as a centre and a ring of eight points */
const MALLET_POINTS = (() => {
  const points = [0, 0]
  for (let n = 0; n < 8; n++) {
    const angle = (n / 8) * Math.PI * 2
    points.push(Math.cos(angle) * MALLET_RADIUS, Math.sin(angle) * MALLET_RADIUS)
  }
  return Float64Array.from(points)
})()
