import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4,
  MeshPhysicalMaterial, NormalBlending, Points, Quaternion, ShaderMaterial, Vector3,
} from 'three'
import { BLOCK_HEIGHT } from '../../shared/layout.ts'
import { createRandom } from '../../shared/random.ts'
import type { Cut } from './damage.ts'
import { LAYER } from './pipeline.ts'

// what flies off when the ice is hit: splinters that bounce, slide and stay lying around, and a puff of
// white powder. over the sea it is drops of water instead.

const SPLINTERS = 420
const SHAPES = 3
const GRAVITY = 9810

/** what a splinter lands on: height there, and which block it is, or -1 */
export type Floor = (x: number, z: number) => { height: number; block: number }

export class Splinters {
  readonly group = new Group()
  onTick: (speed: number, x: number) => void = () => {}
  /** in water they float for a moment and melt */
  afloat = false
  private readonly meshes: InstancedMesh[]
  private readonly each = Array.from({ length: SPLINTERS }, () => ({
    live: false, still: false, block: -1, age: 0, melt: 1, height: 0,
    position: new Vector3(), velocity: new Vector3(), rotation: new Quaternion(), axis: new Vector3(1, 0, 0), spin: 0, size: new Vector3(),
  }))
  private next = 0
  private readonly matrix = new Matrix4()
  private readonly turn = new Quaternion()

  constructor() {
    const material = new MeshPhysicalMaterial({
      color: 0xd9eefa, roughness: 0.12, ior: 1.31, transparent: true, opacity: 0.72, clearcoat: 1, clearcoatRoughness: 0.05,
      emissive: 0x9fc6d8, emissiveIntensity: 0.06, flatShading: true, depthWrite: false,
    })
    this.meshes = Array.from({ length: SHAPES }, (_, n) => {
      const mesh = new InstancedMesh(splinterShape(n), material, Math.ceil(SPLINTERS / SHAPES))
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.frustumCulled = false
      mesh.layers.set(LAYER.spray)
      this.group.add(mesh)
      return mesh
    })
    this.clear()
  }

  clear(): void {
    this.each.forEach((piece, i) => {
      piece.live = false
      this.draw(i)
    })
  }

  /** throw out the pieces that a hit cut loose. `centre` and `rotation` are those of the block */
  burst(cuts: Cut[], strength: number, centre: Vector3, rotation: Quaternion, crowd = 1): void {
    for (const cut of cuts) {
      const flake = cut.crushed === 0
      const count = Math.round((flake ? 4 + cut.rx * 0.7 : 9 + 22 * strength) * crowd)
      for (let n = 0; n < count; n++) {
        const piece = this.take()
        piece.position.set(cut.x + spread(cut.rx * 0.7), BLOCK_HEIGHT / 2 + 0.6, cut.z + spread(cut.rz * 0.7)).applyQuaternion(rotation).add(centre)
        const out = new Vector3(piece.position.x - centre.x - cut.x * 0.6, 0, piece.position.z - centre.z - cut.z * 0.6).normalize()
        const speed = (120 + 700 * strength * Math.random()) * (flake ? 0.5 : 1)
        piece.velocity.copy(out).multiplyScalar(speed).add(new Vector3(spread(90), 260 + 900 * strength * Math.random(), spread(90)))
        // one flake is as big as the hole it leaves, the rest is grit
        const size = flake && n === 0 ? cut.rx * 0.6 : 0.45 + 1.9 * Math.random() ** 2.4 * (0.7 + strength)
        this.shape(piece, size)
      }
    }
  }

  /** a few bits from a block that lands hard */
  scatter(at: Vector3, count: number, speed: number): void {
    for (let n = 0; n < count; n++) {
      const piece = this.take()
      const angle = Math.random() * Math.PI * 2
      piece.position.copy(at).add(new Vector3(Math.cos(angle) * 14, -8 + Math.random() * 12, Math.sin(angle) * 14))
      piece.velocity.set(Math.cos(angle) * speed * Math.random(), speed * (0.4 + Math.random() * 0.7), Math.sin(angle) * speed * Math.random())
      this.shape(piece, 0.35 + 1.3 * Math.random() ** 2)
    }
  }

  /** a hit makes everything lying on that block jump */
  jolt(block: number, strength: number): void {
    for (const piece of this.each) {
      if (!piece.live || !piece.still || piece.block !== block) continue
      piece.still = false
      piece.velocity.set(spread(120 * strength), (60 + 260 * Math.random()) * strength + 20, spread(120 * strength))
      piece.spin = spread(20)
    }
  }

  /** time in seconds */
  update(dt: number, floor: Floor): void {
    for (let i = 0; i < SPLINTERS; i++) {
      const piece = this.each[i]!
      if (!piece.live) continue
      piece.age += dt
      if (piece.melt < 1 && (piece.melt -= dt * 0.35) <= 0) piece.live = false
      if (piece.still) {
        const below = floor(piece.position.x, piece.position.z)
        if (below.block !== piece.block) piece.still = false
        else if (Math.abs(below.height - piece.height) > 0.05) {
          piece.position.y += below.height - piece.height
          piece.height = below.height
        } else if (piece.melt === 1) continue
        this.draw(i)
        continue
      }
      this.fly(piece, dt, floor)
      this.draw(i)
    }
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true
  }

  private fly(piece: (typeof this.each)[number], dt: number, floor: Floor): void {
    const { position: p, velocity: v } = piece
    const before = p.y
    v.y -= GRAVITY * dt
    p.addScaledVector(v, dt)
    this.turn.setFromAxisAngle(piece.axis, piece.spin * dt)
    piece.rotation.premultiply(this.turn)
    const below = floor(p.x, p.z)
    const rest = below.height + Math.min(piece.size.x, piece.size.y, piece.size.z) * 0.6
    if (p.y > rest || v.y > 0) return
    // it came in from the side, under the ice: let it fall on. a slow frame may well carry one deep below in a single step
    if (before < rest - 3) return
    const speed = -v.y
    p.y = rest
    if (this.afloat && below.block < 0 && below.height < 1) {
      v.set(v.x * 0.1, 0, v.z * 0.1)
      piece.still = true
      piece.melt = 0.999
    } else if (speed < 95) {
      v.set(v.x * 0.8, 0, v.z * 0.8)
      piece.spin *= 0.6
      if (Math.hypot(v.x, v.z) < 24) piece.still = true
      else return
    } else {
      if (piece.size.x > 0.8 && speed > 260) this.onTick(speed, p.x)
      v.set(v.x * 0.72 + spread(speed * 0.12), speed * (0.22 + Math.random() * 0.22), v.z * 0.72 + spread(speed * 0.12))
      piece.spin = spread(26)
      return
    }
    piece.block = below.block
    piece.height = below.height
  }

  private take(): (typeof this.each)[number] {
    const piece = this.each[this.next]!
    this.next = (this.next + 1) % SPLINTERS
    piece.live = true
    piece.still = false
    piece.block = -1
    piece.age = 0
    piece.melt = 1
    return piece
  }

  private shape(piece: (typeof this.each)[number], size: number): void {
    piece.size.set(size * (0.7 + Math.random() * 0.8), size * (0.3 + Math.random() * 0.45), size * (0.7 + Math.random() * 0.8))
    piece.axis.set(spread(1), spread(1), spread(1)).normalize()
    piece.spin = spread(45)
    piece.rotation.setFromAxisAngle(piece.axis, Math.random() * 6)
  }

  private draw(i: number): void {
    const piece = this.each[i]!
    if (piece.live) this.matrix.compose(piece.position, piece.rotation, SCALE.copy(piece.size).multiplyScalar(Math.sqrt(piece.melt)))
    else this.matrix.makeScale(0, 0, 0)
    this.meshes[i % SHAPES]!.setMatrixAt(Math.floor(i / SHAPES), this.matrix)
  }
}

const SCALE = new Vector3()
/** a random number, as far below zero as above it */
export const spread = (size: number): number => (Math.random() * 2 - 1) * size

/** a rough crystal: a ball with its corners pushed in and out */
function splinterShape(seed: number): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, 0)
  const random = createRandom(900 + seed)
  const p = geometry.getAttribute('position')
  const moved = new Map<string, number>()
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join()
    if (!moved.has(key)) moved.set(key, 0.5 + random() * 0.85)
    const k = moved.get(key)!
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k)
  }
  geometry.computeVertexNormals()
  return geometry
}

const GRAINS = 700

/** small soft dots: ice powder, drops of water, falling snow */
export class Powder {
  readonly points: Points
  private readonly position = new Float32Array(GRAINS * 3)
  /** size in mm, and how solid it looks */
  private readonly look = new Float32Array(GRAINS * 2)
  private readonly velocity = new Float32Array(GRAINS * 3)
  private readonly life = new Float32Array(GRAINS)
  private readonly span = new Float32Array(GRAINS)
  private readonly heavy = new Uint8Array(GRAINS)
  private readonly size = new Float32Array(GRAINS)
  private readonly solid = new Float32Array(GRAINS)
  private next = 0
  private readonly material: ShaderMaterial

  constructor() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(this.position, 3).setUsage(DynamicDrawUsage))
    geometry.setAttribute('look', new BufferAttribute(this.look, 2).setUsage(DynamicDrawUsage))
    this.material = new ShaderMaterial({
      uniforms: { light: { value: new Color(1, 1, 1) }, pixels: { value: 800 } },
      vertexShader: `
        attribute vec2 look;
        uniform float pixels;
        varying float vSolid;
        void main() {
          vec4 seen = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * seen;
          float size = look.x * projectionMatrix[1][1] * pixels * 0.5 / -seen.z;
          // smaller than a pixel: keep one pixel and fade it instead
          vSolid = look.y * min(1.0, size);
          gl_PointSize = clamp(size, 1.0, 160.0);
        }`,
      fragmentShader: `
        uniform vec3 light;
        varying float vSolid;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.0, r) * vSolid;
          if (a < 0.004) discard;
          gl_FragColor = vec4(light, a);
        }`,
      transparent: true, depthWrite: false, blending: NormalBlending,
    })
    this.points = new Points(geometry, this.material)
    this.points.frustumCulled = false
    this.points.layers.set(LAYER.spray)
  }

  setLight(color: Color, pixels: number): void {
    this.material.uniforms.light!.value.copy(color)
    this.material.uniforms.pixels!.value = pixels
  }

  /** a puff of ice dust, with fine grit in it */
  puff(at: Vector3, strength: number): void {
    const count = 20 + Math.round(46 * strength)
    for (let n = 0; n < count; n++) {
      const angle = Math.random() * Math.PI * 2
      const fast = (60 + 420 * strength) * Math.random()
      const cloud = n % 3 === 0
      this.add(
        at.x + spread(3), at.y + Math.random() * 2, at.z + spread(3),
        Math.cos(angle) * fast, (40 + 330 * strength * Math.random()) * (cloud ? 0.5 : 1.2), Math.sin(angle) * fast,
        cloud ? 8 + 15 * strength * Math.random() : 0.5 + Math.random() * 1.1, cloud ? 0.1 + 0.16 * strength : 0.9,
        cloud ? 0.5 + Math.random() * 0.7 : 0.25 + Math.random() * 0.4, !cloud,
      )
    }
  }

  /** water thrown up in a crown */
  splash(x: number, z: number, strength: number, wide: number): void {
    const count = Math.round(60 + 90 * strength)
    for (let n = 0; n < count; n++) {
      const angle = Math.random() * Math.PI * 2
      const out = 0.35 + Math.random() * 0.65
      this.add(
        x + Math.cos(angle) * wide, 1, z + Math.sin(angle) * wide,
        Math.cos(angle) * 420 * strength * out, (500 + 1150 * strength * Math.random()) * out, Math.sin(angle) * 420 * strength * out,
        0.9 + Math.random() * 2.2, 0.75, 0.35 + Math.random() * 0.5, true,
      )
    }
    for (let n = 0; n < 14; n++) {
      this.add(x + spread(wide), 3, z + spread(wide), spread(70), 90 + Math.random() * 190, spread(70), 8 + Math.random() * 13, 0.07, 0.5, false)
    }
  }

  update(dt: number): void {
    for (let i = 0; i < GRAINS; i++) {
      if (this.life[i]! <= 0) continue
      this.life[i]! -= dt
      const o = i * 3
      const t = Math.max(0, this.life[i]! / this.span[i]!)
      const drag = this.heavy[i] ? 1 - dt * 1.6 : 1 - Math.min(0.9, dt * 7)
      this.velocity[o]! *= drag
      this.velocity[o + 2]! *= drag
      this.velocity[o + 1] = this.velocity[o + 1]! * drag - (this.heavy[i] ? GRAVITY * 0.55 : 25) * dt
      for (let k = 0; k < 3; k++) this.position[o + k]! += this.velocity[o + k]! * dt
      this.look[i * 2] = this.size[i]! * (this.heavy[i] ? 1 : 2.1 - t * 1.1)
      this.look[i * 2 + 1] = this.solid[i]! * (this.heavy[i] ? Math.min(1, t * 3) : t * t)
    }
    this.points.geometry.getAttribute('position').needsUpdate = true
    this.points.geometry.getAttribute('look').needsUpdate = true
  }

  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, solid: number, span: number, heavy: boolean): void {
    const i = this.next
    this.next = (i + 1) % GRAINS
    this.position.set([x, y, z], i * 3)
    this.velocity.set([vx, vy, vz], i * 3)
    this.life[i] = this.span[i] = span
    this.size[i] = size
    this.solid[i] = solid
    this.heavy[i] = heavy ? 1 : 0
  }
}

/** a light snowfall that drifts past the camera. it loops, so it costs nothing to keep going */
export function createSnowfall(time: { value: number }): Points {
  const count = 420
  const random = createRandom(31)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from({ length: count * 3 }, random), 3))
  const material = new ShaderMaterial({
    uniforms: { time, pixels: { value: 800 } },
    vertexShader: `
      uniform float time;
      varying float vSolid;
      void main() {
        const vec3 room = vec3(1100.0, 620.0, 1100.0);
        vec3 p = position;
        p.y = fract(p.y - time * (0.045 + position.x * 0.03));
        p.x = fract(p.x + time * 0.03 + sin(time * 0.7 + position.z * 40.0) * 0.012);
        p.z = fract(p.z + time * 0.012 + cos(time * 0.6 + position.x * 40.0) * 0.012);
        vec4 seen = viewMatrix * vec4((p - vec3(0.5, 0.0, 0.5)) * room, 1.0);
        gl_Position = projectionMatrix * seen;
        float near = smoothstep(120.0, 260.0, -seen.z);
        gl_PointSize = clamp(2.6 * 900.0 / -seen.z, 1.2, 7.0);
        vSolid = near * 0.5 * smoothstep(0.0, 0.06, p.y) * smoothstep(1.0, 0.85, p.y);
      }`,
    fragmentShader: `
      varying float vSolid;
      void main() {
        float a = smoothstep(1.0, 0.2, length(gl_PointCoord - 0.5) * 2.0) * vSolid;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(1.25, 1.3, 1.4), a);
      }`,
    transparent: true, depthWrite: false,
  })
  const points = new Points(geometry, material)
  points.frustumCulled = false
  points.layers.set(LAYER.spray)
  return points
}
