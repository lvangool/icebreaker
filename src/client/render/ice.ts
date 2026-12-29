import {
  type BufferGeometry, Color, InstancedBufferAttribute, MeshDepthMaterial, MeshPhysicalMaterial, RGBADepthPacking,
  Vector3, type WebGLProgramParametersWithUniforms,
} from 'three'
import { createRandom } from '../../shared/random.ts'
import { damageTexture, READ_CUTS } from './damage.ts'
import { noiseTexture } from './noise.ts'
import { behind } from './pipeline.ts'

// clear ice. a ray of sight bends as it enters a block, bounces off the inside of the walls the way it does
// in a real ice cube, picks up cloud, bubbles and cracks on the way, and leaves to show what is behind.

export const world = {
  /** height of the table or the water, where a ray through the ice ends */
  groundY: { value: 0 },
  groundColor: { value: new Color(0.1, 0.06, 0.03) },
  /** a bit for every small block that has a playing card frozen in it */
  cards: { value: 0 },
  time: { value: 0 },
}

export interface IceLook {
  /** what clear ice swallows per mm, so thick ice turns blue */
  absorb: Vector3
  cloud: number
  frost: number
  cracks: number
}

export interface IceMaterial extends MeshPhysicalMaterial {
  look: { [K in keyof IceLook]: { value: IceLook[K] } }
  /** how finely light is traced through the clouds */
  steps: { value: number }
}

const VERTEX_PARS = /* glsl */ `
  attribute vec4 iSeed;
  uniform vec3 uHalf;
  uniform int uFirst;
  varying vec3 vLocal;
  varying vec3 vLocalEye;
  varying mat3 vTurn;
  varying vec4 vSeed;
  flat varying int vBlock;
  varying vec3 vPlace;
`

const VERTEX = /* glsl */ `
  #include <worldpos_vertex>
  {
    mat4 whole = modelMatrix * instanceMatrix;
    vTurn = mat3(whole);
    vLocal = position;
    vLocalEye = transpose(vTurn) * (cameraPosition - whole[3].xyz);
    vPlace = (whole * vec4(position, 1.0)).xyz;
    vSeed = iSeed;
    vBlock = gl_InstanceID + uFirst;
  }
`

const FRAGMENT_PARS = /* glsl */ `
  uniform highp sampler3D uNoise;
  uniform sampler2D uBehind;
  uniform vec2 uBehindSize;
  uniform mat4 uViewProjection;
  uniform vec3 uHalf;
  uniform vec3 uAbsorb;
  uniform int uSteps;
  uniform float uCloud;
  uniform float uFrost;
  uniform float uCracks;
  uniform float uGroundY;
  uniform vec3 uGroundColor;
  uniform uint uCards;
  varying vec3 vLocal;
  varying vec3 vLocalEye;
  varying mat3 vTurn;
  varying vec4 vSeed;
  flat varying int vBlock;
  varying vec3 vPlace;
  ${READ_CUTS}

  const float ICE = 1.31;
  float iceFrost;
  float iceBruise;
  /** where the ray really meets the ice, once everything that was knocked off is gone */
  vec3 iceAt;
  vec3 iceCut;
  bool iceIsCut;
  float iceWorn;
  int iceCuts;

  vec4 grain(vec3 p) { return texture(uNoise, p + vSeed.xyz); }

  /** follow the line of sight through the missing pieces to the ice that is left. false when none is left */
  bool findSurface(vec3 ray) {
    vec4 state = texelFetch(uDamage, ivec2(0, vBlock), 0);
    iceCuts = int(state.x + 0.5);
    iceWorn = state.y;
    iceAt = vLocal;
    iceIsCut = false;
    iceCut = vec3(0.0, 1.0, 0.0);
    if (iceCuts == 0) return true;

    vec3 room = (uHalf - vLocal * sign(ray)) / (abs(ray) + 1e-5);
    float through = min(room.x, min(room.y, room.z));
    // broken ice has ragged rims, so bend space a little around each scallop
    vec3 ragged = (grain(vLocal * 0.055).rga - 0.5) * 2.6 + (grain(vLocal * 0.12).gbr - 0.5) * 0.4;
    float t = 0.0;
    for (int again = 0; again < 4; again++) {
      bool moved = false;
      for (int n = 0; n < iceCuts; n++) {
        vec4 centre = cutCentre(n), size = cutSize(n);
        vec3 q = (vLocal + ragged + ray * t - centre.xyz) / size.xyz;
        float c = dot(q, q) - 1.0;
        if (c > -0.002) continue;
        vec3 d = ray / size.xyz;
        float a = dot(d, d), b = dot(q, d);
        float further = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
        t += further;
        iceCut = normalize(-(q + d * further) / size.xyz);
        iceIsCut = moved = true;
      }
      if (!moved) break;
    }
    iceAt = vLocal + ray * t;
    return t < through;
  }

  /** crushed white ice in and around every crater, and the fine cracks that run away from it */
  float bruises(vec3 at) {
    float most = 0.0;
    for (int n = 0; n < iceCuts; n++) {
      vec4 centre = cutCentre(n);
      if (centre.w <= 0.0) continue;
      vec4 size = cutSize(n);
      vec2 d = at.xz - centre.xz;
      float r = length(d), reach = max(size.x, size.z);
      if (r > reach * 3.6) continue;
      float angle = atan(d.y, d.x);
      float wobble = texture(uNoise, vec3(at.xz * 0.045, size.w)).g - 0.5;
      float rays = abs(fract((angle + wobble * 1.9) * (0.8 + size.w * 0.65) + size.w * 7.0) - 0.5) * 2.0;
      float long_ = reach * (1.6 + 1.9 * fract(size.w * 13.0 + floor(angle * 1.3)));
      float line = smoothstep(0.07 + 0.32 / max(r, 0.8), 0.0, 1.0 - rays) * smoothstep(long_, long_ * 0.4, r);
      float crushed = smoothstep(reach * 1.05, reach * 0.25, r + wobble * 3.0) * (0.45 + 0.75 * grain(at * 0.21).g);
      most = max(most, max(crushed, line * 0.5) * centre.w);
    }
    return clamp(most, 0.0, 1.0);
  }

  /** how much crushed ice a ray crosses, worked out in one go for each crater */
  float crossed(vec3 from, vec3 ray, float far) {
    float sum = 0.0;
    for (int n = 0; n < iceCuts; n++) {
      vec4 centre = cutCentre(n);
      if (centre.w <= 0.0) continue;
      vec4 size = cutSize(n);
      vec3 to = vec3(centre.x, uHalf.y - 1.0, centre.z) - from;
      float along = clamp(dot(to, ray), 0.0, far);
      vec3 miss = to - ray * along;
      float wide = max(size.x, size.z) * 0.85;
      sum += centre.w * wide * exp(-dot(miss, miss) / (wide * wide));
    }
    return sum;
  }

  /** where a ray from inside the block leaves it, and through which wall */
  float leave(vec3 from, vec3 ray, out vec3 wall) {
    vec3 t = (uHalf - from * sign(ray)) / (abs(ray) + 1e-5);
    if (t.x < t.y && t.x < t.z) { wall = vec3(sign(ray.x), 0.0, 0.0); return t.x; }
    if (t.y < t.z) { wall = vec3(0.0, sign(ray.y), 0.0); return t.y; }
    wall = vec3(0.0, 0.0, sign(ray.z));
    return t.z;
  }

  /** the back of a playing card that froze at an angle. how far along the ray it is, or -1 */
  float meetCard(vec3 from, vec3 ray, float far, out vec3 paint) {
    paint = vec3(0.0);
    if (vBlock > 31 || ((uCards >> uint(vBlock)) & 1u) == 0u) return -1.0;
    float turn = vSeed.x * 6.2831853;
    vec3 up = normalize(vec3(0.3 * (vSeed.y - 0.5), 1.0, 0.3 * (vSeed.z - 0.5)));
    float t = (dot(up, vec3(0.0, 1.0, 0.0) - from)) / dot(ray, up);
    if (t < 0.0 || t > far) return -1.0;
    vec3 p = from + ray * t;
    vec2 at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p.xz;
    vec2 inside = vec2(7.6, 10.6) - abs(at);
    if (min(inside.x, inside.y) < 0.0) return -1.0;
    vec2 lattice = abs(fract(vec2(at.x + at.y, at.x - at.y) * 0.32) - 0.5);
    float line = smoothstep(0.13, 0.03, min(lattice.x, lattice.y));
    paint = mix(vec3(0.62, 0.012, 0.035), vec3(0.9, 0.5, 0.4), line * 0.75);
    paint = mix(vec3(0.92, 0.88, 0.8), paint, smoothstep(1.0, 1.3, min(inside.x, inside.y)));
    return t;
  }

  vec3 sky(vec3 ray, float blur) {
    #ifdef USE_ENVMAP
      return textureLod(envMap, envMapRotation * ray, roughnessToMip(blur)).rgb * envMapIntensity;
    #else
      return vec3(0.0);
    #endif
  }

  /** what a ray meets after leaving the ice: the ground as it was just drawn, or the sky */
  vec3 beyond(vec3 from, vec3 ray, float blur) {
    vec3 air = sky(ray, max(blur, 0.12));
    if (ray.y > -0.03) return air;
    float t = min((uGroundY - from.y) / ray.y, 900.0);
    vec3 there = from + ray * max(t, 0.0);
    vec4 clip = uViewProjection * vec4(there, 1.0);
    vec2 uv = clip.xy / max(clip.w, 1e-3) * 0.5 + 0.5;
    // the further behind the ice something is, the more its surface smears it
    float lod = log2(max(1.0, blur * min(t, 160.0) * uBehindSize.y / max(clip.w, 1.0) * 0.55));
    vec3 seen = textureLod(uBehind, clamp(uv, 0.002, 0.998), clamp(lod, 0.0, 6.0)).rgb;
    vec2 edge = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(1.0), vec2(0.94), uv);
    vec3 ground = mix(uGroundColor, seen, edge.x * edge.y);
    return mix(ground, air, smoothstep(-0.2, -0.03, ray.y));
  }

  vec3 throughIce(vec3 normal, vec3 light, float blur) {
    vec3 at = clamp(iceAt, -uHalf * 0.999, uHalf * 0.999);
    vec3 ray = refract(normalize(vLocal - vLocalEye), normal, 1.0 / ICE);
    vec3 clear = vec3(1.0);
    vec3 found = light * vec3(0.045, 0.12, 0.165);
    float opaque = 0.0;
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

    for (int bounce = 0; bounce < 4; bounce++) {
      vec3 wall;
      float far = leave(at, ray, wall);
      vec3 paint;
      float card = meetCard(at, ray, far, paint);
      if (card >= 0.0) far = card;

      if (bounce < 2) {
        // cloud gathers in the middle, where the water froze last and trapped its air
        float stride = far / float(uSteps);
        for (int i = 0; i < uSteps; i++) {
          vec3 p = at + ray * stride * (float(i) + dither);
          vec3 inward = 1.0 - abs(p) / uHalf;
          float core = smoothstep(0.08, 0.8, min(inward.x, inward.z)) * smoothstep(0.0, 0.7, inward.y);
          vec4 n = grain(vec3(p.x, p.y * 0.35, p.z) * 0.021);
          float haze = smoothstep(0.4, 0.8, n.r + core * 0.16) * core;
          float streaks = smoothstep(0.5, 0.86, grain(vec3(p.x, p.y * 0.16, p.z) * 0.075).g) * core;
          float bubbles = smoothstep(0.86, 0.94, grain(p * 0.052).b) * 1.3;
          float density = (haze * 0.056 + streaks * 0.026 + bubbles * 0.045) * uCloud * vSeed.w;
          float hidden = 1.0 - exp(-density * stride);
          found += clear * hidden * light * vec3(0.78, 1.0, 1.24);
          clear *= 1.0 - hidden;
        }

        if (iceCuts > 0) {
          float hidden = 1.0 - exp(-crossed(at, ray, far) * 0.16);
          found += clear * hidden * light * vec3(0.95, 1.08, 1.22);
          clear *= 1.0 - hidden;
        }

        // fracture planes: thin mirrors inside the block that catch the light at some angles only.
        // every hit makes them grow, and wakes up new ones
        int planes = 3 + int(iceWorn * 4.4);
        for (int c = 0; c < planes; c++) {
          vec3 pick = texelFetch(uNoise, ivec3(fract(vSeed.xyz * float(c + 2) * 7.31) * 47.0), 0).rgb;
          vec3 plane = normalize(vec3(pick.x - 0.5, (pick.y - 0.5) * 0.7, pick.z - 0.5) + 1e-3);
          float t = ((pick.y - 0.5) * uHalf.y * 1.3 - dot(at, plane)) / dot(ray, plane);
          if (t < 0.0 || t > far) continue;
          vec3 p = at + ray * t;
          vec4 n = grain(p * 0.026 + float(c) * 0.37);
          float extent = smoothstep(0.5, 0.58, n.r + (pick.z - 0.5) * 0.12 + iceWorn * 0.2) * uCracks;
          vec3 tilt = normalize(plane + (n.gba - 0.5) * 0.35);
          float shine = pow(1.0 - abs(dot(ray, tilt)), 3.0);
          // fade out near the walls: a hard end would show as a jagged line
          extent *= smoothstep(0.0, 1.6, t) * smoothstep(0.0, 1.6, far - t);
          float catches = extent * (0.1 + 0.62 * shine) * (0.55 + 0.45 * smoothstep(0.4, 0.7, n.g));
          vec3 mirror = sky(vTurn * reflect(ray, tilt), 0.25);
          found += clear * catches * mix(light, mirror, 0.6);
          clear *= 1.0 - catches * 0.8;
        }
      }

      clear *= exp(-uAbsorb * far);
      if (card >= 0.0) {
        found += clear * paint * (light * 1.15 + 0.05);
        opaque = 1.0;
        break;
      }
      at += ray * far;
      vec3 out_ = refract(ray, -wall, ICE);
      if (dot(out_, out_) < 0.01) {
        // too shallow to get out: the wall acts as a perfect mirror
        ray = reflect(ray, -wall);
        at -= wall * 0.01;
        continue;
      }
      float lost = pow(1.0 - abs(dot(out_, wall)), 5.0);
      found += clear * lost * sky(vTurn * reflect(ray, wall), 0.3) * 0.5;
      found += clear * (1.0 - lost) * beyond(vTurn * at + vPlace - vTurn * vLocal, vTurn * out_, blur);
      opaque = 1.0;
      break;
    }
    // light that never finds a way out ends up as a soft glow
    if (opaque < 0.5) found += clear * light * 0.6;
    return found;
  }
`

const FROST = /* glsl */ `
  #include <roughnessmap_fragment>
  vec3 iceLocalNormal;
  if (!findSurface(normalize(vLocal - vLocalEye))) discard;
  {
    vec4 broad = grain(vLocal * 0.012);
    vec4 fine = grain(vLocal * 0.11);
    vec3 rim = abs(vLocal) / uHalf;
    float edges = smoothstep(0.9, 1.0, rim.x) * smoothstep(0.5, 0.95, rim.y)
      + smoothstep(0.9, 1.0, rim.z) * smoothstep(0.5, 0.95, rim.y) + smoothstep(0.9, 1.0, rim.x) * smoothstep(0.9, 1.0, rim.z);
    iceBruise = iceCuts > 0 && (iceIsCut || vLocal.y > uHalf.y - 1.0) ? bruises(iceAt) : 0.0;
    // a fresh break is clean and glassy: the frost was on the piece that is gone
    if (iceIsCut) edges *= 0.15;
    vec4 mid = grain(vLocal * 0.034 + 0.3);
    float patches = smoothstep(0.52, 0.78, broad.r + (mid.r - 0.5) * 0.5 + (fine.g - 0.5) * 0.1);
    iceFrost = clamp((patches * (iceIsCut ? 0.12 : 0.55) + edges * 0.5 * (0.35 + mid.g)) * uFrost + iceBruise * 0.8, 0.0, 0.95);
    roughnessFactor = clamp(mix(0.045 + broad.b * 0.05, 0.55, clamp(iceFrost * 1.5, 0.0, 1.0)), 0.04, 1.0);
  }
`

const NORMAL = /* glsl */ `
  #include <normal_fragment_maps>
  {
    // melted ice is never flat: slow waves everywhere, fine grain where it is frosted
    vec3 outward = normalize(transpose(vTurn) * transformNormalByInverseViewMatrix(normal, viewMatrix));
    vec3 slow = grain(vLocal * 0.02 + 0.5).rga - 0.5;
    vec3 fast = grain(vLocal * 0.13 + 0.25).gbr - 0.5;
    vec3 bump = slow * 0.2 + fast * (0.04 + 0.35 * iceFrost);
    if (iceIsCut) {
      // breaks leave shell-like ripples and small facets
      outward = iceCut;
      vec3 facet = floor(grain(iceAt * 0.05 + 0.1).rgb * 7.0) / 7.0 - 0.5;
      bump = facet * 0.85 + slow * 0.3 + fast * (0.12 + 0.5 * iceBruise);
    }
    iceLocalNormal = normalize(outward + bump - outward * dot(bump, outward));
    normal = normalize(mat3(viewMatrix) * (vTurn * iceLocalNormal));
  }
`

const COMBINE = /* glsl */ `
  {
    // totalDiffuse holds the light falling on a white surface here: it also lights the cloud inside
    vec3 inside = throughIce(iceLocalNormal, totalDiffuse, roughnessFactor);
    float view = saturate(dot(normal, normalize(vViewPosition)));
    float mirror = 0.018 + 0.982 * pow(1.0 - view, 5.0);
    totalDiffuse = mix(inside * (1.0 - mirror), totalDiffuse * vec3(0.9, 1.0, 1.12) * (1.0 + 0.25 * iceBruise), iceFrost * 0.72);
    #if NUM_DIR_LIGHTS > 0
      if (iceBruise > 0.02 || iceIsCut) {
        // splintered ice glitters: each splinter faces its own way
        vec3 tilt = texture(uNoise, floor(iceAt * 2.3) * 0.171).gbr - 0.5;
        vec3 half_ = normalize(directionalLights[0].direction + normalize(vViewPosition));
        float glint = pow(saturate(dot(normalize(normal + tilt * 1.9), half_)), 180.0);
        totalSpecular += directionalLights[0].color * glint * (0.5 + 1.6 * iceBruise);
      }
    #endif
  }
`

/** ice for instanced blocks of one size. `first` is the index of the first one. needs the seeds from `giveSeeds` */
export function createIceMaterial(half: Vector3, look: IceLook, steps: number, first: number): IceMaterial {
  const material = new MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.1, metalness: 0, ior: 1.31, specularIntensity: 1,
  }) as IceMaterial
  material.steps = { value: steps }
  material.look = {
    absorb: { value: look.absorb }, cloud: { value: look.cloud }, frost: { value: look.frost }, cracks: { value: look.cracks },
  }
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, {
      uNoise: { value: noiseTexture() },
      uDamage: { value: damageTexture },
      uFirst: { value: first },
      uSteps: material.steps,
      uBehind: behind.picture,
      uBehindSize: behind.size,
      uViewProjection: behind.viewProjection,
      uHalf: { value: half },
      uAbsorb: material.look.absorb,
      uCloud: material.look.cloud,
      uFrost: material.look.frost,
      uCracks: material.look.cracks,
      uGroundY: world.groundY,
      uGroundColor: world.groundColor,
      uCards: world.cards,
    })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <worldpos_vertex>', VERTEX)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${FRAGMENT_PARS}`)
      .replace('#include <roughnessmap_fragment>', FROST)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <transmission_fragment>', COMBINE)
  }
  material.customProgramCacheKey = () => 'clear-ice'
  return material
}

/** give every block its own cloud and cracks */
export function giveSeeds(geometry: BufferGeometry, count: number, seed: number): void {
  const random = createRandom(seed)
  const seeds = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) seeds.set([random(), random(), random(), 0.55 + random() * 0.9], i * 4)
  geometry.setAttribute('iSeed', new InstancedBufferAttribute(seeds, 4))
}

/** light gets through ice, so it throws only part of a shadow: a fine sieve that the shadow's blur smooths out */
export function sieveShadow(strength: number): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `void main() {
        if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > ${strength.toFixed(2)}) discard;`,
    )
  }
  material.customProgramCacheKey = () => `sieve-${strength}`
  return material
}
