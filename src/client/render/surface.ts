import {
  CanvasTexture, Color, ImageLoader, LinearSRGBColorSpace, MeshPhysicalMaterial, RepeatWrapping, SRGBColorSpace, Texture,
} from 'three'
import { createRandom } from '../../shared/random.ts'
import { damageTexture, READ_CUTS } from './damage.ts'
import { noiseTexture } from './noise.ts'

// solid materials: moulded plastic, varnished wood, snow. all of them share one piece of light the engine
// can't work out by itself: how dark it is under the frame and down in the joints between blocks.

/** share of the sheet still in place, 0 to 1. a full sheet keeps the light out from underneath */
export const cover = { value: 1 }
/** how much the blocks themselves block: 1 for plastic, much less for ice */
export const density = { value: 1 }

const SHELTER = /* glsl */ `
  varying vec3 vShelterPlace;
  uniform float uCover;
  uniform float uDensity;
  /** how much of the light from around still reaches this point */
  float shelter(vec3 p, vec3 up) {
    vec2 out_ = max(abs(p.xz) - 92.0, 0.0);
    float under = exp(-dot(out_, out_) / 2600.0) * smoothstep(104.0, 60.0, p.y);
    float closed = under * mix(0.3, 0.88, uCover * uDensity) * smoothstep(-1.0, 0.6, up.y + 0.4);
    // down in a joint only a sliver of sky is visible
    float joint = p.y > 80.0 && p.y < 113.4 && max(abs(p.x), abs(p.z)) < 95.0
      ? smoothstep(0.0, 26.0, 113.4 - p.y) * (1.0 - abs(up.y)) * mix(0.3, 0.8, uCover * uDensity) : 0.0;
    return (1.0 - closed) * (1.0 - joint);
  }
`

/** add the shared shade to a material, along with any extra changes to its shader */
export function sheltered<M extends MeshPhysicalMaterial>(material: M, key = '', change?: (shader: Shader) => void): M {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCover = cover
    shader.uniforms.uDensity = density
    shader.uniforms.uNoise = { value: noiseTexture() }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShelterPlace;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 p = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
          #endif
          vShelterPlace = (modelMatrix * p).xyz;
        }`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform highp sampler3D uNoise;\n${SHELTER}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        {
          float open = shelter(vShelterPlace, transformNormalByInverseViewMatrix(normal, viewMatrix));
          reflectedLight.indirectDiffuse *= open;
          reflectedLight.indirectSpecular *= open * open;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= open * open;
          #endif
        }`)
    change?.(shader)
  }
  material.customProgramCacheKey = () => `sheltered-${key}`
  return material
}

type Shader = Parameters<MeshPhysicalMaterial['onBeforeCompile']>[0]

/** fine unevenness of a moulded surface, so a highlight isn't a perfect line */
const MOULDED = /* glsl */ `
  #include <normal_fragment_maps>
  {
    vec3 p = vShelterPlace;
    vec3 wave = texture(uNoise, p * 0.011).rga - 0.5;
    vec3 skin = texture(uNoise, p * 0.23).gbr - 0.5;
    normal = normalize(normal + mat3(viewMatrix) * (wave * 0.05 + skin * 0.018));
  }
`

export function plastic(color: number, options: { roughness?: number; glow?: number } = {}): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({
    color, roughness: options.roughness ?? 0.34, ior: 1.52, clearcoat: 0.25, clearcoatRoughness: 0.22,
  })
  // light sinks a little way into plastic and comes out tinted
  if (options.glow) material.emissive = new Color(color).multiplyScalar(options.glow)
  return sheltered(material, 'plastic', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', MOULDED)
  })
}

/** the white blocks of the toy, with a shallow pattern of cracks moulded into the top */
export function blockPlastic(first: number): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({ color: 0xe9eef0, roughness: 0.38, ior: 1.52, clearcoat: 0.2, clearcoatRoughness: 0.25 })
  const pattern = { value: crackPattern() }
  return sheltered(material, 'block', (shader) => {
    shader.uniforms.uPattern = pattern
    shader.uniforms.uDamage = { value: damageTexture }
    shader.uniforms.uFirst = { value: first }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 iSeed;
        uniform int uFirst;
        flat varying int vBlock;
        varying vec3 vLocal; varying vec4 vSeed; varying mat3 vTurn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLocal = position; vSeed = iSeed; vBlock = gl_InstanceID + uFirst;
        vTurn = mat3(modelMatrix * instanceMatrix);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>
        uniform sampler2D uPattern;
        flat varying int vBlock;
        varying vec3 vLocal; varying vec4 vSeed; varying mat3 vTurn;
        ${READ_CUTS}
        float groove(vec2 p) {
          // four ways round, so neighbours don't show the same pattern
          float turn = floor(vSeed.x * 4.0);
          vec2 q = turn < 1.0 ? p : turn < 2.0 ? vec2(-p.y, p.x) : turn < 3.0 ? -p : vec2(p.y, -p.x);
          return texture2D(uPattern, q / 62.0 + vSeed.yz).r;
        }
        /** plastic does not break, it only gets scuffed */
        float dents(vec2 p) {
          float most = 0.0;
          int count = int(texelFetch(uDamage, ivec2(0, vBlock), 0).x + 0.5);
          for (int n = 0; n < count; n++) {
            vec4 mark = cutCentre(n);
            most = max(most, smoothstep(2.0 + 3.0 * mark.w, 0.0, length(p - mark.xz)) * mark.w);
          }
          return most;
        }`)
      .replace('#include <normal_fragment_maps>', `${MOULDED}
        float carved = 0.0;
        if (vLocal.y > ${(28 / 2 - 1).toFixed(1)}) {
          vec2 p = vLocal.xz;
          const float e = 0.22;
          float here = groove(p);
          vec2 slope = vec2(groove(p + vec2(e, 0.0)) - here, groove(p + vec2(0.0, e)) - here) / e;
          float hits = dents(p);
          vec2 scuff = (texture(uNoise, vec3(p * 0.3, 0.2)).gb - 0.5) * hits * 1.4;
          normal = normalize(normal + mat3(viewMatrix) * (vTurn * vec3(slope.x * 0.55 + scuff.x, 0.0, slope.y * 0.55 + scuff.y)));
          carved = (1.0 - here) * 0.55 + hits * 0.12;
        }`)
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse *= 1.0 - carved;
        reflectedLight.directDiffuse *= 1.0 - carved * 0.5;
        #include <aomap_fragment>`)
  })
}

/** white where flat, dark along cracks. drawn as branching lines that wander like real fractures */
function crackPattern(): Texture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const pen = canvas.getContext('2d')!
  const random = createRandom(77)
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, size, size)
  pen.lineCap = 'round'

  const crack = (x: number, y: number, angle: number, length: number, width: number): void => {
    let [px, py, turn] = [x, y, angle]
    for (let step = 0; step < length; step++) {
      const [nx, ny] = [px + Math.cos(turn) * 22, py + Math.sin(turn) * 22]
      const thin = width * (1 - (step / length) * 0.75)
      // draw the wrapped copies too, so the pattern repeats without a seam
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
        pen.strokeStyle = 'rgba(0,0,0,0.4)'
        pen.lineWidth = thin * 2.1
        pen.beginPath(); pen.moveTo(px + ox, py + oy); pen.lineTo(nx + ox, ny + oy); pen.stroke()
        pen.strokeStyle = 'rgba(0,0,0,0.85)'
        pen.lineWidth = thin
        pen.beginPath(); pen.moveTo(px + ox, py + oy); pen.lineTo(nx + ox, ny + oy); pen.stroke()
      }
      ;[px, py] = [nx, ny]
      turn += (random() - 0.5) * 0.9
      if (width > 3.5 && random() < 0.2) crack(px, py, turn + (random() < 0.5 ? 1 : -1) * (0.7 + random() * 0.6), length * 0.45, width * 0.6)
    }
  }
  for (let n = 0; n < 11; n++) crack(random() * size, random() * size, random() * 6.3, 10 + random() * 12, 5 + random() * 3)

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = LinearSRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  return texture
}

interface SharedMap {
  texture: Texture
  /** null when the download failed */
  ready: Promise<void> | null
}

const maps = new Map<string, SharedMap>()

/** the same file is only loaded once, whoever asks for it. it comes in later: see `mapsReady` */
export function loadMap(url: string, color = false): Texture {
  const known = maps.get(url)
  if (known) return known.texture
  const texture = new Texture()
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  texture.colorSpace = color ? SRGBColorSpace : LinearSRGBColorSpace
  const map: SharedMap = { texture, ready: null }
  maps.set(url, map)
  // a failure is for whoever waits in `mapsReady`
  fill(url, map).catch(() => {})
  return texture
}

function fill(url: string, map: SharedMap): Promise<void> {
  map.ready = new ImageLoader().loadAsync(url).then(async (image) => {
    await image.decode()
    map.texture.image = image
    map.texture.needsUpdate = true
  })
  map.ready.catch(() => (map.ready = null))
  return map.ready
}

/** wait for all textures, and try the ones that failed again. without its textures a table is black */
export async function mapsReady(): Promise<void> {
  await Promise.all([...maps].map(([url, map]) => map.ready ?? fill(url, map)))
}
