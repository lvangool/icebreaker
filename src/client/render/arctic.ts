import {
  BufferAttribute, BufferGeometry, CircleGeometry, Group, Mesh, MeshPhysicalMaterial, Vector2, Vector4,
} from 'three'
import { clamp } from '../../shared/maths.ts'
import frameUrl from '../assets/ice-frame.bin?url'
import armMap from '../assets/snow_02_arm.webp'
import colorMap from '../assets/snow_02_diff.webp'
import normalMap from '../assets/snow_02_nor_gl.webp'
import { world } from './ice.ts'
import { loadMesh } from './mesh-file.ts'
import { noiseTexture } from './noise.ts'
import { behind, LAYER } from './pipeline.ts'
import { loadMap, sheltered } from './surface.ts'

// a pool of open water in the pack ice. the blocks hang in a ring carved from sea ice, and whatever falls
// drops into the sea. at this scale the penguin is a tenth of its real size, and so is everything else.

/** rings running over the water from things that fell in: x, z, time, size */
const RINGS = 8
const rings = Array.from({ length: RINGS }, () => new Vector4(0, 0, -100, 0))
let nextRing = 0

export function ripple(x: number, z: number, size: number): void {
  rings[nextRing]!.set(x, z, world.time.value, size)
  nextRing = (nextRing + 1) % RINGS
}

export async function createArctic(): Promise<Group> {
  const group = new Group()
  const { geometry } = await loadMesh(frameUrl)
  const frame = new Mesh(geometry, glacier())
  frame.castShadow = frame.receiveShadow = true
  const banks = new Mesh(snowBanks(), snow())
  banks.receiveShadow = true
  group.add(frame, banks, createWater())
  return group
}

const SNOW_COVER = /* glsl */ `
  float snowfall(vec3 p, vec3 up) {
    float drift = texture(uNoise, p * 0.0065).r + (texture(uNoise, p * 0.03).g - 0.5) * 0.35;
    return smoothstep(0.62, 0.86, up.y + (drift - 0.5) * 0.9);
  }
`

/** old sea ice: white with trapped air, blue where it is deep, with fresh snow lying on top */
function glacier(): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.4, ior: 1.31, clearcoat: 0.5, clearcoatRoughness: 0.2 })
  return sheltered(material, 'glacier', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float part;\nvarying float vThick;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvThick = part / 100.0;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\nvarying float vThick;\nfloat gSnow; vec3 gUp;\n${SNOW_COVER}`)
      .replace('#include <map_fragment>', `
        vec3 p = vShelterPlace;
        gUp = transformNormalByInverseViewMatrix(normalize(vNormal), viewMatrix);
        gSnow = snowfall(p, gUp);
        float air = texture(uNoise, p * vec3(0.012, 0.03, 0.012)).r;
        float layers = texture(uNoise, vec3(p.x * 0.004, p.y * 0.055, p.z * 0.004)).g;
        float veins = smoothstep(0.06, 0.0, abs(texture(uNoise, p * 0.017 + 0.4).r - 0.5));
        float deep = clamp(vThick * 1.15 - 0.2 + (air - 0.5) * 0.9 + (layers - 0.5) * 0.7, 0.0, 1.0);
        vec3 ice = mix(vec3(0.78, 0.9, 0.95), vec3(0.17, 0.46, 0.62), deep * 0.85);
        ice = mix(ice, vec3(0.92, 0.97, 1.0), veins * 0.6);
        // wet and dark where the sea washes over it
        float wash = smoothstep(9.0, 1.0, p.y + (air - 0.5) * 8.0);
        ice *= mix(1.0, 0.45, wash);
        diffuseColor.rgb = mix(ice, vec3(0.9, 0.93, 0.97), gSnow);`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = mix(mix(0.42, 0.14, veins * 0.5 + wash), 0.92, gSnow);`)
      .replace('#include <normal_fragment_maps>', `
        {
          vec3 wave = texture(uNoise, vShelterPlace * 0.028).rga - 0.5;
          vec3 fine = texture(uNoise, vShelterPlace * 0.16).gbr - 0.5;
          // axe marks: broad flat facets in the ice, soft grain in the snow
          vec3 facet = floor(texture(uNoise, vShelterPlace * 0.022 + 0.6).rgb * 6.0) / 6.0 - 0.45;
          vec3 bump = mix(facet * 0.42 + wave * 0.55 + fine * 0.18, fine * 0.34, gSnow);
          normal = normalize(normal + mat3(viewMatrix) * bump);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          // sunlight leaking through from the other side
          float thin = 1.0 - clamp(vThick, 0.0, 1.0);
          float through = pow(saturate(dot(normalize(-vViewPosition), directionalLights[0].direction) * 0.5 + 0.5), 2.0);
          totalEmissiveRadiance += vec3(0.05, 0.2, 0.27) * directionalLights[0].color * (0.05 + 0.2 * thin * through) * (1.0 - gSnow);
        }`)
      .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>\n#ifdef USE_CLEARCOAT\nclearcoatNormal = normal;\n#endif')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - gSnow;\n#endif')
  })
}

/** uneven shore around the pool, rising to soft drifts that hide the edge of the world */
function snowBanks(): BufferGeometry {
  const [around_, out] = [168, 46]
  const [near, far] = [255, 3400]
  const position = new Float32Array((around_ + 1) * out * 3)
  const uv = new Float32Array((around_ + 1) * out * 2)
  const index: number[] = []
  const wave = (a: number, ...parts: Array<[turns: number, shift: number, size: number]>): number =>
    parts.reduce((sum, [turns, shift, size]) => sum + Math.sin(a * turns + shift) * size, 0)
  for (let r = 0; r < out; r++) {
    for (let s = 0; s <= around_; s++) {
      const a = (s / around_) * Math.PI * 2
      const reach = near * (far / near) ** (r / (out - 1))
      const shore = 372 + wave(a, [2, 0.6, 46], [3, 2.1, 30], [7, 1.3, 13], [13, 0.2, 6], [29, 4, 2.5])
      const inland = reach - shore
      const [x, z] = [Math.sin(a) * reach, Math.cos(a) * reach]
      const lip = 20 * (1 - Math.exp(-Math.max(0, inland) / 26)) - (Math.max(0, -inland) / 7) ** 2 * 0.9 - Math.max(0, -inland) * 0.6
      const drifts = (Math.sin(x * 0.0052 + 1) * Math.cos(z * 0.0043) * 30 + Math.sin(x * 0.0121 + z * 0.0083) * 13 +
        Math.sin(z * 0.021 - x * 0.013) * 5) * clamp(inland / 500, 0, 1)
      const rise = 190 * clamp((inland - 700) / 2300, 0, 1) ** 1.6
      const o = r * (around_ + 1) + s
      position.set([x, lip + drifts + rise, z], o * 3)
      uv.set([x / 420, z / 420], o * 2)
      if (r + 1 < out && s < around_) index.push(o, o + around_ + 1, o + 1, o + 1, o + around_ + 1, o + around_ + 2)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

function snow(): MeshPhysicalMaterial {
  const arm = loadMap(armMap)
  const material = new MeshPhysicalMaterial({
    map: loadMap(colorMap, true), normalMap: loadMap(normalMap), normalScale: new Vector2(1.1, 1.1), roughnessMap: arm,
    roughness: 1, sheen: 0.4, sheenRoughness: 0.4,
  })
  material.color.setRGB(1.42, 1.44, 1.48)
  return sheltered(material, 'snow', (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          // slush at the edge of the water is wet, grey-blue ice
          float wet = smoothstep(12.0, 1.0, vShelterPlace.y + (texture(uNoise, vShelterPlace * 0.02).r - 0.5) * 16.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.36, 0.43), wet * 0.8);
        }`)
      .replace('#include <opaque_fragment>', `
        {
          // single crystals that catch the sun
          vec3 cell = floor(vShelterPlace * 0.9);
          vec3 tilt = texture(uNoise, cell * 0.173).gbr - 0.5;
          vec3 half_ = normalize(directionalLights[0].direction + normalize(vViewPosition));
          float glint = pow(saturate(dot(normalize(normal + tilt * 1.5), half_)), 420.0);
          outgoingLight += directionalLights[0].color * glint * 5.0 * smoothstep(1500.0, 300.0, length(vViewPosition));
        }
        #include <opaque_fragment>`)
  })
}

function createWater(): Mesh {
  const material = new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.06, ior: 1.33, envMapIntensity: 0 })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uNoise: { value: noiseTexture() }, uBehind: behind.picture, uBehindSize: behind.size, uTime: world.time,
      uRings: { value: rings },
    })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvPlace = (modelMatrix * vec4(position, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>
        uniform highp sampler3D uNoise;
        uniform sampler2D uBehind;
        uniform vec2 uBehindSize;
        uniform float uTime;
        uniform vec4 uRings[${RINGS}];
        varying vec3 vPlace;

        float swell(vec2 p) {
          float t = uTime;
          float h = texture(uNoise, vec3(p * 0.0042 + vec2(t * 0.007, t * 0.004), t * 0.016)).r * 5.0;
          h += texture(uNoise, vec3(p * 0.013 - vec2(t * 0.012, -t * 0.009), t * 0.03 + 0.4)).r * 1.9;
          h += texture(uNoise, vec3(p * 0.034 + vec2(-t * 0.02, t * 0.016), t * 0.05 + 0.7)).r * 0.55;
          for (int i = 0; i < ${RINGS}; i++) {
            float age = t - uRings[i].z;
            if (age > 4.0) continue;
            float r = length(p - uRings[i].xy) - age * 105.0;
            float wide = 7.0 + age * 9.0;
            h += uRings[i].w * 1.7 * exp(-age * 1.5) * exp(-r * r / (wide * wide)) * cos(r * 0.3 / (1.0 + age * 0.6));
          }
          return h;
        }
        vec3 skyAt(vec3 ray) { return textureLod(envMap, envMapRotation * ray, roughnessToMip(0.1)).rgb; }`)
      .replace('#include <normal_fragment_maps>', `
        vec2 slope;
        {
          const float e = 1.4;
          float here = swell(vPlace.xz);
          slope = vec2(swell(vPlace.xz + vec2(e, 0.0)) - here, swell(vPlace.xz + vec2(0.0, e)) - here) / e;
          normal = normalize(mat3(viewMatrix) * normalize(vec3(-slope.x, 1.0, -slope.y)));
        }`)
      .replace('#include <transmission_fragment>', `
        {
          vec3 eye = normalize(vPlace - cameraPosition);
          vec3 up = normalize(vec3(-slope.x, 1.0, -slope.y));
          float mirror = 0.02 + 0.98 * pow(1.0 - saturate(dot(up, -eye)), 5.0);

          // what lies under the surface, shifted by the ripples, and swallowed by the dark within a hand's breadth
          vec2 uv = gl_FragCoord.xy / uBehindSize;
          vec2 bent = uv + (mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y)).xy * 0.035;
          float surface = vViewPosition.z;
          vec4 under = textureLod(uBehind, bent, 0.0);
          if (under.a < surface) under = textureLod(uBehind, uv, 0.0);
          float path = max(under.a - surface, 0.0) / max(vViewPosition.z / length(vViewPosition), 0.2);
          vec3 clear = exp(-vec3(0.052, 0.019, 0.014) * path);
          vec3 deep = vec3(0.0025, 0.0125, 0.0175) + vec3(0.002, 0.01, 0.013) * totalDiffuse;
          vec3 below = under.rgb * clear + deep * (1.0 - clear);

          // the ice frame stands over the water, so parts of the reflection show its underside
          vec3 ray = reflect(eye, up);
          ray.y = abs(ray.y) + 0.02;
          vec3 above = skyAt(ray);
          vec2 at = abs(vPlace.xz + ray.xz * (84.0 - vPlace.y) / ray.y);
          vec2 side = abs(vPlace.xz + ray.xz * (112.0 - vPlace.y) / ray.y);
          float inFrame = smoothstep(126.0, 119.0, min(max(at.x, at.y), max(side.x, side.y)));
          above = mix(above, vec3(0.14, 0.27, 0.33) * (0.25 + totalDiffuse * 0.5), inFrame);

          totalDiffuse = below * (1.0 - mirror);
          totalSpecular += above * mirror;
        }`)
  }
  material.customProgramCacheKey = () => 'water'
  const water = new Mesh(new CircleGeometry(640, 48).rotateX(-Math.PI / 2), material)
  water.layers.set(LAYER.water)
  water.receiveShadow = true
  return water
}

