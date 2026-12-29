import {
  DirectionalLight, type Group, type Material, Mesh, MeshPhysicalMaterial, type Object3D, PCFShadowMap, PerspectiveCamera,
  Points, Scene, Vector3, WebGLRenderer,
} from 'three'
import { FRAME_HEIGHT } from '../../shared/layout.ts'
import { createArctic } from './arctic.ts'
import { createBar } from './bar.ts'
import { Blocks } from './blocks.ts'
import { createToyFrame } from './frame.ts'
import { world } from './ice.ts'
import { LOOKS, type Look, type LookId } from './looks.ts'
import { Mallet } from './mallet.ts'
import { Pipeline } from './pipeline.ts'
import { onPhone, QUALITIES, type Quality } from './quality.ts'
import { createTable } from './room.ts'
import { softenShadows } from './shadows.ts'
import { density, mapsReady, plastic } from './surface.ts'
import { BRIGHTEST, fetchSurroundings, forgetSurroundings, loadSurroundings, type Surroundings } from './surroundings.ts'

/** everything that can be seen, and the camera that sees it */
export class Stage {
  readonly renderer: WebGLRenderer
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(27, 1, 20, 6000)
  readonly blocks: Blocks
  readonly mallets: [Mallet, Mallet]
  readonly sun = new DirectionalLight()
  look: Look = LOOKS.ice
  /** counts the looks that were asked for: only the last one may still come up */
  private asked = 0
  quality: Quality

  private readonly pipeline: Pipeline
  private readonly places: Record<Look['place'], Group[]>
  private readonly built = new Map<Look['place'], Promise<void>>([['room', Promise.resolve()]])
  private scale = 1
  /** what the scene is set up for now, with the light that belongs to it */
  private worn: { look: Look; surroundings: Surroundings } | null = null
  /** the size and quality that the canvas and the pictures behind it were made for */
  private fitted = ''
  /** varnish on wood and plastic, and the soft sheen of snow and down. fixed, because it takes other shaders */
  private readonly coats: boolean
  /** the look that is being brought in */
  private coming: Promise<boolean> | null = null
  /** counts how often the graphics chip was given back. nothing that was on there before is any good */
  private life = 0
  private lost = false
  /** the browser took the graphics chip away, or gave it back */
  onLost: (lost: boolean) => void = () => {}

  constructor(canvas: HTMLCanvasElement, quality: Quality['name']) {
    softenShadows()
    this.quality = QUALITIES[quality]
    this.coats = quality !== 'low' && !onPhone()
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.pipeline = new Pipeline(this.renderer, this.quality)

    this.blocks = new Blocks(this.quality.iceSteps)
    this.mallets = [
      new Mallet(plastic(0x1f8a4c, { roughness: 0.26 }), plastic(0x176b3b, { roughness: 0.42 })),
      new Mallet(plastic(0x6a35a8, { roughness: 0.26 }), plastic(0x522985, { roughness: 0.42 })),
    ]
    const frame = createToyFrame(plastic(0x2f9fc9, { roughness: 0.33 }))
    const table = createTable()
    this.places = { room: [table, frame], arctic: [], bar: [] }
    this.scene.add(this.blocks.group, ...this.mallets.map((mallet) => mallet.group), table, frame)

    this.sun.layers.enableAll()
    this.sun.castShadow = true
    this.scene.add(this.sun, this.sun.target)
    this.sun.target.position.set(0, FRAME_HEIGHT * 0.6, 0)
    this.useQuality(quality)
    this.pipeline.compilePasses()

    for (const [event, lost] of [['webglcontextlost', true], ['webglcontextrestored', false]] as const) {
      canvas.addEventListener(event, () => {
        this.lost = lost
        this.onLost(lost)
      })
    }
  }

  /** change to a look once all of it is ready. the look before it stays on the screen until then. false when another was picked */
  async show(id: LookId): Promise<boolean> {
    const coming = this.bring(LOOKS[id], ++this.asked)
    this.coming = coming
    try {
      return await coming
    } finally {
      if (this.coming === coming) this.coming = null
    }
  }

  private async bring(look: Look, turn: number): Promise<boolean> {
    const wanted = (): boolean => turn === this.asked
    while (wanted()) {
      const { life } = this
      const goOn = (): boolean => wanted() && !this.lost && life === this.life
      try {
        const [surroundings] = await Promise.all([loadSurroundings(this.renderer, look.place), this.build(look.place), mapsReady()])
        await this.prepare(look, surroundings, goOn)
        if (goOn()) {
          this.look = look
          this.wear(look, surroundings)
          // the first picture sends the textures over, and that takes a while. nobody has to look at a half finished one
          this.render(world.time.value, false)
          return true
        }
      } catch (error) {
        // without a graphics chip everything fails, and that is not the fault of this look
        if (goOn()) throw error
      }
      while (this.lost) await nextFrame()
    }
    return false
  }

  /** get a look ready that nobody asked for yet. its files always come in, the rest only as long as `free` says so */
  async rehearse(id: LookId, free: () => boolean): Promise<void> {
    const look = LOOKS[id]
    await Promise.all([fetchSurroundings(look.place), this.build(look.place)])
    const { life } = this
    // all light has the same shape, so any light will do for now
    if (this.worn) await this.prepare(look, this.worn.surroundings, () => free() && !this.lost && life === this.life)
  }

  /** after the browser has taken the graphics chip away, everything that was only on there has to be made again */
  async recover(): Promise<void> {
    this.life++
    forgetSurroundings()
    this.worn = null
    this.fitted = ''
    this.sun.shadow.map = null
    this.resize()
    this.pipeline.compilePasses()
    // a look that is on its way in starts over by itself
    while (this.coming) await this.coming.catch(() => {})
    if (!this.worn) await this.show(this.look.id)
  }

  /** build the shaders one by one with a picture in between, because some browsers stand still for each of them */
  private async prepare(look: Look, surroundings: Surroundings, goOn: () => boolean): Promise<void> {
    for (const thing of this.different()) {
      if (!goOn()) return
      const before = this.worn
      this.wear(look, surroundings)
      const started = performance.now()
      this.pipeline.compile(thing, this.scene, this.camera)
      if (before) this.wear(before.look, before.surroundings)
      if (performance.now() - started > 4) await nextFrame()
    }
    // `compileAsync` looks at the shader that a thing wears at the moment, and that is the old one again by now
    const programs = this.renderer.info.programs as unknown as Array<{ isReady(): boolean }>
    while (goOn() && !programs.every((program) => program.isReady())) await nextFrame()
  }

  /** one thing for each material in the scene */
  private different(): Object3D[] {
    const seen = new Set<Material | Material[]>()
    const things: Object3D[] = []
    this.scene.traverse((thing) => {
      if (!(thing instanceof Mesh || thing instanceof Points) || seen.has(thing.material)) return
      seen.add(thing.material)
      things.push(thing)
    })
    return things
  }

  private wear(look: Look, surroundings: Surroundings): void {
    this.worn = { look, surroundings }
    const { picture, light } = surroundings
    const { scene, sun } = this
    for (const [place, things] of Object.entries(this.places)) for (const thing of things) thing.visible = place === look.place
    this.blocks.dress(look.blocks, look.ice)
    this.coat()
    density.value = look.blocks === 'ice' ? 0.35 : 1

    scene.background = picture
    scene.environment = light
    scene.backgroundBlurriness = look.surroundings.blur
    scene.backgroundIntensity = look.surroundings.backdrop
    scene.environmentIntensity = look.surroundings.light
    // turn the capture until its window or its sun is where our lamp is
    const wanted = Math.atan2(look.sun.direction.z, look.sun.direction.x)
    const captured = (BRIGHTEST[look.place] - 0.5) * Math.PI * 2
    scene.backgroundRotation.y = scene.environmentRotation.y = captured - wanted + look.surroundings.turn

    sun.color.copy(look.sun.color)
    sun.intensity = look.sun.strength
    sun.position.copy(look.sun.direction).multiplyScalar(900).add(sun.target.position)
    sun.shadow.radius = look.sun.softness
    const { camera } = sun.shadow
    camera.left = camera.bottom = -330
    camera.right = camera.top = 330
    camera.near = 300
    camera.far = 1700
    camera.updateProjectionMatrix()
    sun.shadow.bias = -0.0006
    sun.shadow.normalBias = 0.7

    world.groundY.value = 0
    world.groundColor.value.copy(look.ground)
    Object.assign(this.pipeline.lens, look.lens)
  }

  /** the arctic and the bar are only made when somebody asks for them */
  private build(place: Look['place']): Promise<void> {
    let building = this.built.get(place)
    if (!building) {
      building = (place === 'arctic' ? createArctic() : Promise.resolve(createBar())).then(async (scenery) => {
        await mapsReady()
        // it waits out of sight until its look is worn
        scenery.visible = false
        this.places[place].push(scenery)
        this.scene.add(scenery)
      })
      this.built.set(place, building)
      // a failed download may be tried again
      building.catch(() => this.built.delete(place))
    }
    return building
  }

  useQuality(name: Quality['name'], scale = 1): void {
    this.quality = QUALITIES[name]
    this.scale = scale
    const { shadow } = this.sun
    if (shadow.mapSize.x !== this.quality.shadowSize) {
      shadow.mapSize.setScalar(this.quality.shadowSize)
      shadow.map?.dispose()
      shadow.map = null
    }
    this.blocks.setSteps(this.quality.iceSteps)
    this.resize()
  }

  /** leave the coats off whatever is in the scene now, on a device that does without */
  coat(): void {
    if (this.coats) return
    this.scene.traverse((thing) => {
      const { material } = thing as Mesh
      if (material instanceof MeshPhysicalMaterial) material.clearcoat = material.sheen = 0
    })
  }

  /** this wipes the picture, so only do it right before the next one is drawn */
  resize(): void {
    const canvas = this.renderer.domElement
    const [width, height] = [canvas.clientWidth || 1, canvas.clientHeight || 1]
    const ratio = Math.min(devicePixelRatio, this.quality.pixelRatio) * this.scale
    const fitting = [width, height, ratio, this.quality.name].join(' ')
    if (fitting === this.fitted) return
    this.fitted = fitting
    this.renderer.setDrawingBufferSize(width, height, ratio)
    this.pipeline.resize(Math.round(width * ratio), Math.round(height * ratio), this.quality)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  render(time: number, onScreen = true): void {
    world.time.value = time
    this.pipeline.focus = this.camera.position.distanceTo(FOCUS) - 25
    this.camera.updateMatrixWorld()
    const icy = this.look.blocks === 'ice'
    const clear = { fallen: icy && this.blocks.anyFallen, water: this.look.place === 'arctic', sheet: icy }
    this.pipeline.render(this.scene, this.camera, time, clear, onScreen)
  }

  /** draw a picture and wait until it is done. says how many ms that took */
  weigh(time: number): number {
    const started = performance.now()
    this.render(time)
    const gl = this.renderer.getContext()
    // reading a pixel back is the only way to be sure that the graphics chip is done
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    return performance.now() - started
  }
}

const FOCUS = new Vector3(0, FRAME_HEIGHT, 0)

/** a hidden page draws no frames, but it may go on loading */
function nextFrame(): Promise<void> {
  return new Promise((done) => {
    requestAnimationFrame(() => done())
    setTimeout(done, 120)
  })
}
