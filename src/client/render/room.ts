import { Float32BufferAttribute, Group, Mesh, MeshPhysicalMaterial, Vector2 } from 'three'
import armMap from '../assets/wood_table_worn_arm.webp'
import colorMap from '../assets/wood_table_worn_diff.webp'
import normalMap from '../assets/wood_table_worn_nor_gl.webp'
import smallArmMap from '../assets/wood_table_worn_arm_small.webp'
import smallColorMap from '../assets/wood_table_worn_diff_small.webp'
import smallNormalMap from '../assets/wood_table_worn_nor_gl_small.webp'
import { softBox } from './geometry.ts'
import { onPhone } from './quality.ts'
import { loadMap, sheltered } from './surface.ts'

const WIDTH = 1700
const DEPTH = 1050
const THICKNESS = 34
/** width of the scanned piece of wood, in mm */
const TILE = 620

interface Finish {
  /** what the wood is multiplied with */
  tint: [number, number, number]
  varnish: number
  /** how rough the varnish is: near 0 it looks wet */
  wet: number
}

const WELL_USED: Finish = { tint: [1.25, 1.12, 1], varnish: 0.45, wet: 0.28 }

/** a heavy wooden table, or with another finish the counter of a bar */
export function createTable(finish = WELL_USED): Group {
  const top = softBox(WIDTH, THICKNESS, DEPTH, 7)
  top.translate(0, -THICKNESS / 2, 0)
  const p = top.getAttribute('position')
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / TILE + 0.31
    uv[i * 2 + 1] = (p.getZ(i) + p.getY(i)) / TILE + 0.18
  }
  top.setAttribute('uv', new Float32BufferAttribute(uv, 2))

  const [color, normal, arm] = onPhone() ? [smallColorMap, smallNormalMap, smallArmMap] : [colorMap, normalMap, armMap]
  const wood = new MeshPhysicalMaterial({
    map: loadMap(color, true), normalMap: loadMap(normal), normalScale: new Vector2(0.55, 0.55),
    roughnessMap: loadMap(arm), roughness: 0.92, clearcoat: finish.varnish, clearcoatRoughness: finish.wet,
  })
  wood.color.setRGB(...finish.tint)
  const table = new Group()
  const mesh = new Mesh(top, sheltered(wood, 'wood'))
  mesh.receiveShadow = true
  // last of the solid things, so nothing is worked out where the toy covers it
  mesh.renderOrder = 1
  table.add(mesh)
  return table
}
