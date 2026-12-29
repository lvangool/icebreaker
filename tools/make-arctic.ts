// models the frame of the arctic look: a square ring carved from sea ice, on four pillars that go down into
// the water.   node tools/make-arctic.ts
import { createRandom } from '../src/shared/random.ts'
import { FRAME_HEIGHT, HALF_OPENING } from '../src/shared/layout.ts'
import { blend, clamp, saveMesh, type Solid, step, wrap } from './solids.ts'

const CELL = 3.1
const random = createRandom(4117)
const SIZE = 32
const lattice = Float32Array.from({ length: SIZE ** 3 }, () => random() * 2 - 1)

/** smooth bumps between -1 and 1, one every `size` mm */
function bumps(x: number, y: number, z: number, size: number): number {
  const [gx, gy, gz] = [x / size + 100, y / size + 100, z / size + 100]
  const [ix, iy, iz] = [Math.floor(gx), Math.floor(gy), Math.floor(gz)]
  const [fx, fy, fz] = [step(0, 1, gx - ix), step(0, 1, gy - iy), step(0, 1, gz - iz)]
  let sum = 0
  for (let c = 0; c < 8; c++) {
    const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2]
    const value = lattice[(((iz + d) % SIZE) * SIZE + ((iy + b) % SIZE)) * SIZE + ((ix + a) % SIZE)]!
    sum += value * (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (d ? fz : 1 - fz)
  }
  return sum
}

/** flat faces at odd angles, as an axe leaves them */
const facets = Array.from({ length: 70 }, () => {
  const angle = random() * Math.PI * 2
  const lean = (random() - 0.35) * 0.9
  const n = [Math.cos(angle) * Math.cos(lean), Math.sin(lean), Math.sin(angle) * Math.cos(lean)] as const
  const along = (random() - 0.5) * 210
  // far enough out to miss the corners, where the pillars stand
  const reach = 97 * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle))) + 25
  return { n, at: [Math.cos(angle) * reach - Math.sin(angle) * along, 92 + (random() - 0.5) * 26, Math.sin(angle) * reach + Math.cos(angle) * along] as const }
})

const frame: Solid = (x, y, z) => {
  const [ax, az] = [Math.abs(x), Math.abs(z)]
  const lump = bumps(x, y, z, 46) * 6 + bumps(x, y * 1.4, z, 17) * 2.1 + bumps(x, y, z, 8) * 0.55

  // the ring: a thick slab whose outside slopes in towards the bottom
  const outer = Math.max(ax, az) - (123 - (FRAME_HEIGHT - y) * 0.16)
  const round = Math.hypot(Math.max(0, ax - 96), Math.max(0, az - 96)) - 31
  let ring = Math.max(outer, round, y - FRAME_HEIGHT - 1.6 - bumps(x, 0, z, 30) * 1.2, 80 - y + bumps(x, 7, z, 24) * 4)
  for (const { n, at } of facets) {
    const cut = (x - at[0]) * n[0] + (y - at[1]) * n[1] + (z - at[2]) * n[2]
    ring = Math.max(ring, cut - 5)
  }

  // pillars: waisted, and wide where the sea has built them up
  const waist = 15.5 + 9 * step(30, -20, y) + 8 * step(64, 96, y) + 2.5 * step(12, 2, y) * step(-10, -2, y)
  const [px, pz] = [ax - 103, az - 103]
  const pillar = Math.max(Math.hypot(px, pz) - waist, -34 - y, y - 100)

  const solid = blend(ring, pillar, 16) + lump * 0.75
  // the opening is sawn out last and exactly, or the blocks would not fit
  const hole = Math.max(ax, az) - (HALF_OPENING + 0.5)
  return Math.max(solid, -hole)
}

const mesh = wrap(frame, [-140, -38, -140], [140, 126, 140], CELL)
// how thick the ice is behind each point: thin parts let light through
const part = Array.from({ length: mesh.position.length / 3 }, (_, v) => {
  const [p, n] = [mesh.position.slice(v * 3, v * 3 + 3), mesh.normal.slice(v * 3, v * 3 + 3)]
  let depth = 0
  for (const reach of [6, 14, 26]) depth += clamp(-frame(p[0]! - n[0]! * reach, p[1]! - n[1]! * reach, p[2]! - n[2]! * reach) / reach)
  return Math.round((depth / 3) * 100)
})
saveMesh('ice-frame.bin', { ...mesh, part })
