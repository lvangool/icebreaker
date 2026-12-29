import {
  type BufferGeometry, DynamicDrawUsage, Group, InstancedMesh, type Material, Matrix4, MeshBasicMaterial, Quaternion,
  Vector3,
} from 'three'
import { BLOCK_HEIGHT, LARGE, PITCH, SMALL_COUNT } from '../../shared/layout.ts'
import { hollowBlock, solidBlock } from './geometry.ts'
import { type Cut, repairAll, strikeBlock } from './damage.ts'
import { createIceMaterial, giveSeeds, type IceLook, type IceMaterial, sieveShadow } from './ice.ts'
import { LAYER } from './pipeline.ts'
import { blockPlastic } from './surface.ts'

// all 33 blocks, drawn in one go per size. a block is either still in the sheet or has fallen, and the two
// groups are drawn at different times so that clear ice can show the fallen pieces behind it.

export type Substance = 'ice' | 'plastic'

const HALF = { small: PITCH / 2 - 0.12, large: PITCH - 0.12 }
const SIZE = {
  small: new Vector3(HALF.small, BLOCK_HEIGHT / 2, HALF.small),
  large: new Vector3(HALF.large, BLOCK_HEIGHT / 2, HALF.large),
}
const HIDDEN = new Matrix4().makeScale(0, 0, 0)

interface Batch {
  mesh: InstancedMesh
  /** draws nothing but a shadow, because the clear layers come too late to cast one */
  shade: InstancedMesh
}

class BlockSet {
  readonly group = new Group()
  private readonly batches: { small: Batch; large: Batch }
  private readonly layer: number
  private readonly here = new Set<number>()

  constructor(layer: number, geometry: Record<Substance, { small: BufferGeometry; large: BufferGeometry }>) {
    this.layer = layer
    const batch = (size: 'small' | 'large', count: number): Batch => {
      const mesh = new InstancedMesh(geometry.ice[size], undefined, count)
      const shade = new InstancedMesh(geometry.ice[size], new MeshBasicMaterial({ colorWrite: false, depthWrite: false }), count)
      shade.instanceMatrix = mesh.instanceMatrix
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      shade.customDepthMaterial = sieveShadow(0.55)
      shade.castShadow = true
      mesh.frustumCulled = shade.frustumCulled = false
      this.group.add(mesh, shade)
      return { mesh, shade }
    }
    this.batches = { small: batch('small', SMALL_COUNT), large: batch('large', 1) }
    for (let i = 0; i <= LARGE; i++) this.place(i, null)
  }

  dress(substance: Substance, geometry: { small: BufferGeometry; large: BufferGeometry }, materials: { small: Material; large: Material }): void {
    for (const size of ['small', 'large'] as const) {
      const { mesh, shade } = this.batches[size]
      mesh.geometry = shade.geometry = geometry[size]
      mesh.material = materials[size]
      mesh.layers.set(substance === 'ice' ? this.layer : LAYER.solid)
      mesh.castShadow = substance === 'plastic'
      mesh.receiveShadow = true
      shade.visible = substance === 'ice'
    }
  }

  get empty(): boolean {
    return this.here.size === 0
  }

  place(index: number, matrix: Matrix4 | null): void {
    if (matrix) this.here.add(index)
    else this.here.delete(index)
    const { mesh } = index === LARGE ? this.batches.large : this.batches.small
    mesh.setMatrixAt(index === LARGE ? 0 : index, matrix ?? HIDDEN)
    mesh.instanceMatrix.needsUpdate = true
  }
}

export class Blocks {
  readonly group = new Group()
  private readonly sheet: BlockSet
  private readonly fallen: BlockSet
  private readonly geometry: Record<Substance, { small: BufferGeometry; large: BufferGeometry }>
  private readonly ice: { small: IceMaterial; large: IceMaterial }
  private readonly plastic: { small: Material; large: Material }
  private readonly matrix = new Matrix4()
  private static readonly ONE = new Vector3(1, 1, 1)

  constructor(steps: number) {
    this.geometry = {
      ice: { small: solidBlock(HALF.small, BLOCK_HEIGHT), large: solidBlock(HALF.large, BLOCK_HEIGHT) },
      plastic: { small: hollowBlock(HALF.small, BLOCK_HEIGHT), large: hollowBlock(HALF.large, BLOCK_HEIGHT) },
    }
    this.sheet = new BlockSet(LAYER.sheet, this.geometry)
    this.fallen = new BlockSet(LAYER.fallen, this.geometry)
    this.group.add(this.sheet.group, this.fallen.group)

    const look: IceLook = { absorb: new Vector3(0.006, 0.0022, 0.0014), cloud: 1, frost: 1, cracks: 1 }
    this.ice = { small: createIceMaterial(SIZE.small, look, steps, 0), large: createIceMaterial(SIZE.large, look, steps, LARGE) }
    this.plastic = { small: blockPlastic(0), large: blockPlastic(LARGE) }
    this.freshen(1)
  }

  dress(substance: Substance, look?: IceLook): void {
    for (const set of [this.sheet, this.fallen]) {
      set.dress(substance, this.geometry[substance], substance === 'ice' ? this.ice : this.plastic)
    }
    if (!look) return
    for (const material of [this.ice.small, this.ice.large]) {
      material.look.absorb.value = look.absorb
      material.look.cloud.value = look.cloud
      material.look.frost.value = look.frost
      material.look.cracks.value = look.cracks
    }
  }

  setSteps(steps: number): void {
    for (const material of [this.ice.small, this.ice.large]) material.steps.value = steps
  }

  get anyFallen(): boolean {
    return !this.fallen.empty
  }

  /** new blocks for a new round, whole again */
  freshen(seed: number): void {
    for (const substance of ['ice', 'plastic'] as const) {
      giveSeeds(this.geometry[substance].small, SMALL_COUNT, seed)
      giveSeeds(this.geometry[substance].large, 1, seed + 1)
    }
    repairAll()
  }

  place(index: number, where: 'sheet' | 'fallen', position: Vector3, rotation: Quaternion): void {
    this.matrix.compose(position, rotation, Blocks.ONE)
    this.sheet.place(index, where === 'sheet' ? this.matrix : null)
    this.fallen.place(index, where === 'fallen' ? this.matrix : null)
  }

  hide(index: number): void {
    this.sheet.place(index, null)
    this.fallen.place(index, null)
  }

  /** knock a piece out of a block, at a point in its own coordinates */
  strike(index: number, x: number, z: number, strength: number, seed: number): Cut[] {
    return strikeBlock(index, x, z, strength, seed)
  }
}
