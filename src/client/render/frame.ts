import { BufferGeometry, ExtrudeGeometry, Group, Matrix4, Mesh, type Material, Path, Shape, Vector2 } from 'three'
import { FRAME_HEIGHT, GRID, HALF_OPENING, PITCH } from '../../shared/layout.ts'
import { createRandom } from '../../shared/random.ts'
import { merge, softBox } from './geometry.ts'

// the blue frame of the toy: a rim with a rough outer edge like an ice cliff, a skirt, four legs, and the
// springy fingers that squeeze the blocks. sizes follow the 2016 edition.

export const RIM_HALF = 115
export const RIM_TOP = FRAME_HEIGHT - 0.6
const RIM_THICKNESS = 4
const SKIRT = 27
const WALL = 2.6

export function createToyFrame(material: Material): Group {
  const frame = new Group()
  const outline = cliffOutline()

  const rim = plate(outline, RIM_THICKNESS, squarePath(HALF_OPENING + 3.2))
  rim.translate(0, RIM_TOP - RIM_THICKNESS, 0)
  const skirt = plate(outline, SKIRT, new Path(outline.map((p) => p.clone().multiplyScalar(1 - WALL / RIM_HALF))))
  skirt.translate(0, RIM_TOP - SKIRT, 0)

  const mesh = new Mesh(merge([rim, skirt, ...fingers(), ...legs()]), material)
  mesh.castShadow = mesh.receiveShadow = true
  frame.add(mesh)
  return frame
}

/** facets of uneven length, stepping in and out, with the corners cut */
function cliffOutline(): Vector2[] {
  const random = createRandom(5)
  const points: Vector2[] = []
  for (let side = 0; side < 4; side++) {
    let along = -RIM_HALF + 13
    let step = 0
    while (along < RIM_HALF - 13) {
      const out = RIM_HALF - 2.4 + (step++ % 2 === 0 ? 2.4 : -2.2) + (random() - 0.5) * 1.8
      const p = new Vector2(along, out)
      points.push(p.rotateAround(new Vector2(), (-side * Math.PI) / 2))
      along += 8 + random() * 13
    }
  }
  return points
}

function squarePath(half: number): Path {
  const r = 2
  const path = new Path()
  path.moveTo(-half + r, -half)
  path.lineTo(half - r, -half).quadraticCurveTo(half, -half, half, -half + r)
  path.lineTo(half, half - r).quadraticCurveTo(half, half, half - r, half)
  path.lineTo(-half + r, half).quadraticCurveTo(-half, half, -half, half - r)
  path.lineTo(-half, -half + r).quadraticCurveTo(-half, -half, -half + r, -half)
  return path
}

/** a flat ring with softened edges, lying on y = 0 */
function plate(outline: Vector2[], thickness: number, hole: Path): BufferGeometry {
  const shape = new Shape(outline)
  shape.holes.push(hole)
  const edge = 0.7
  const geometry = new ExtrudeGeometry(shape, {
    depth: thickness - edge * 2, bevelEnabled: true, bevelThickness: edge, bevelSize: edge, bevelOffset: -edge, bevelSegments: 3,
  })
  geometry.translate(0, 0, edge)
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

function fingers(): BufferGeometry[] {
  const parts: BufferGeometry[] = []
  for (let side = 0; side < 4; side++) {
    const turn = new Matrix4().makeRotationY((side * Math.PI) / 2)
    for (let n = 0; n < GRID; n++) {
      const along = (n + 0.5) * PITCH - HALF_OPENING
      const finger = softBox(PITCH - 1.8, 26.5, 2.2, 0.7)
      finger.translate(along, RIM_TOP - 13.6, HALF_OPENING + 1.9)
      parts.push(finger.applyMatrix4(turn))
      // stiffening ribs behind: none at the corners, two in the middle
      const ribs = [0, 1, 2, 2, 1, 0][n]!
      for (let r = 0; r < ribs; r++) {
        const rib = softBox(1.6, 20, 5, 0.6)
        rib.translate(along + (ribs === 1 ? 0 : (r - 0.5) * 11), RIM_TOP - 13, HALF_OPENING + 5)
        parts.push(rib.applyMatrix4(turn))
      }
    }
  }
  return parts
}

/** an angled foot at each corner, wider at the floor */
function legs(): BufferGeometry[] {
  const height = RIM_TOP - SKIRT + 6
  const corner = new Shape()
  corner.moveTo(0, 0)
  corner.lineTo(-34, 0)
  corner.lineTo(-31, -9)
  corner.lineTo(-12, -11)
  corner.lineTo(-11, -12)
  corner.lineTo(-9, -31)
  corner.lineTo(0, -34)
  corner.closePath()

  const leg = new ExtrudeGeometry(corner, {
    depth: height - 2, bevelEnabled: true, bevelThickness: 1, bevelSize: 1, bevelOffset: -1, bevelSegments: 3, steps: 6,
  })
  leg.translate(0, 0, 1)
  leg.rotateX(-Math.PI / 2)
  const p = leg.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const down = 1 - p.getY(i) / height
    // slim waist, broad foot, and a slight lean outwards
    const width = 0.8 + 0.34 * down ** 2
    p.setX(i, p.getX(i) * width + 108 + down * 9)
    p.setZ(i, p.getZ(i) * width - 108 - down * 9)
  }
  leg.computeVertexNormals()

  return Array.from({ length: 4 }, (_, n) => leg.clone().rotateY((n * Math.PI) / 2))
}
