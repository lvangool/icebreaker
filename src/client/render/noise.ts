import {
  Data3DTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType,
} from 'three'
import { smooth } from '../../shared/maths.ts'
import { createRandom } from '../../shared/random.ts'

// one small block of seamless 3d noise feeds every natural surface: clouds inside the ice, frost on it,
// ripples, snow. red is soft and cloudy, green is fine grain, blue is round bubbles, alpha is very soft.

const SIZE = 48

let shared: Data3DTexture | null = null

export function noiseTexture(): Data3DTexture {
  shared ??= createNoise()
  return shared
}

function createNoise(): Data3DTexture {
  const random = createRandom(20261229)
  const lattices = new Map([3, 6, 12, 24].map((n) => [n, Float32Array.from({ length: n ** 3 }, random)]))

  /** value noise that repeats after one block */
  const sample = (n: number, x: number, y: number, z: number): number => {
    const lattice = lattices.get(n)!
    const [gx, gy, gz] = [(x / SIZE) * n, (y / SIZE) * n, (z / SIZE) * n]
    const [ix, iy, iz] = [Math.floor(gx), Math.floor(gy), Math.floor(gz)]
    const [fx, fy, fz] = [smooth(gx - ix), smooth(gy - iy), smooth(gz - iz)]
    const at = (dx: number, dy: number, dz: number): number =>
      lattice[((iz + dz) % n) * n * n + ((iy + dy) % n) * n + ((ix + dx) % n)]!
    const row = (dy: number, dz: number): number => at(0, dy, dz) + (at(1, dy, dz) - at(0, dy, dz)) * fx
    const plane = (dz: number): number => row(0, dz) + (row(1, dz) - row(0, dz)) * fy
    return plane(0) + (plane(1) - plane(0)) * fz
  }

  const CELLS = 8
  const centres = Float32Array.from({ length: CELLS ** 3 * 3 }, random)
  const bubble = (x: number, y: number, z: number): number => {
    const [cx, cy, cz] = [(x / SIZE) * CELLS, (y / SIZE) * CELLS, (z / SIZE) * CELLS]
    let nearest = 9
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const [ix, iy, iz] = [Math.floor(cx) + dx, Math.floor(cy) + dy, Math.floor(cz) + dz]
      const wrap = (v: number): number => (v + CELLS) % CELLS
      const o = (wrap(iz) * CELLS * CELLS + wrap(iy) * CELLS + wrap(ix)) * 3
      const d = (ix + centres[o]! - cx) ** 2 + (iy + centres[o + 1]! - cy) ** 2 + (iz + centres[o + 2]! - cz) ** 2
      if (d < nearest) nearest = d
    }
    return 1 - Math.min(1, Math.sqrt(nearest))
  }

  const data = new Uint8Array(SIZE ** 3 * 4)
  let o = 0
  for (let z = 0; z < SIZE; z++) for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const [a, b, c, d] = [sample(3, x, y, z), sample(6, x, y, z), sample(12, x, y, z), sample(24, x, y, z)]
    data[o++] = 255 * (a * 0.5 + b * 0.27 + c * 0.15 + d * 0.08)
    data[o++] = 255 * (c * 0.4 + d * 0.6)
    data[o++] = 255 * bubble(x, y, z)
    data[o++] = 255 * (a * 0.7 + b * 0.3)
  }

  const texture = new Data3DTexture(data, SIZE, SIZE, SIZE)
  texture.format = RGBAFormat
  texture.type = UnsignedByteType
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}
