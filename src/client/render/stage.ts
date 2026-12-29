import {
  DirectionalLight, type Group, type Mesh, MeshPhysicalMaterial, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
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
import { QUALITIES, type Quality } from './quality.ts'
import { createTable } from './room.ts'
import { softenShadows } from './shadows.ts'
import { density, plastic } from './surface.ts'
import { BRIGHTEST, loadSurroundings } from './surroundings.ts'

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

  constructor(canvas: HTMLCanvasElement, quality: Quality['name']) {
    softenShadows()
    this.quality = QUALITIES[quality]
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
  }

  async show(id: LookId): Promise<boolean> {
    const turn = ++this.asked
    const look = LOOKS[id]
    const [{ picture, light }] = await Promise.all([loadSurroundings(this.renderer, look.place), this.build(look.place)])
    // another look was asked for while this one was loading
    if (turn !== this.asked) return false
    this.look = look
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
    return true
  }

  /** the arctic and the bar are only made when somebody asks for them */
  private build(place: Look['place']): Promise<void> {
    let building = this.built.get(place)
    if (!building) {
      building = (place === 'arctic' ? createArctic() : Promise.resolve(createBar())).then((scenery) => {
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
    this.sun.shadow.mapSize.setScalar(this.quality.shadowSize)
    this.sun.shadow.map?.dispose()
    this.sun.shadow.map = null
    this.blocks.setSteps(this.quality.iceSteps)
    this.coat()
    this.resize()
  }

  /** each extra coat on a material is light worked out twice, too much for a slow device */
  coat(): void {
    this.scene.traverse((thing) => {
      const { material } = thing as Mesh
      if (!(material instanceof MeshPhysicalMaterial)) return
      const full = (material.userData.coats ??= { clearcoat: material.clearcoat, sheen: material.sheen }) as { clearcoat: number; sheen: number }
      material.clearcoat = this.quality.coats ? full.clearcoat : 0
      material.sheen = this.quality.coats ? full.sheen : 0
    })
  }

  resize(): void {
    const canvas = this.renderer.domElement
    const [width, height] = [canvas.clientWidth || 1, canvas.clientHeight || 1]
    const ratio = Math.min(devicePixelRatio, this.quality.pixelRatio) * this.scale
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(width, height, false)
    this.pipeline.resize(Math.round(width * ratio), Math.round(height * ratio), this.quality)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  render(time: number): void {
    world.time.value = time
    this.pipeline.focus = this.camera.position.distanceTo(FOCUS) - 25
    this.camera.updateMatrixWorld()
    this.pipeline.render(this.scene, this.camera, time)
  }
}

const FOCUS = new Vector3(0, FRAME_HEIGHT, 0)
