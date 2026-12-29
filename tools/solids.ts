// shapes described as solids ("how far is this point from the surface?"), and a way to wrap a mesh around them.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { MeshHeader } from '../src/client/render/mesh-file.ts'

export type Point = readonly [number, number, number]
export type Solid = (x: number, y: number, z: number) => number

export const clamp = (v: number, low = 0, high = 1): number => Math.min(high, Math.max(low, v))
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t
export const step = (from: number, to: number, v: number): number => {
  const t = clamp((v - from) / (to - from))
  return t * t * (3 - 2 * t)
}
/** join two solids with a rounded seam */
export const blend = (a: number, b: number, seam: number): number => {
  const h = clamp(0.5 + (0.5 * (b - a)) / seam)
  return mix(b, a, h) - seam * h * (1 - h)
}

export interface Skin { position: number[]; normal: number[]; index: number[] }

/** surface nets: one point in every small cube the surface passes through, joined up into quads */
export function wrap(solid: Solid, low: Point, high: Point, cell: number): Skin {
  const n = [0, 1, 2].map((k) => Math.ceil((high[k]! - low[k]!) / cell) + 1) as [number, number, number]
  const at = (i: number, j: number, k: number): number => (k * n[1] + j) * n[0] + i
  const field = new Float32Array(n[0] * n[1] * n[2])
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
    field[at(i, j, k)] = solid(low[0] + i * cell, low[1] + j * cell, low[2] + k * cell)
  }
  const slope = (x: number, y: number, z: number, e = cell * 0.35): Point => {
    const g = [
      solid(x + e, y, z) - solid(x - e, y, z), solid(x, y + e, z) - solid(x, y - e, z), solid(x, y, z + e) - solid(x, y, z - e),
    ] as const
    const size = Math.hypot(...g) || 1
    return [g[0] / size, g[1] / size, g[2] / size]
  }

  const skin: Skin = { position: [], normal: [], index: [] }
  const vertex = new Int32Array(field.length).fill(-1)
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let [sx, sy, sz, crossings] = [0, 0, 0, 0]
    for (let e = 0; e < 12; e++) {
      const axis = e >> 2
      const [u, v] = [e & 1, (e >> 1) & 1]
      const start = axis === 0 ? [0, u, v] : axis === 1 ? [u, 0, v] : [u, v, 0]
      const end = [...start]
      end[axis] = 1
      const a = field[at(i + start[0]!, j + start[1]!, k + start[2]!)]!
      const b = field[at(i + end[0]!, j + end[1]!, k + end[2]!)]!
      if (a < 0 === b < 0) continue
      const t = a / (a - b)
      sx += mix(start[0]!, end[0]!, t); sy += mix(start[1]!, end[1]!, t); sz += mix(start[2]!, end[2]!, t)
      crossings++
    }
    if (crossings === 0) continue
    let p: Point = [low[0] + (i + sx / crossings) * cell, low[1] + (j + sy / crossings) * cell, low[2] + (k + sz / crossings) * cell]
    // slide the point onto the true surface
    for (let pass = 0; pass < 2; pass++) {
      const d = clamp(solid(...p), -cell * 0.5, cell * 0.5)
      const g = slope(...p)
      p = [p[0] - g[0] * d, p[1] - g[1] * d, p[2] - g[2] * d]
    }
    vertex[at(i, j, k)] = skin.position.length / 3
    skin.position.push(...p)
    skin.normal.push(...slope(...p, cell * 0.6))
  }

  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) skin.index.push(a, c, b, a, d, c)
    else skin.index.push(a, b, c, a, c, d)
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const here = field[at(i, j, k)]! < 0
    if (here !== field[at(i + 1, j, k)]! < 0) quad(vertex[at(i, j - 1, k - 1)]!, vertex[at(i, j, k - 1)]!, vertex[at(i, j, k)]!, vertex[at(i, j - 1, k)]!, !here)
    if (here !== field[at(i, j + 1, k)]! < 0) quad(vertex[at(i - 1, j, k - 1)]!, vertex[at(i - 1, j, k)]!, vertex[at(i, j, k)]!, vertex[at(i, j, k - 1)]!, !here)
    if (here !== field[at(i, j, k + 1)]! < 0) quad(vertex[at(i - 1, j - 1, k)]!, vertex[at(i, j - 1, k)]!, vertex[at(i, j, k)]!, vertex[at(i - 1, j, k)]!, !here)
  }
  return skin
}

interface MeshData {
  position: number[]
  normal: number[]
  index: number[]
  part?: number[]
  /** four bones and four weights for every point */
  joints?: number[]
  weights?: number[]
}

/** a json header, then plain arrays: positions as 16 bit integers, normals and weights as single bytes */
export function saveMesh(name: string, mesh: MeshData, extra: Partial<MeshHeader> = {}): void {
  const count = mesh.position.length / 3
  if (count > 65535) throw new Error('too many points for a 16 bit index')
  const scale = Math.floor(32767 / mesh.position.reduce((most, v) => Math.max(most, Math.abs(v)), 1))
  const header: MeshHeader = { count, corners: mesh.index.length, scale, skinned: Boolean(mesh.joints), ...extra }
  const text = new TextEncoder().encode(JSON.stringify(header))
  const start = Math.ceil((4 + text.length) / 4) * 4
  const file = new ArrayBuffer(start + count * (8 + 4 + (mesh.joints ? 8 : 0)) + mesh.index.length * 2)
  new DataView(file).setUint32(0, text.length, true)
  new Uint8Array(file, 4, text.length).set(text)

  let at = start
  const places = new Int16Array(file, at, count * 4); at += count * 8
  const turns = new Int8Array(file, at, count * 4); at += count * 4
  for (let v = 0; v < count; v++) {
    for (let k = 0; k < 3; k++) {
      places[v * 4 + k] = Math.round(mesh.position[v * 3 + k]! * scale)
      turns[v * 4 + k] = Math.round(mesh.normal[v * 3 + k]! * 127)
    }
    places[v * 4 + 3] = mesh.part?.[v] ?? 0
  }
  if (mesh.joints && mesh.weights) {
    new Uint8Array(file, at, count * 4).set(mesh.joints); at += count * 4
    new Uint8Array(file, at, count * 4).set(mesh.weights.map((w) => Math.round(w * 255))); at += count * 4
  }
  new Uint16Array(file, at, mesh.index.length).set(mesh.index)
  writeFileSync(resolve(import.meta.dirname, '../src/client/assets', name), new Uint8Array(file))
  console.log(`${name}: ${count} points, ${mesh.index.length / 3} triangles, ${(file.byteLength / 1024).toFixed(0)} KB`)
}
