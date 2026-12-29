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

/** the size of the light is part of every shader, so one size for all looks saves building most of them again */
const LIGHT_WIDTH = 1024

const ready = new Map<Look['place'], Promise<Surroundings>>()

export function loadSurroundings(renderer: WebGLRenderer, place: Look['place']): Promise<Surroundings> {
  let loading = ready.get(place)
  if (!loading) {
    loading = new TextureLoader().loadAsync(FILES[place]).then(async (packed) => {
      // unpacked beside the page. otherwise that happens when it is first drawn, and the game stands still
      await (packed.image as HTMLImageElement).decode()
      return unpack(renderer, packed, BALANCE[place])
    })
    ready.set(place, loading)
    // a failed download may be tried again
    loading.catch(() => ready.delete(place))
  }
  return loading
}

/** kept, because its shaders would have to be built again for each look */
let generator: PMREMGenerator | null = null

/** the graphics chip has forgotten everything it was given */
export function forgetSurroundings(): void {
  ready.clear()
  generator = null
}

/** put the file in the browser's cache. unpacked it would take a lot of memory, perhaps for nothing */
export async function fetchSurroundings(place: Look['place']): Promise<void> {
  await (await fetch(FILES[place])).arrayBuffer()
}

function unpack(renderer: WebGLRenderer, packed: Texture, balance: [number, number, number]): Surroundings {
  packed.colorSpace = SRGBColorSpace
  packed.generateMipmaps = false
  packed.minFilter = LinearFilter
  const { width, height } = packed.image as HTMLImageElement
  const sheet = (width: number, height: number): WebGLRenderTarget => new WebGLRenderTarget(width, height, {
    type: HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: LinearFilter, wrapS: RepeatWrapping,
    colorSpace: LinearSRGBColorSpace,
  })
  const target = sheet(width, height)
  const small = sheet(LIGHT_WIDTH, LIGHT_WIDTH / 2)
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
  for (const each of [target, small]) {
    renderer.setRenderTarget(each)
    renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, 0, 1))
  }
  renderer.setRenderTarget(before)
  packed.dispose()
  material.dispose()
  quad.geometry.dispose()

  const picture = target.texture
  picture.mapping = small.texture.mapping = EquirectangularReflectionMapping
  generator ??= new PMREMGenerator(renderer)
  const light = generator.fromEquirectangular(small.texture).texture
  small.dispose()
  return { picture, light }
}
