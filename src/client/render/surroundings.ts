import {
  EquirectangularReflectionMapping, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Mesh, NoBlending,
  OrthographicCamera, PlaneGeometry, PMREMGenerator, RepeatWrapping, Scene, ShaderMaterial, SRGBColorSpace,
  type Texture, TextureLoader, Vector3, type WebGLRenderer, WebGLRenderTarget,
} from 'three'
import arctic from '../assets/horn-koppe_snow.webp'
import room from '../assets/lythwood_room.webp'
import bar from '../assets/warm_bar.webp'
import type { Look } from './looks.ts'

// real places, captured as light: a snow field, a living room and a pub at night. each lights the whole scene and is what
// ice and plastic reflect. they are stored squeezed into ordinary images, see tools/make-textures.ts.

export interface Surroundings {
  picture: Texture
  light: Texture
}

const FILES: Record<Look['place'], string> = { arctic, room, bar }
/** where the brightest light sits in each capture, as a compass turn from its left edge */
export const BRIGHTEST: Record<Look['place'], number> = { arctic: 0.6, room: 0.63, bar: 0.59 }

/** lamps make the room very yellow. a camera would correct that, and so do we */
const BALANCE: Record<Look['place'], [number, number, number]> = { arctic: [1, 1, 1.02], room: [0.77, 0.97, 1.6], bar: [0.95, 0.92, 1.05] }

const ready = new Map<Look['place'], Promise<Surroundings>>()

export function loadSurroundings(renderer: WebGLRenderer, place: Look['place']): Promise<Surroundings> {
  let loading = ready.get(place)
  if (!loading) {
    loading = new TextureLoader().loadAsync(FILES[place]).then((packed) => unpack(renderer, packed, BALANCE[place]))
    ready.set(place, loading)
  }
  return loading
}

function unpack(renderer: WebGLRenderer, packed: Texture, balance: [number, number, number]): Surroundings {
  packed.colorSpace = SRGBColorSpace
  packed.generateMipmaps = false
  packed.minFilter = LinearFilter
  const { width, height } = packed.image as HTMLImageElement
  const target = new WebGLRenderTarget(width, height, {
    type: HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: LinearFilter, wrapS: RepeatWrapping,
    colorSpace: LinearSRGBColorSpace,
  })
  const material = new ShaderMaterial({
    uniforms: { packed: { value: packed }, balance: { value: new Vector3(...balance) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform sampler2D packed; uniform vec3 balance;
      void main() { vec3 c = min(texture2D(packed, vUv).rgb, 0.975); gl_FragColor = vec4(c / (1.0 - c) * balance, 1.0); }`,
    depthTest: false, depthWrite: false, blending: NoBlending,
  })
  const scene = new Scene()
  const quad = new Mesh(new PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  scene.add(quad)
  const before = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, 0, 1))
  renderer.setRenderTarget(before)
  packed.dispose()
  material.dispose()
  quad.geometry.dispose()

  const picture = target.texture
  picture.mapping = EquirectangularReflectionMapping
  const generator = new PMREMGenerator(renderer)
  const light = generator.fromEquirectangular(picture).texture
  generator.dispose()
  return { picture, light }
}
