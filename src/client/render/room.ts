import { Float32BufferAttribute, Group, Mesh, MeshPhysicalMaterial, Vector2 } from 'three'
import armMap from '../assets/wood_table_worn_arm.webp'
import colorMap from '../assets/wood_table_worn_diff.webp'
import normalMap from '../assets/wood_table_worn_nor_gl.webp'
import { softBox } from './geometry.ts'
import { loadMap, sheltered } from './surface.ts'

const WIDTH = 1700
const DEPTH = 1050
const THICKNESS = 34
/** width of the scanned piece of wood, in mm */
const TILE = 620

/** a heavy, well used wooden table with a coat of varnish */
export function createTable(): Group {
  const top = softBox(WIDTH, THICKNESS, DEPTH, 7)
  top.translate(0, -THICKNESS / 2, 0)
  const p = top.getAttribute('position')
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / TILE + 0.31
    uv[i * 2 + 1] = (p.getZ(i) + p.getY(i)) / TILE + 0.18
  }
  top.setAttribute('uv', new Float32BufferAttribute(uv, 2))

  const arm = loadMap(armMap)
  const wood = new MeshPhysicalMaterial({
    map: loadMap(colorMap, true), normalMap: loadMap(normalMap), normalScale: new Vector2(0.55, 0.55),
    roughnessMap: arm, roughness: 0.92, clearcoat: 0.45, clearcoatRoughness: 0.28,
  })
  wood.color.setRGB(1.25, 1.12, 1)
  const table = new Group()
  const mesh = new Mesh(top, sheltered(wood, 'wood'))
  mesh.receiveShadow = true
  // last of the solid things, so nothing is worked out where the toy covers it
  mesh.renderOrder = 1
  table.add(mesh)
  return table
}
