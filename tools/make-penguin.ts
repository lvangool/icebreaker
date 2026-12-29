// models the penguin and writes it as a small binary mesh with a skeleton. a gentoo, 72 mm tall, described
// as a solid: "how far is this point from the bird?". the mesh is then wrapped around that solid.
//   node tools/make-penguin.ts
import { blend, clamp, mix, type Point, saveMesh, type Solid, step, wrap } from './solids.ts'

const PART = { body: 0, flipper: 1, tail: 2, beakTop: 3, beakBottom: 4, foot: 5 } as const

/** order matters: a child comes after its parent, and the page rebuilds the skeleton from this list */
const BONES: Array<{ name: string; parent: number; at: Point }> = [
  { name: 'hips', parent: -1, at: [0, 13, -0.5] },
  { name: 'chest', parent: 0, at: [0, 32, 0] },
  { name: 'neck', parent: 1, at: [0, 51, -0.6] },
  { name: 'head', parent: 2, at: [0, 61, 0.4] },
  { name: 'beak', parent: 3, at: [0, 62.4, 7.6] },
  { name: 'wingL', parent: 1, at: [10.2, 46.5, -0.6] },
  { name: 'tipL', parent: 5, at: [19.6, 34.6, -1.6] },
  { name: 'wingR', parent: 1, at: [-10.2, 46.5, -0.6] },
  { name: 'tipR', parent: 7, at: [-19.6, 34.6, -1.6] },
  { name: 'tail', parent: 0, at: [0, 8, -9.5] },
  { name: 'footL', parent: 0, at: [6.2, 5.4, 0] },
  { name: 'footR', parent: 0, at: [-6.2, 5.4, 0] },
]
const bone = (name: string): number => BONES.findIndex((b) => b.name === name)

// --- building blocks ---------------------------------------------------------------------------------

function ellipsoid(c: Point, r: Point): Solid {
  return (x, y, z) => {
    const [px, py, pz] = [(x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]]
    const k0 = Math.hypot(px, py, pz)
    const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2])
    return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1
  }
}

/** a round stick that tapers from one end to the other */
function stick(a: Point, b: Point, ra: number, rb: number): Solid {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const
  const long = d[0] ** 2 + d[1] ** 2 + d[2] ** 2
  return (x, y, z) => {
    const t = clamp(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / long)
    return Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t) - mix(ra, rb, t)
  }
}

/** smooth curve through rows of [position, ...values] */
function curve(rows: number[][]): (at: number) => number[] {
  return (at) => {
    let i = 0
    while (i < rows.length - 2 && rows[i + 1]![0]! < at) i++
    const [p0, p1, p2, p3] = [rows[Math.max(0, i - 1)]!, rows[i]!, rows[i + 1]!, rows[Math.min(rows.length - 1, i + 2)]!]
    const t = clamp((at - p1[0]!) / (p2[0]! - p1[0]!))
    return p1.slice(1).map((_, k) => {
      const c = k + 1
      const m1 = ((p2[c]! - p0[c]!) / (p2[0]! - p0[0]!)) * (p2[0]! - p1[0]!)
      const m2 = ((p3[c]! - p1[c]!) / (p3[0]! - p1[0]!)) * (p2[0]! - p1[0]!)
      const [t2, t3] = [t * t, t * t * t]
      return (2 * t3 - 3 * t2 + 1) * p1[c]! + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[c]! + (t3 - t2) * m2
    })
  }
}

// --- the bird ----------------------------------------------------------------------------------------

/** height: half width, half depth, and how far the middle sits forward */
const torso = curve([
  [2.5, 5.5, 5.5, -2.4], [5, 9.8, 9.4, -1.6], [9, 12.7, 12, -0.4], [14, 14.3, 13.7, 0.8], [20, 15, 14.8, 1.7],
  [27, 14.7, 14.5, 1.7], [34, 13.5, 13.1, 1.1], [41, 11.6, 11.2, 0.3], [47, 9.4, 9.2, -0.3], [52, 7.3, 7.4, -0.5],
  [56, 6, 6.4, -0.1], [60, 5.7, 6.2, 0.6], [64, 5.6, 6, 1.2],
])
const skull = ellipsoid([0, 64.6, 2.1], [6.1, 5.9, 7.5])
const brow = ellipsoid([0, 64.4, 6.2], [4.3, 4.1, 5.2])
const thigh = (side: number): Solid => ellipsoid([side * 6.4, 7.6, 0.6], [5, 5.6, 5.6])

const body: Solid = (x, y, z) => {
  const [rx, rz, cz] = torso(clamp(y, 2.5, 64)) as [number, number, number]
  const flat = Math.hypot(x / rx, (z - cz) / rz)
  let d = (flat - 1) * Math.min(rx, rz) * 0.92
  d = Math.max(d, 2.6 - y, y - 65)
  d = blend(d, skull(x, y, z), 4.5)
  d = blend(d, brow(x, y, z), 2.6)
  return blend(d, thigh(Math.sign(x) || 1)(x, y, z), 3)
}

/** a flipper: long, thin and stiff like an oar, held a little away from the body */
function flipper(side: number): Solid {
  const root: Point = [side * 9.6, 47.4, -0.5]
  const tip: Point = [side * 29.5, 21.6, -3.4]
  const along = [tip[0] - root[0], tip[1] - root[1], tip[2] - root[2]] as const
  const long = Math.hypot(...along)
  const a = along.map((v) => v / long) as [number, number, number]
  // across the blade is front to back, and through it is what is left
  const c: Point = [0, 0, 1]
  const dot = c[2] * a[2]
  const across = [c[0] - a[0] * dot, c[1] - a[1] * dot, c[2] - a[2] * dot].map((v) => v / Math.sqrt(1 - dot * dot)) as [number, number, number]
  const shape = curve([
    [-0.1, 2.2, 1.6, 0], [0.05, 3.1, 1.75, 0], [0.2, 3.9, 1.5, -0.2], [0.4, 4.5, 1.2, -0.5], [0.6, 4.35, 0.95, -0.9], [0.8, 3.5, 0.75, -1.4],
    [0.93, 2.2, 0.6, -1.9], [1, 0.7, 0.4, -2.2],
  ])
  return (x, y, z) => {
    const p = [x - root[0], y - root[1], z - root[2]] as const
    const l = p[0] * a[0] + p[1] * a[1] + p[2] * a[2]
    const t = clamp(l / long, -0.05, 1)
    const [wide, thick, back] = shape(t) as [number, number, number]
    const w = p[0] * across[0] + p[1] * across[1] + p[2] * across[2] - back
    const q = [p[0] - l * a[0], p[1] - l * a[1], p[2] - l * a[2]] as const
    const wRaw = q[0] * across[0] + q[1] * across[1] + q[2] * across[2]
    const h = Math.hypot(q[0] - across[0] * wRaw, q[1] - across[1] * wRaw, q[2] - across[2] * wRaw)
    // the front edge is blunt and the back edge is sharp
    const thin = thick * (w < 0 ? 1 - 0.45 * Math.min(1, -w / wide) : 1)
    const beyond = Math.max(0, l - long, -l - long * 0.05)
    return Math.hypot((Math.hypot(w / wide, h / thin) - 1) * Math.min(thin, wide), beyond) * (Math.hypot(w / wide, h / thin) < 1 && beyond === 0 ? -1 : 1)
  }
}

/** stiff tail feathers, spread like a fan and propped on the ground */
const tail: Solid = (() => {
  const feathers = [-2, -1, 0, 1, 2].map((n) =>
    stick([n * 0.9, 7.4, -9.6], [n * 2.5, 1.7 + Math.abs(n) * 0.35, -21.5 + Math.abs(n) * 1.3], 1.9, 0.5))
  return (x, y, z) => feathers.reduce((d, feather) => blend(d, feather(x, y, z), 0.9), 99)
})()

const beakTop: Solid = (() => {
  const line = curve([
    // along the beak: half width, upward half height, height of its middle
    [7, 2.7, 2.2, 63.9], [9, 2.2, 1.75, 63.6], [12, 1.5, 1.2, 63], [15, 1.05, 0.9, 62.5], [17.5, 0.75, 0.8, 62], [19.2, 0.45, 0.62, 61.5],
    [20.2, 0.16, 0.3, 60.9],
  ])
  return (x, y, z) => {
    const [w, h, cy] = line(clamp(z, 7, 20.2)) as [number, number, number]
    const up = (y - cy) / (y > cy ? h : h * 0.62)
    const d = (Math.hypot(x / w, up) - 1) * Math.min(w, h * 0.7)
    return Math.max(d, z - 20.3, 6 - z)
  }
})()
const beakBottom: Solid = (() => {
  const line = curve([[7, 2.1, 1.25, 61.9], [10, 1.65, 0.95, 61.6], [13, 1.1, 0.7, 61.35], [16, 0.7, 0.5, 61.1], [18.4, 0.25, 0.25, 60.95]])
  return (x, y, z) => {
    const [w, h, cy] = line(clamp(z, 7, 18.4)) as [number, number, number]
    const d = (Math.hypot(x / w, (y - cy) / h) - 1) * Math.min(w, h)
    return Math.max(d, z - 18.5, 6 - z)
  }
})()

/** three toes with claws, a web between them, and a short shin */
function foot(side: number): Solid {
  const heel: Point = [side * 6.2, 1.5, 0.4]
  const ends: Point[] = [[side * 3.2, 0.95, 11.2], [side * 7, 0.95, 12.8], [side * 11, 0.95, 10.6]]
  const toes = ends.flatMap((end): Solid[] => {
    const middle: Point = [mix(heel[0], end[0], 0.52), 1.75, mix(heel[2], end[2], 0.52)]
    const reach = Math.hypot(end[0] - heel[0], end[2] - heel[2])
    const claw: Point = [end[0] + ((end[0] - heel[0]) / reach) * 1.9, 0.3, end[2] + ((end[2] - heel[2]) / reach) * 1.9]
    return [stick(heel, middle, 1.5, 1.12), stick(middle, end, 1.12, 0.88), stick([end[0], 1.15, end[2]], claw, 0.62, 0.16)]
  })
  const shin = stick(heel, [side * 6.2, 7, -0.4], 1.75, 2.1)
  return (x, y, z) => {
    let d = toes.reduce((near, toe) => blend(near, toe(x, y, z), 0.5), 99)
    // the web hangs between the toes, pulled in at the front edge
    const [px, pz] = [x * side - 6.2, z - 0.4]
    const angle = Math.atan2(px, pz)
    const far = Math.hypot(px, pz)
    const between = Math.abs(Math.sin(((angle + 0.28) / 0.36) * Math.PI))
    const edge = 10.6 - 1.9 * between
    const inside = Math.max(far - edge, (Math.abs(angle - 0.07) - 0.36) * far)
    d = blend(d, Math.max(inside, Math.abs(y - 0.95) - 0.34), 0.8)
    return Math.max(blend(d, shin(x, y, z), 1.4), -y)
  }
}

// --- which bones move which points -----------------------------------------------------------------------

type Pull = Array<[bone: number, weight: number]>

function spine(y: number): Pull {
  const chest = step(17, 34, y)
  const neck = step(43, 54, y)
  const head = step(54.5, 61, y)
  return [[bone('hips'), 1 - chest], [bone('chest'), chest * (1 - neck)], [bone('neck'), neck * (1 - head)], [bone('head'), head]]
}

function pullFor(part: number, [x, y, z]: Point): Pull {
  const side = x > 0 ? 'L' : 'R'
  switch (part) {
    case PART.flipper: {
      const along = clamp((Math.abs(x) - 8.5) / 21)
      const own = step(0, 0.13, along)
      const tip = step(0.34, 0.66, along)
      return [...spine(y).map(([b, w]): [number, number] => [b, w * (1 - own)]), [bone(`wing${side}`), own * (1 - tip)], [bone(`tip${side}`), own * tip]]
    }
    case PART.tail: {
      const own = step(-9, -13, z)
      return [[bone('hips'), 1 - own], [bone('tail'), own]]
    }
    case PART.beakTop: return [[bone('head'), 1]]
    case PART.beakBottom: return [[bone('beak'), 1]]
    case PART.foot: return [[bone(`foot${side}`), 1]]
    default: {
      // thighs follow the feet a little, so a step moves the feathers above it
      const leg = step(8.5, 3.5, y) * step(2.5, 6, Math.abs(x)) * 0.6
      return [...spine(y).map(([b, w]): [number, number] => [b, w * (1 - leg)]), [bone(`foot${side}`), leg]]
    }
  }
}

// --- putting it together --------------------------------------------------------------------------------

const pieces: Array<{ part: number; solid: Solid; low: Point; high: Point; cell: number }> = [
  { part: PART.body, solid: body, low: [-17, 1, -16], high: [17, 73, 18.5], cell: 0.85 },
  ...[1, -1].map((side) => ({
    part: PART.flipper, solid: flipper(side), cell: 0.62,
    low: (side > 0 ? [6, 18, -11] : [-32, 18, -11]) as Point, high: (side > 0 ? [32, 52, 6] : [-6, 52, 6]) as Point,
  })),
  { part: PART.tail, solid: tail, low: [-8, -1, -25], high: [8, 11, -6], cell: 0.6 },
  { part: PART.beakTop, solid: beakTop, low: [-4, 58, 5], high: [4, 68, 22], cell: 0.34 },
  { part: PART.beakBottom, solid: beakBottom, low: [-4, 59, 5], high: [4, 65, 20], cell: 0.36 },
  ...[1, -1].map((side) => ({
    part: PART.foot, solid: foot(side), cell: 0.42,
    low: (side > 0 ? [0.5, -1, -3] : [-15, -1, -3]) as Point, high: (side > 0 ? [15, 9.5, 17] : [-0.5, 9.5, 17]) as Point,
  })),
]

const position: number[] = []
const normal: number[] = []
const part: number[] = []
const joints: number[] = []
const weights: number[] = []
const index: number[] = []
for (const piece of pieces) {
  const skin = wrap(piece.solid, piece.low, piece.high, piece.cell)
  const offset = position.length / 3
  for (let v = 0; v < skin.position.length; v += 3) {
    const p: Point = [skin.position[v]!, skin.position[v + 1]!, skin.position[v + 2]!]
    position.push(...p)
    normal.push(skin.normal[v]!, skin.normal[v + 1]!, skin.normal[v + 2]!)
    part.push(piece.part)
    const strongest = pullFor(piece.part, p).filter(([, w]) => w > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4)
    const total = strongest.reduce((sum, [, w]) => sum + w, 0)
    for (let s = 0; s < 4; s++) {
      joints.push(strongest[s]?.[0] ?? 0)
      weights.push((strongest[s]?.[1] ?? 0) / total)
    }
  }
  for (const i of skin.index) index.push(offset + i)
  console.log(`part ${piece.part}: ${skin.position.length / 3} points, ${skin.index.length / 3} triangles`)
}

saveMesh('penguin.bin', { position, normal, index, part, joints, weights }, { bones: BONES })
