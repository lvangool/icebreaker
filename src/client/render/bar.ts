import {
  AdditiveBlending, BoxGeometry, CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, PointLight, TubeGeometry, Vector2, Vector3,
} from 'three'
import { createToyFrame } from './frame.ts'
import { solidBlock } from './geometry.ts'
import { createTable } from './room.ts'
import { sheltered } from './surface.ts'

// the bar after closing time: a wet, dark counter, a brass frame, somebody's whisky and a neon penguin.
// each player looks from their own side, so everything that stands around is there twice.

const PINK = [1, 0.12, 0.42] as const
const BLUE = [0.1, 0.62, 1] as const
/** far brighter than white, so the lens makes it glow */
const NEON_GLOW = 5.5

export function createBar(): Group {
  const bar = new Group()
  const brass = new MeshPhysicalMaterial({ color: 0xe3bd74, metalness: 1, roughness: 0.34 })
  bar.add(createTable({ tint: [0.36, 0.2, 0.13], varnish: 1, wet: 0.1 }), createToyFrame(sheltered(brass, 'brass')))
  for (const turn of [0, Math.PI]) {
    const side = new Group()
    side.rotation.y = turn
    side.add(at(createNeon(), -178, -212, 0.24), at(createTumbler(), 196, -168, 0), at(createBottle(), 262, -285, 0.5))
    bar.add(side)
  }
  // lights only reach what is in their own layer
  bar.traverse((thing) => {
    if (thing instanceof PointLight) thing.layers.enableAll()
  })
  return bar
}

function at(thing: Group, x: number, z: number, turn: number): Group {
  thing.position.set(x, 0, z)
  thing.rotation.y = turn
  return thing
}

/** a penguin in glass tubes, on a small black foot */
function createNeon(): Group {
  const neon = new Group()
  const tube = (points: Array<[number, number]>, color: readonly [number, number, number], closed = false): void => {
    const curve = new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0)), closed, 'catmullrom', 0.6)
    const glow = new MeshBasicMaterial({ toneMapped: false })
    glow.color.setRGB(color[0] * NEON_GLOW, color[1] * NEON_GLOW, color[2] * NEON_GLOW)
    neon.add(new Mesh(new TubeGeometry(curve, points.length * 10, 1.35, 8, closed), glow))
  }
  // ① the body → ② its belly → ③ the beak → ④ a bow tie
  tube([[0, 108], [-11, 103], [-13, 90], [-20, 72], [-31, 46], [-22, 50], [-22, 28], [-13, 16], [13, 16], [22, 28], [22, 50], [31, 46], [20, 72], [13, 90], [11, 103]], BLUE, true)
  tube([[-9, 68], [-14, 46], [-10, 27], [0, 22], [10, 27], [14, 46], [9, 68]], BLUE)
  tube([[11, 98], [22, 95], [11, 92]], PINK)
  tube([[0, 79], [-10, 85], [-10, 73], [0, 79], [10, 85], [10, 73], [0, 79]], PINK)

  const black = new MeshPhysicalMaterial({ color: 0x0b0b0d, roughness: 0.35 })
  const foot = new Mesh(new BoxGeometry(58, 7, 20), black)
  foot.position.y = 3.5
  foot.castShadow = foot.receiveShadow = true
  neon.add(foot)
  for (const x of [-9, 9]) {
    const stem = new Mesh(new CylinderGeometry(0.9, 0.9, 11, 8), black)
    stem.position.set(x, 11, 0)
    neon.add(stem)
  }
  const light = new PointLight(0xff5a9e, 9000, 520, 2)
  light.position.set(0, 66, 24)
  neon.add(light)
  return neon
}

/** clear glass has no colour of its own: it only adds what it reflects to what is behind it */
const clear = (): MeshPhysicalMaterial => new MeshPhysicalMaterial({
  color: 0x000000, blending: AdditiveBlending, transparent: true, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, ior: 1.6, side: DoubleSide, depthWrite: false,
})

const turned = (outline: Array<[number, number]>): LatheGeometry => new LatheGeometry(outline.map(([x, y]) => new Vector2(x, y)), 40)

/** a heavy whisky glass, half full, with one cube left */
function createTumbler(): Group {
  const tumbler = new Group()
  const whisky = new Mesh(new CylinderGeometry(33.5, 31.5, 30, 40), new MeshPhysicalMaterial({
    color: 0xb4560c, transparent: true, opacity: 0.82, roughness: 0.03, clearcoat: 1, emissive: 0x4a1c02, depthWrite: false,
  }))
  whisky.position.y = 25
  const cube = new Mesh(solidBlock(12, 23, 4, 3), clear())
  cube.position.set(7, 36, -5)
  cube.rotation.set(0.28, 0.5, 0.2)
  const glass = new Mesh(turned([[0, 9], [31, 9], [33.5, 13], [36.5, 88], [38, 89.5], [39.5, 88], [36, 4], [33, 0.6], [0, 0.6]]), clear())
  whisky.renderOrder = 2
  cube.renderOrder = 3
  glass.renderOrder = 4
  glass.castShadow = true
  tumbler.add(whisky, cube, glass)
  return tumbler
}

/** the bottle it came from */
function createBottle(): Group {
  const bottle = new Group()
  const glass = new Mesh(
    turned([[0, 1], [33, 1], [37, 6], [37, 150], [33, 168], [15, 190], [13, 236], [15, 238], [15, 246], [0, 246]]),
    new MeshPhysicalMaterial({ color: 0x241003, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03 }),
  )
  const label = new Mesh(new CylinderGeometry(37.5, 37.5, 62, 40, 1, true, -1.3, 2.6), new MeshPhysicalMaterial({ color: 0xd9c8a0, roughness: 0.8 }))
  label.position.y = 84
  const cork = new Mesh(new CapsuleGeometry(10, 9, 6, 20), new MeshPhysicalMaterial({ color: 0x14100d, roughness: 0.5 }))
  cork.position.y = 250
  glass.castShadow = glass.receiveShadow = label.receiveShadow = true
  bottle.add(glass, label, cork)
  return bottle
}
