import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three'
import { BLOCK_HEIGHT, BLOCKS, BODY_COUNT } from '../../shared/layout.ts'
import { clamp } from '../../shared/maths.ts'
import { createRandom } from '../../shared/random.ts'

// what the mallets did to every block: each hit crushes a crater, and may take a flake off an edge or corner.
// the shaders read these cuts from a small texture, with one row per block.

/** more hits than this deepen the cuts that are there instead of adding new ones */
export const MOST_CUTS = 14
const WIDTH = 1 + MOST_CUTS * 2
const TOP = BLOCK_HEIGHT / 2

export interface Cut {
  /** centre and radii of the scallop, in the block's own coordinates */
  x: number; y: number; z: number
  rx: number; ry: number; rz: number
  /** how crushed the ice is: 0 for a clean flake off an edge */
  crushed: number
  seed: number
}

const data = new Float32Array(WIDTH * BODY_COUNT * 4)
export const damageTexture = new DataTexture(data, WIDTH, BODY_COUNT, RGBAFormat, FloatType)
damageTexture.minFilter = damageTexture.magFilter = NearestFilter
damageTexture.needsUpdate = true

const cuts: Cut[][] = Array.from({ length: BODY_COUNT }, () => [])
const worn = new Float32Array(BODY_COUNT)

export function repairAll(): void {
  for (const list of cuts) list.length = 0
  worn.fill(0)
  data.fill(0)
  damageTexture.needsUpdate = true
}

export interface Damage {
  cuts: Cut[][]
  worn: Float32Array
}

/** a copy, because later hits deepen the cuts that are there */
export const saveDamage = (): Damage => ({ cuts: cuts.map((list) => list.map((cut) => ({ ...cut }))), worn: worn.slice() })

export function restoreDamage(saved: Damage): void {
  repairAll()
  worn.set(saved.worn)
  saved.cuts.forEach((list, block) => {
    cuts[block]!.push(...list.map((cut) => ({ ...cut })))
    write(block)
  })
}

/** 0 for a perfect block, towards 1 for one that has been hammered to bits */
export const wear = (block: number): number => worn[block]!

/** cut into a block. x and z are in its own coordinates. returns the new cuts, so chips can fly from them */
export function strikeBlock(block: number, x: number, z: number, strength: number, seed: number): Cut[] {
  const random = createRandom(seed)
  const spread = (low: number, high: number): number => low + (high - low) * random()
  const half = BLOCKS[block]!.half
  const force = Math.min(1, Math.max(0, strength))
  const fresh: Cut[] = []

  const size = 3.3 + 4.6 * force
  const depth = 1.1 + 3.1 * force ** 1.2
  fresh.push({
    x, y: TOP + size * 0.55 - depth, z,
    rx: size * spread(0.8, 1.25), ry: size * 0.55, rz: size * spread(0.8, 1.25), crushed: 0.35 + 0.65 * force, seed: random(),
  })

  // the closer to an edge and the more tired the block, the sooner a flake comes off
  const room = { x: half - Math.abs(x), z: half - Math.abs(z) }
  const flakes = 0.5 + force * 1.3 + worn[block]! * 1.4 + (Math.min(room.x, room.z) < 6 ? 0.6 : 0)
  for (let chance = flakes; chance > 0; chance--) {
    if (random() > chance) break
    const big = spread(3, 5) + 4.6 * force * random()
    const nearX = room.x < room.z !== random() < 0.25
    const [sx, sz] = [Math.sign(x || random() - 0.5), Math.sign(z || random() - 0.5)]
    const corner = random() < 0.38
    fresh.push({
      x: corner || nearX ? sx * (half + big * 0.25) : clamp(x + spread(-7, 7), 1 - half, half - 1),
      z: corner || !nearX ? sz * (half + big * 0.25) : clamp(z + spread(-7, 7), 1 - half, half - 1),
      y: TOP + big * spread(-0.5, 0.45),
      rx: big * spread(0.7, 1.5), ry: big * spread(0.8, 1.7), rz: big * spread(0.7, 1.5), crushed: 0, seed: random(),
    })
  }

  worn[block] = 1 - (1 - worn[block]!) * (1 - 0.13 - 0.3 * force)
  for (const cut of fresh) add(block, cut)
  write(block)
  return fresh
}

function add(block: number, cut: Cut): void {
  const list = cuts[block]!
  const near = list.find((old) => Math.hypot(old.x - cut.x, old.y - cut.y, old.z - cut.z) < Math.min(old.rx, cut.rx) * 0.5)
  const target = near ?? (list.length >= MOST_CUTS ? closest(list, cut) : null)
  if (!target) {
    list.push(cut)
    return
  }
  // hitting the same spot again digs deeper and wider, down to a third of the block
  target.rx = Math.min(10, Math.max(target.rx, cut.rx) + 0.5)
  target.rz = Math.min(10, Math.max(target.rz, cut.rz) + 0.5)
  target.y = Math.max(TOP - 5, target.y - (target.crushed > 0 ? 0.75 : 0.4))
  target.crushed = Math.min(1, Math.max(target.crushed, cut.crushed) + 0.08)
}

const closest = (list: Cut[], cut: Cut): Cut =>
  list.reduce((best, old) => (away(old, cut) < away(best, cut) ? old : best))
const away = (a: Cut, b: Cut): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2

function write(block: number): void {
  const row = block * WIDTH * 4
  data[row] = cuts[block]!.length
  data[row + 1] = worn[block]!
  cuts[block]!.forEach((cut, n) => {
    data.set([cut.x, cut.y, cut.z, cut.crushed, cut.rx, cut.ry, cut.rz, cut.seed], row + 4 + n * 8)
  })
  damageTexture.needsUpdate = true
}

/** glsl to read the cuts of this block. needs `uDamage` and an int `vBlock` */
export const READ_CUTS = /* glsl */ `
  uniform highp sampler2D uDamage;
  vec4 cutCentre(int n) { return texelFetch(uDamage, ivec2(1 + n * 2, vBlock), 0); }
  vec4 cutSize(int n) { return texelFetch(uDamage, ivec2(2 + n * 2, vBlock), 0); }
`
