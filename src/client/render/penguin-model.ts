import {
  Bone, BoxGeometry, Color, ConeGeometry, Group, Mesh, MeshPhysicalMaterial, Skeleton, SkinnedMesh, SphereGeometry, TorusGeometry,
  Vector3,
} from 'three'
import modelUrl from '../assets/penguin.bin?url'
import { loadMesh } from './mesh-file.ts'
import { LAYER } from './pipeline.ts'
import { sheltered } from './surface.ts'

// a gentoo penguin. the shape comes from tools/make-penguin.ts. its colours and every feather are worked out
// in the shader from where a point sits on the bird at rest, so they stay sharp however close you look.

export type BoneName =
  | 'hips' | 'chest' | 'neck' | 'head' | 'beak' | 'wingL' | 'tipL' | 'wingR' | 'tipR' | 'tail' | 'footL' | 'footR'

export interface PenguinModel {
  group: Group
  bones: Record<BoneName, Bone>
  /** where each bone sits when nothing moves */
  rest: Record<BoneName, Vector3>
  setEyes(state: { closed: number; x: number; y: number }): void
  setShells(count: number): void
  setWet(amount: number): void
  /** the bow tie of a long night out */
  setTie(worn: boolean): void
}

const MOST_SHELLS = 10
/** length of the downy fringe, in mm */
const DOWN = 0.75

const PLUMAGE = /* glsl */ `
  varying vec3 vRest;
  varying float vPart;
  uniform float uWet;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float soft(vec3 p) { return texture(uNoise, p).r; }

  /**
   * overlapping feathers in rows like roof tiles. returns the slope of the surface in x and y, how close this is to
   * the tip in z, and a number for this feather in w
   */
  vec4 feathers(vec2 p, vec2 size) {
    vec4 best = vec4(0.0, 0.0, 0.0, 0.5);
    float top = -1.0;
    for (int row = 0; row < 2; row++) {
      float line = floor(p.y / size.y) + float(row);
      float shift = mod(line, 2.0) * 0.5;
      float column = floor(p.x / size.x + shift);
      float id = hash(vec2(column, line));
      vec2 q = vec2(fract(p.x / size.x + shift) - 0.5, p.y / size.y - line + 1.0 + (id - 0.5) * 0.24);
      // a feather hangs down from its root at q.y = 1.6 to a round tip near 0
      float edge = length(vec2(q.x * 1.5, min(q.y - 0.55, 0.0) * 1.35));
      if (edge > 0.76 || q.y < -0.1) continue;
      float height = 1.0 - q.y * 0.5 - q.x * q.x;
      if (height < top) continue;
      top = height;
      float barbs = sin((q.x * 9.0 + (q.y * 5.0) * sign(q.x)) * 3.14159) * 0.5;
      best = vec4(q.x * 1.5 + barbs * 0.35, 0.3 + smoothstep(0.55, 0.76, edge) * 1.1, smoothstep(0.45, 0.76, edge), id);
    }
    return best;
  }

  struct Coat { vec3 color; float roughness; float gloss; vec2 slope; float down; };

  const vec3 BLACK = vec3(0.0135, 0.0145, 0.0185);
  const vec3 WHITE = vec3(0.86, 0.875, 0.88);
  const vec3 ORANGE = vec3(0.82, 0.17, 0.028);

  Coat plumage(vec3 p) {
    Coat coat;
    coat.down = 1.0;
    float ragged = (soft(p * 0.031) - 0.5) * 2.0 + (texture(uNoise, p * 0.16).g - 0.5) * 1.1;

    if (vPart > 2.5 && vPart < 4.5) {
      // beak: orange sides, a dark ridge and a dark tip, polished like horn
      float ridge = vPart < 3.5 ? smoothstep(0.35, 1.5, p.y - mix(64.4, 61.5, (p.z - 7.0) / 13.0) - 0.35 * abs(p.x)) : 0.0;
      float tip = smoothstep(16.6, 19.0, p.z);
      vec3 horn = mix(ORANGE * vec3(1.0, 0.9, 0.9), vec3(0.03, 0.024, 0.022), max(ridge, tip * 0.85));
      coat.color = horn * (0.85 + 0.3 * soft(p * vec3(0.12, 0.12, 0.03)));
      coat.roughness = 0.3; coat.gloss = 0.5; coat.down = 0.0;
      coat.slope = (texture(uNoise, p * vec3(0.3, 0.3, 0.05)).rg - 0.5) * 0.25;
      return coat;
    }
    if (vPart > 4.5) {
      // feet: leathery orange-pink with fine scales and dark claws
      vec2 q = p.xz * vec2(1.7, 1.25);
      float scale = length(fract(q + vec2(floor(q.y) * 0.5, 0.0)) - 0.5);
      float claw = smoothstep(12.0, 12.7, length(vec2(abs(p.x) - 6.2, p.z - 0.4)));
      vec3 skin = mix(vec3(0.72, 0.235, 0.075), vec3(0.6, 0.27, 0.17), soft(p * 0.07));
      skin *= mix(1.0, 0.72, smoothstep(0.3, 0.62, scale));
      coat.color = mix(skin, vec3(0.02, 0.016, 0.014), claw);
      coat.roughness = mix(0.52, 0.3, claw); coat.gloss = 0.15;
      coat.slope = (fract(q) - 0.5) * smoothstep(0.2, 0.6, scale) * 0.7 * (1.0 - claw);
      // feathers run down over the ankle
      coat.down = smoothstep(4.6, 6.2, p.y);
      coat.color = mix(coat.color, WHITE * 0.92, coat.down);
      return coat;
    }

    float round_ = atan(p.x, p.z);
    vec2 sheet;
    vec2 size = vec2(1.15, 1.5);
    float dark;
    if (vPart > 1.5) {
      dark = 1.0;
      sheet = vec2(p.x, p.z * 0.9) * 1.2;
      size = vec2(1.4, 4.4);
    } else if (vPart > 0.5) {
      // flipper: black outside with a white hem behind, pale inside
      vec3 across = normalize(vec3(sign(p.x) * 0.79, 0.61, 0.0));
      vec2 along = vec2(p.z, dot(vec3(abs(p.x), p.y, 0.0) - vec3(9.6, 47.4, 0.0), vec3(0.61, -0.79, 0.0)));
      float t = clamp(along.y / 32.6, 0.0, 1.0);
      float outside = smoothstep(-0.12, 0.12, dot(normalize(vRestNormal), across) + ragged * 0.05);
      float hem = smoothstep(-0.6, 0.6, p.z + 4.6 + t * 1.4 - sin(t * 3.14) * 0.4 + ragged * 0.25);
      float inside = smoothstep(0.7, 0.98, t + ragged * 0.05) + smoothstep(3.4, 4.0, p.z + t * 2.6) * 0.8;
      dark = mix(clamp(inside, 0.0, 1.0), hem, outside);
      dark = max(dark, smoothstep(1.2, 2.2, p.z + t * 1.6 + ragged * 0.2) * (1.0 - smoothstep(0.8, 1.0, t)));
      dark = max(dark, 1.0 - smoothstep(0.02, 0.16, t + ragged * 0.04) - (1.0 - outside));
      sheet = vec2(along.x, along.y) * 1.25;
      size = vec2(0.95, 1.1);
    } else {
      // body: black back and head, white front, with a sharp but feathery border
      float height = p.y;
      float front = mix(1.42, 1.62, smoothstep(30.0, 8.0, height));
      front = mix(front, 1.12, smoothstep(36.0, 47.0, height));
      front = mix(front, 0.0, smoothstep(47.5, 52.6, height));
      float border = abs(round_) - front;
      dark = smoothstep(-0.035, 0.035, border + ragged * 0.034);
      dark = max(dark, smoothstep(51.0, 52.4, height + ragged * 0.7));
      // the white cap that runs from eye to eye over the crown
      vec2 q = vec2(p.z - mix(5.0, 0.4, smoothstep(65.0, 70.6, p.y)), p.y - 66.6);
      float cap = smoothstep(0.0, 1.1, mix(2.5, 1.55, smoothstep(65.5, 70.0, p.y)) - abs(q.x) + ragged * 0.5) * smoothstep(-0.9, 0.7, q.y + ragged * 0.35);
      float eye = length(vec2(p.z - 6.0, p.y - 65.7));
      cap = max(cap, smoothstep(2.1, 1.7, eye) * smoothstep(-1.3, 0.4, p.y - 65.2));
      // and the odd white fleck behind it
      cap = max(cap, step(0.93, hash(floor(p.yz * 1.3))) * smoothstep(5.5, 2.0, length(vec2(p.z - 1.0, p.y - 66.0))) * 0.8);
      dark *= 1.0 - cap;
      float girth = mix(9.0, 14.0, smoothstep(60.0, 30.0, height));
      sheet = vec2(round_ * girth, p.y);
      size = mix(vec2(1.25, 1.65), vec2(0.62, 0.72), smoothstep(46.0, 58.0, height));
    }

    vec4 f = feathers(sheet, size);
    coat.slope = vec2(f.x * 0.3, -f.y * 0.34) * (1.0 - 0.6 * uWet) * mix(0.5, 1.0, dark);
    // each dark feather has a slightly paler, bluish tip, and the back browns a little with wear
    vec3 black = BLACK * (0.75 + 0.6 * f.w) + vec3(0.012, 0.015, 0.021) * f.z;
    black = mix(black, vec3(0.03, 0.022, 0.017), 0.35 * smoothstep(0.45, 0.75, soft(p * 0.02 + 0.4)));
    vec3 white = WHITE * (0.9 + 0.12 * f.w) * mix(1.0, 0.9, f.z);
    white *= mix(vec3(1.0), vec3(1.0, 0.965, 0.91), 0.5 * soft(p * 0.018 + 0.7));
    if (vPart > 0.5 && vPart < 1.5) white *= vec3(1.0, 0.9, 0.86);
    coat.color = mix(white, black, dark);
    coat.color *= mix(1.0, 0.72, uWet);
    coat.roughness = mix(mix(0.72, 0.46, dark), 0.24, uWet);
    coat.gloss = mix(dark * 0.3, 0.75, uWet);
    return coat;
  }
`

export async function loadPenguin(): Promise<PenguinModel> {
  const { geometry, header } = await loadMesh(modelUrl)
  const plan = header.bones ?? []

  const list = plan.map(({ name }) => {
    const bone = new Bone()
    bone.name = name
    return bone
  })
  plan.forEach(({ parent, at: [x, y, z] }, i) => {
    const from = parent < 0 ? [0, 0, 0] : plan[parent]!.at
    list[i]!.position.set(x - from[0]!, y - from[1]!, z - from[2]!)
    if (parent >= 0) list[parent]!.add(list[i]!)
  })
  const bones = Object.fromEntries(list.map((bone) => [bone.name, bone])) as Record<BoneName, Bone>
  const rest = Object.fromEntries(list.map((bone) => [bone.name, bone.position.clone()])) as Record<BoneName, Vector3>
  const skeleton = new Skeleton(list)

  const group = new Group()
  group.add(bones.hips)
  group.updateMatrixWorld(true)
  skeleton.calculateInverses()

  const wet = { value: 0 }
  const layer = (shell: number): SkinnedMesh => {
    const mesh = new SkinnedMesh(geometry, coat(shell, wet))
    mesh.bind(skeleton, mesh.matrixWorld)
    mesh.frustumCulled = false
    mesh.layers.set(LAYER.solid)
    return mesh
  }
  const skin = layer(0)
  skin.castShadow = skin.receiveShadow = true
  const shells = Array.from({ length: MOST_SHELLS }, (_, n) => layer((n + 1) / MOST_SHELLS))
  group.add(skin, ...shells)

  const eyes = [1, -1].map((side) => createEye(side))
  for (const eye of eyes) bones.head.add(eye.group)
  const tie = createTie()
  bones.neck.add(tie)

  return {
    group, bones, rest,
    setEyes: (state) => eyes.forEach((eye) => eye.set(state)),
    setShells: (wanted) => shells.forEach((shell, n) => {
      // spread the few that are left over the whole length of the fringe
      shell.visible = Math.floor(((n + 1) * wanted) / MOST_SHELLS) > Math.floor((n * wanted) / MOST_SHELLS)
    }),
    setWet: (amount) => (wet.value = amount),
    setTie: (worn) => (tie.visible = worn),
  }
}

/** a red bow tie that came loose hours ago: crooked, with one end hanging down */
function createTie(): Group {
  const tie = new Group()
  const satin = new MeshPhysicalMaterial({ color: 0x8c0f22, roughness: 0.42, sheen: 0.6, sheenRoughness: 0.4, sheenColor: new Color(1, 0.4, 0.45) })
  const add = (mesh: Mesh): Mesh => {
    mesh.castShadow = mesh.receiveShadow = true
    tie.add(mesh)
    return mesh
  }
  const band = add(new Mesh(new TorusGeometry(8.6, 0.55, 8, 40), satin))
  band.rotation.x = Math.PI / 2 + 0.2
  band.position.set(0, 0.4, 0.3)
  const bow = new Group()
  bow.position.set(0.8, -1.4, 9.2)
  bow.rotation.set(-0.1, 0, -0.24)
  for (const side of [-1, 1]) {
    const loop = new Mesh(new ConeGeometry(2.5, 5.4, 14), satin)
    loop.rotation.z = side * (Math.PI / 2)
    loop.scale.z = 0.42
    loop.position.x = side * 2.9
    loop.castShadow = true
    bow.add(loop)
  }
  const knot = new Mesh(new SphereGeometry(1.25, 16, 12), satin)
  knot.scale.z = 0.8
  const end = new Mesh(new BoxGeometry(2, 7.5, 0.35), satin)
  end.position.set(-1.1, -4, -0.1)
  end.rotation.z = -0.16
  bow.add(knot, end)
  tie.add(bow)
  tie.visible = false
  return tie
}

/** the skin itself for shell 0, and above it thin layers with holes that together look like down */
function coat(shell: number, wet: { value: number }): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({
    roughness: 0.6, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new Color(0.5, 0.56, 0.68), clearcoat: 0, specularIntensity: 0.7,
  })
  const height = { value: shell }
  return sheltered(material, shell === 0 ? 'penguin' : 'penguin-down', (shader) => {
    shader.uniforms.uWet = wet
    shader.uniforms.uShell = height
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float part;
        uniform float uShell;
        uniform float uWet;
        varying vec3 vRest; varying vec3 vRestNormal; varying float vPart;`)
      .replace('#include <begin_vertex>', `
        vRest = position; vRestNormal = normal; vPart = part;
        // down leans towards the tail, and lies flat when it is wet
        vec3 lean = normalize(normal + vec3(0.0, -0.75, 0.0));
        float grows = part < 1.5 ? (part < 0.5 ? 1.0 : 0.35) : 0.0;
        // short around the eyes
        grows *= smoothstep(1.2, 3.4, length(vec3(abs(position.x) - 5.2, position.y - 65.5, position.z - 5.9)));
        vec3 transformed = position + mix(normal, lean, uShell) * uShell * ${DOWN.toFixed(2)} * grows * (1.0 - 0.7 * uWet);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>
        uniform float uShell;
        varying vec3 vRestNormal;
        ${PLUMAGE}`)
      .replace('#include <map_fragment>', `
        ${shell > 0 ? /* glsl */ `
          if (vPart > 1.5) discard;
          {
            // strands: each keeps its place through all layers and thins out towards the tip
            vec3 strand = vRest * 0.42 + vRestNormal * 0.0;
            float hair = texture(uNoise, strand).g * 0.65 + texture(uNoise, strand * 1.9).g * 0.35;
            if (hair < 0.42 + uShell * 0.24) discard;
          }` : ''}
        Coat coat = plumage(vRest);
        diffuseColor.rgb = coat.color * ${shell > 0 ? '(0.86 + 0.3 * uShell)' : '1.0'};`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = coat.roughness;')
      .replace('#include <normal_fragment_maps>', `
        {
          // two directions along the surface: around the bird, and down it
          vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
          vec3 r0 = dFdx(vRest), r1 = dFdy(vRest);
          vec3 a = cross(q1, normal), b = cross(normal, q0);
          vec3 down = a * -r0.y + b * -r1.y;
          float size = length(down);
          vec3 fall = size > 1e-6 ? down / size : vec3(0.0, -1.0, 0.0);
          vec3 side = normalize(cross(fall, normal));
          // fade the pattern out before it gets finer than the pixels
          float fine = clamp(1.6 - length(fwidth(vRest)) * 2.2, 0.0, 1.0);
          normal = normalize(normal + (side * coat.slope.x + fall * coat.slope.y) * fine);
        }`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_SHEEN
          material.sheenColor *= coat.down * (1.0 - uWet);
        #endif`)
  })
}

function createEye(side: number): { group: Group; set(state: { closed: number; x: number; y: number }): void } {
  const group = new Group()
  // the head bone sits at (0, 61, 0.4) at rest
  group.position.set(side * 4.72, 4.5, 5.35)
  group.rotation.y = side * 1.08

  const ball = new Mesh(new SphereGeometry(1.5, 28, 20), new MeshPhysicalMaterial({ roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 }))
  const gaze = { value: new Vector3(0, 0, 1) }
  ball.material.onBeforeCompile = (shader) => {
    shader.uniforms.uGaze = gaze
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = normalize(position);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBall;\nuniform vec3 uGaze;')
      .replace('#include <map_fragment>', `
        float off = acos(clamp(dot(normalize(vBall), normalize(uGaze)), -1.0, 1.0));
        float spokes = 0.8 + 0.2 * sin(atan(vBall.y, vBall.x) * 23.0);
        vec3 iris = mix(vec3(0.19, 0.075, 0.03), vec3(0.075, 0.028, 0.014), smoothstep(0.45, 0.8, off)) * spokes;
        diffuseColor.rgb = mix(vec3(0.002), iris, smoothstep(0.4, 0.44, off));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01, 0.008, 0.008), smoothstep(0.78, 0.86, off));`)
  }

  // a thin pale ring of bare skin, with lids that close over the ball
  const lidMaterial = new MeshPhysicalMaterial({ color: 0x4a4440, roughness: 0.55 })
  const upper = new Mesh(new SphereGeometry(1.56, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lidMaterial)
  const lower = new Mesh(new SphereGeometry(1.54, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lidMaterial)
  group.add(ball, upper, lower)
  for (const mesh of [ball, upper, lower]) mesh.layers.set(LAYER.solid)

  const set = ({ closed, x, y }: { closed: number; x: number; y: number }): void => {
    gaze.value.set(x * side * -0.5, y * 0.5, 1)
    upper.rotation.x = -0.92 + closed * 1.75
    lower.rotation.x = Math.PI + 0.98 - closed * 0.8
  }
  set({ closed: 0, x: 0, y: 0 })
  return { group, set }
}
