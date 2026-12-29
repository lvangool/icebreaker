import {
  type Camera, DepthTexture, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NearestFilter,
  NoBlending, type Object3D, OrthographicCamera, PlaneGeometry, type PerspectiveCamera, Scene, ShaderMaterial, type Texture,
  Vector2, type WebGLRenderer, WebGLRenderTarget,
} from 'three'
import type { Quality } from './quality.ts'

// ice shows whatever is behind it, so each clear layer needs a finished picture of all layers before it:
// ① solid things → ② fallen ice → ③ water → ④ the sheet of ice → ⑤ sparks and spray → ⑥ the lens.

export const LAYER = { solid: 0, fallen: 1, water: 2, sheet: 3, spray: 4 } as const

/** what clear materials need to look through to the layers behind them */
export const behind = {
  picture: { value: null as Texture | null },
  size: { value: new Vector2(1, 1) },
  viewProjection: { value: new Matrix4() },
}

const FULLSCREEN = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const DEPTH = /* glsl */ `
  uniform float near;
  uniform float far;
  float viewDepth(float depth) { return near * far / (far - depth * (far - near)); }
`

export type ClearLayers = Record<'fallen' | 'water' | 'sheet', boolean>

export interface LensSettings {
  exposure: number
  bloom: number
  /** strength of blur away from the ice, 0 to turn it off */
  blur: number
  occlusion: number
  /** contrast and warmth of the final print */
  contrast: number
  saturation: number
}

export class Pipeline {
  readonly lens: LensSettings = { exposure: 1, bloom: 0.05, blur: 1, occlusion: 1, contrast: 1, saturation: 1 }
  /** distance from the camera to the plane that is sharp */
  focus = 400

  private readonly renderer: WebGLRenderer
  private readonly stage = new Scene()
  private readonly eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly quad = new Mesh(new PlaneGeometry(2, 2))
  private quality: Quality
  private spares: Record<number, WebGLRenderTarget> = {}

  private main!: WebGLRenderTarget
  private copy!: WebGLRenderTarget
  private occlusion!: WebGLRenderTarget
  private occlusionSoft!: WebGLRenderTarget
  private defocus!: WebGLRenderTarget
  private glow: WebGLRenderTarget[] = []

  private readonly copyPass = pass({ picture: { value: null }, depth: { value: null }, near: { value: 1 }, far: { value: 1 } }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D picture;
    uniform sampler2D depth;
    ${DEPTH}
    void main() {
      // the odd blinding pixel would smear into a square further down the mip chain
      gl_FragColor = vec4(min(texture2D(picture, vUv).rgb, vec3(40.0)), viewDepth(texture2D(depth, vUv).r));
    }`)

  private readonly occlusionPass = pass({
    depth: { value: null }, near: { value: 1 }, far: { value: 1 }, size: { value: new Vector2() },
    projection: { value: new Vector2() }, radius: { value: 22 },
  }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D depth;
    uniform vec2 size;
    uniform vec2 projection;
    uniform float radius;
    ${DEPTH}
    vec3 place(vec2 uv) {
      float z = viewDepth(texture2D(depth, uv).r);
      return vec3((uv * 2.0 - 1.0) / projection * z, -z);
    }
    float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    void main() {
      vec3 here = place(vUv);
      if (-here.z > far * 0.5) { gl_FragColor = vec4(1.0); return; }
      vec2 texel = 1.0 / size;
      // the flatter neighbour on each side gives a clean normal right up to an edge
      vec3 right = place(vUv + vec2(texel.x, 0.0)) - here, left = here - place(vUv - vec2(texel.x, 0.0));
      vec3 up = place(vUv + vec2(0.0, texel.y)) - here, down = here - place(vUv - vec2(0.0, texel.y));
      vec3 normal = normalize(cross(abs(right.z) < abs(left.z) ? right : left, abs(up.z) < abs(down.z) ? up : down));

      float spread = radius * projection.y * 0.5 / -here.z;
      float turn = grain(gl_FragCoord.xy) * 6.2831853;
      float closed = 0.0;
      const int SAMPLES = 14;
      for (int i = 0; i < SAMPLES; i++) {
        float reach = sqrt((float(i) + 0.5) / float(SAMPLES));
        float angle = float(i) * 2.3999632 + turn;
        vec2 uv = vUv + vec2(cos(angle), sin(angle)) * reach * spread * vec2(size.y / size.x, 1.0);
        vec3 there = place(uv) - here;
        float distance = length(there);
        float facing = max(0.0, dot(there / max(distance, 1e-3), normal) - 0.08);
        closed += facing * smoothstep(radius * 1.6, radius * 0.2, distance);
      }
      gl_FragColor = vec4(vec3(clamp(1.0 - closed * 2.4 / float(SAMPLES), 0.0, 1.0)), 1.0);
    }`)

  private readonly softenPass = pass({
    picture: { value: null }, depth: { value: null }, near: { value: 1 }, far: { value: 1 }, size: { value: new Vector2() },
  }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D picture;
    uniform sampler2D depth;
    uniform vec2 size;
    ${DEPTH}
    void main() {
      float here = viewDepth(texture2D(depth, vUv).r);
      float sum = 0.0, weight = 0.0;
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        vec2 uv = vUv + vec2(float(x), float(y)) / size;
        float w = exp(-abs(viewDepth(texture2D(depth, uv).r) - here) * 0.25);
        sum += texture2D(picture, uv).r * w;
        weight += w;
      }
      gl_FragColor = vec4(vec3(sum / weight), 1.0);
    }`)

  private readonly shrinkPass = pass({ picture: { value: null }, texel: { value: new Vector2() }, first: { value: 0 } }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D picture;
    uniform vec2 texel;
    uniform float first;
    vec3 tap(vec2 offset) {
      vec3 c = texture2D(picture, vUv + offset * texel).rgb;
      // weigh down single sparkles, or they flicker as the camera moves
      return first > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.25) : c;
    }
    void main() {
      vec3 sum = tap(vec2(0.0)) * 4.0;
      sum += tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
      sum += (tap(vec2(-2.0, 0.0)) + tap(vec2(2.0, 0.0)) + tap(vec2(0.0, -2.0)) + tap(vec2(0.0, 2.0))) * 0.5;
      gl_FragColor = vec4(sum / 10.0, 1.0);
    }`)

  private readonly growPass = pass({ picture: { value: null }, wide: { value: null }, texel: { value: new Vector2() } }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D picture;
    uniform sampler2D wide;
    uniform vec2 texel;
    void main() {
      vec3 sum = texture2D(wide, vUv).rgb * 4.0;
      for (int i = 0; i < 4; i++) {
        vec2 d = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(-1.0, 0.0) : i == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
        sum += texture2D(wide, vUv + d * texel).rgb * 2.0 + texture2D(wide, vUv + (d + d.yx) * texel).rgb;
      }
      gl_FragColor = vec4(texture2D(picture, vUv).rgb + sum / 16.0, 1.0);
    }`)

  private readonly defocusPass = pass({
    picture: { value: null }, size: { value: new Vector2() }, focus: { value: 1 }, strength: { value: 1 },
  }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D picture;
    uniform vec2 size;
    uniform float focus;
    uniform float strength;
    float circle(float z) { return clamp((abs(z - focus) - focus * 0.16) / z * strength, 0.0, 1.0); }
    void main() {
      vec4 here = texture2D(picture, vUv);
      float mine = circle(here.a);
      float reach = 13.0 * size.y / 540.0;
      vec3 sum = here.rgb;
      float weight = 1.0;
      for (int i = 0; i < 30; i++) {
        float r = sqrt((float(i) + 0.5) / 30.0);
        vec2 d = vec2(cos(float(i) * 2.3999632), sin(float(i) * 2.3999632)) * r;
        vec4 there = texture2D(picture, vUv + d * reach / size);
        // a sharp thing must not bleed into the blur behind it
        float theirs = there.a > here.a ? min(circle(there.a), mine) : circle(there.a);
        float w = smoothstep(0.0, 1.0, theirs * 1.6 - r + 0.35);
        sum += there.rgb * w;
        weight += w;
      }
      gl_FragColor = vec4(sum / weight, mine);
    }`)

  private readonly lensPass = pass({
    picture: { value: null }, glow: { value: null }, blurred: { value: null }, shade: { value: null },
    exposure: { value: 1 }, bloom: { value: 0 }, blur: { value: 0 }, occlusion: { value: 0 }, contrast: { value: 1 },
    saturation: { value: 1 }, time: { value: 0 }, aspect: { value: 1 },
  }, /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D picture;
    uniform sampler2D glow;
    uniform sampler2D blurred;
    uniform sampler2D shade;
    uniform float exposure, bloom, blur, occlusion, contrast, saturation, time, aspect;

    // agx, as in blender and filament: bright light fades to white instead of clipping to a flat colour
    vec3 curve(vec3 x) {
      vec3 x2 = x * x, x4 = x2 * x2;
      return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
    }
    vec3 print(vec3 c) {
      c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
               0.0784335999999992, 0.878468636469772, 0.0784336,
               0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
      c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
      c = curve(c);
      float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = pow(max(c, 0.0), vec3(contrast));
      c = grey + saturation * (c - grey);
      c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
               -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
               -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
      return clamp(c, 0.0, 1.0);
    }
    float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }

    void main() {
      vec3 c = texture2D(picture, vUv).rgb;
      if (blur > 0.0) {
        vec4 soft = texture2D(blurred, vUv);
        c = mix(c, soft.rgb, smoothstep(0.02, 0.3, soft.a));
      }
      c *= mix(1.0, texture2D(shade, vUv).r, occlusion);
      c = mix(c, texture2D(glow, vUv).rgb / 5.0, bloom);

      vec2 off = (vUv - 0.5) * vec2(min(aspect, 1.6), 1.0);
      c *= mix(1.0, 0.72, smoothstep(0.35, 1.05, length(off)));
      c = print(c * exposure);
      // a touch of grain also hides banding in smooth shadows
      c += (grain(gl_FragCoord.xy) - 0.5) * 0.014;
      gl_FragColor = vec4(c, 1.0);
    }`)

  constructor(renderer: WebGLRenderer, quality: Quality) {
    this.renderer = renderer
    this.quality = quality
    this.stage.add(this.quad)
    this.quad.frustumCulled = false
    this.resize(1, 1, quality)
  }

  resize(width: number, height: number, quality: Quality): void {
    this.quality = quality
    for (const target of [this.main, this.copy, this.occlusion, this.occlusionSoft, this.defocus, ...this.glow]) {
      target?.depthTexture?.dispose()
      target?.dispose()
    }
    for (const spare of Object.values(this.spares)) spare.dispose()
    this.spares = {}
    const half = [Math.max(1, width >> 1), Math.max(1, height >> 1)] as const

    this.main = new WebGLRenderTarget(width, height, {
      type: HalfFloatType, samples: quality.samples, depthTexture: new DepthTexture(width, height, FloatType),
    })
    this.main.depthTexture!.minFilter = this.main.depthTexture!.magFilter = NearestFilter
    this.copy = new WebGLRenderTarget(half[0], half[1], {
      type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
    })
    const plain = { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter } as const
    const small = quality.occlusion ? half : ([1, 1] as const)
    this.occlusion = new WebGLRenderTarget(small[0], small[1], { depthBuffer: false })
    this.occlusionSoft = new WebGLRenderTarget(small[0], small[1], { depthBuffer: false })
    this.defocus = quality.depthOfField ? new WebGLRenderTarget(half[0], half[1], plain) : new WebGLRenderTarget(1, 1, plain)
    this.glow = []
    for (let level = 1; level <= 5; level++) {
      this.glow.push(new WebGLRenderTarget(Math.max(1, width >> level), Math.max(1, height >> level), plain))
    }
    behind.size.value.set(width, height)
  }

  /** get the shaders ready that `thing` needs to be drawn as part of `scene` */
  compile(thing: Object3D, scene: Scene, camera: Camera): void {
    // a shader for a picture in memory is not the same as one for the screen
    this.renderer.setRenderTarget(this.main)
    this.renderer.compile(thing, camera, scene)
  }

  /** the same for the passes over the whole picture, also those that this quality does without */
  compilePasses(): void {
    for (const material of [this.copyPass, this.occlusionPass, this.softenPass, this.defocusPass, this.shrinkPass, this.growPass]) {
      this.quad.material = material
      this.compile(this.stage, this.stage, this.eye)
    }
  }

  /** `clear` says which clear layers have anything in them. an empty one would cost a slow device as much as a full one */
  render(scene: Scene, camera: PerspectiveCamera, time: number, clear: ClearLayers, onScreen = true): void {
    const { renderer, main } = this
    behind.viewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)

    renderer.autoClear = true
    renderer.shadowMap.needsUpdate = true
    this.draw(scene, camera, LAYER.solid)
    renderer.autoClear = false
    renderer.shadowMap.needsUpdate = false

    if (clear.fallen || clear.water || clear.sheet) this.photograph(camera)
    for (const layer of ['fallen', 'water'] as const) {
      if (!clear[layer]) continue
      this.draw(scene, camera, LAYER[layer])
      this.photograph(camera)
    }
    this.draw(scene, camera, LAYER.sheet, LAYER.spray)
    renderer.autoClear = true

    if (this.quality.occlusion) this.shade(camera)
    if (this.quality.depthOfField && this.lens.blur > 0) {
      this.photograph(camera)
      const { uniforms } = this.defocusPass
      uniforms.picture!.value = this.copy.texture
      uniforms.size!.value.set(this.copy.width, this.copy.height)
      uniforms.focus!.value = this.focus
      uniforms.strength!.value = this.lens.blur
      this.run(this.defocusPass, this.defocus)
    }
    this.bloom()

    const { uniforms } = this.lensPass
    uniforms.picture!.value = main.texture
    uniforms.glow!.value = this.glow[0]!.texture
    uniforms.blurred!.value = this.defocus.texture
    uniforms.shade!.value = this.occlusionSoft.texture
    uniforms.exposure!.value = this.lens.exposure
    uniforms.bloom!.value = this.lens.bloom
    uniforms.blur!.value = this.quality.depthOfField ? this.lens.blur : 0
    uniforms.occlusion!.value = this.quality.occlusion ? this.lens.occlusion : 0
    uniforms.contrast!.value = this.lens.contrast
    uniforms.saturation!.value = this.lens.saturation
    uniforms.time!.value = time % 10
    uniforms.aspect!.value = main.width / main.height
    if (onScreen) this.run(this.lensPass, null)
  }

  private draw(scene: Scene, camera: PerspectiveCamera, layer: number, along = layer): void {
    const { background } = scene
    // the sky belongs to the first layer only
    if (layer !== LAYER.solid) scene.background = null
    camera.layers.set(layer)
    camera.layers.enable(along)
    this.renderer.setRenderTarget(this.main)
    this.renderer.render(scene, camera)
    scene.background = background
  }

  /** keep a copy of the picture so far, with depth in the alpha channel */
  private photograph(camera: PerspectiveCamera): void {
    const { uniforms } = this.copyPass
    uniforms.picture!.value = this.main.texture
    uniforms.depth!.value = this.main.depthTexture
    uniforms.near!.value = camera.near
    uniforms.far!.value = camera.far
    this.run(this.copyPass, this.copy)
    behind.picture.value = this.copy.texture
  }

  private shade(camera: PerspectiveCamera): void {
    const size = [this.occlusion.width, this.occlusion.height] as const
    for (const { uniforms } of [this.occlusionPass, this.softenPass]) {
      uniforms.depth!.value = this.main.depthTexture
      uniforms.near!.value = camera.near
      uniforms.far!.value = camera.far
      uniforms.size!.value.set(...size)
    }
    this.occlusionPass.uniforms.projection!.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5])
    this.run(this.occlusionPass, this.occlusion)
    this.softenPass.uniforms.picture!.value = this.occlusion.texture
    this.run(this.softenPass, this.occlusionSoft)
  }

  private bloom(): void {
    let source = this.main
    this.glow.forEach((target, level) => {
      const { uniforms } = this.shrinkPass
      uniforms.picture!.value = source.texture
      uniforms.texel!.value.set(1 / source.width, 1 / source.height)
      uniforms.first!.value = level === 0 ? 1 : 0
      this.run(this.shrinkPass, target)
      source = target
    })
    // back up the chain, adding each wider glow to the next sharper one
    for (let level = this.glow.length - 2; level >= 0; level--) {
      const wide = this.glow[level + 1]!
      const target = this.glow[level]!
      const { uniforms } = this.growPass
      uniforms.wide!.value = wide.texture
      uniforms.texel!.value.set(1 / wide.width, 1 / wide.height)
      uniforms.picture!.value = null
      this.growPass.blending = NoBlending
      this.addInto(target)
    }
  }

  private addInto(target: WebGLRenderTarget): void {
    // read and write the same picture safely by going through the matching spare
    const spare = (this.spares[target.width] ??= new WebGLRenderTarget(target.width, target.height, {
      type: HalfFloatType, depthBuffer: false,
    }))
    if (spare.height !== target.height) spare.setSize(target.width, target.height)
    this.growPass.uniforms.picture!.value = target.texture
    this.run(this.growPass, spare)
    const at = this.glow.indexOf(target)
    this.glow[at] = spare
    this.spares[target.width] = target
  }

  private run(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.stage, this.eye)
  }
}

function pass(uniforms: ShaderMaterial['uniforms'], fragmentShader: string): ShaderMaterial {
  return new ShaderMaterial({
    uniforms, fragmentShader, vertexShader: FULLSCREEN, depthTest: false, depthWrite: false, toneMapped: false,
    blending: NoBlending,
  })
}
