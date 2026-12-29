import { Color, Quaternion, Vector3 } from 'three'
import { BLOCK_HEIGHT, blockAt, BLOCKS, BODY_COUNT, FRAME_HEIGHT, HALF_OPENING, LARGE, SHEET_Y, SMALL_COUNT } from '../../shared/layout.ts'
import type { DealtCard } from '../../shared/dive-bar.ts'
import { type GameEvent, other, type Seat } from '../../shared/protocol.ts'
import { BIRD, Debris, type Ground, type Impact } from '../debris.ts'
import { ripple } from '../render/arctic.ts'
import { createSnowfall, type Floor, Powder, Splinters, spread } from '../render/chips.ts'
import { type Damage, restoreDamage, saveDamage, wear } from '../render/damage.ts'
import { RIM_HALF, RIM_TOP } from '../render/frame.ts'
import { world } from '../render/ice.ts'
import type { LookId } from '../render/looks.ts'
import { Marker } from '../render/marker.ts'
import { loadPenguin } from '../render/penguin-model.ts'
import { MIDDLE, Penguin } from '../render/penguin.ts'
import type { Stage } from '../render/stage.ts'
import { cover } from '../render/surface.ts'
import type { Sound } from '../sound.ts'
import type { CameraRig } from './camera.ts'
import { Hand } from './hand.ts'
import { Patter } from './patter.ts'
import { type Film, slowMotion } from './film.ts'

// puts the game on stage: turns snapshots and events into movement, flying ice, sound and a worried penguin.

export const SEAT_COLOR = [new Color(0.16, 0.85, 0.42), new Color(0.62, 0.3, 1)] as const
const SLOW_SECONDS = 1.25
const LEVEL = new Quaternion()

interface Lying {
  index: number
  position: Vector3
  rotation: Quaternion
}

/** what a hit changes for good. loose chips are not kept: a replay starts on clean ice */
interface Scene {
  damage: Damage
  gone: Uint8Array
  lying: Lying[]
}

export class Theatre {
  readonly stage: Stage
  readonly hands: [Hand, Hand]
  readonly marker = new Marker()
  readonly penguin: Penguin
  private readonly patter = new Patter()
  /** the penguin says something */
  onSay: (text: string, seconds: number) => void = () => {}
  /** the live game, or a replay of its last moments */
  playback: Film | null = null

  private readonly debris: Debris
  private readonly sound: Sound
  private readonly rig: CameraRig
  private readonly splinters = new Splinters()
  private readonly powder = new Powder()
  private readonly snowfall = createSnowfall(world.time)
  private standing = SMALL_COUNT
  private wasRecovered = false
  /** how things were just before the last swing */
  private beforeSwing: Scene | null = null
  private readonly gone = new Uint8Array(BODY_COUNT)
  private readonly position = Array.from({ length: BODY_COUNT }, () => new Vector3())
  private readonly rotation = Array.from({ length: BODY_COUNT }, () => new Quaternion())
  private readonly footing = { position: new Vector3(), rotation: new Quaternion() }
  private readonly bird = new Vector3()
  private readonly head = new Vector3()
  private slowFor = 0
  private lastCreak = 0
  private clock = 0

  static async create(stage: Stage, sound: Sound, rig: CameraRig): Promise<Theatre> {
    const [model, debris] = await Promise.all([loadPenguin(), Debris.create('table')])
    return new Theatre(stage, sound, rig, new Penguin(model), debris)
  }

  private constructor(stage: Stage, sound: Sound, rig: CameraRig, penguin: Penguin, debris: Debris) {
    this.stage = stage
    this.sound = sound
    this.rig = rig
    this.penguin = penguin
    this.debris = debris
    this.hands = [new Hand(stage.mallets[0], 0), new Hand(stage.mallets[1], 1)]
    stage.scene.add(penguin.model.group, this.splinters.group, this.powder.points, this.snowfall, this.marker.mesh)
    debris.onImpact = (impact) => this.land(impact)
    penguin.onSound = (name, strength) => sound.bird(name, strength)
    this.patter.onSay = (text, seconds) => {
      penguin.talk(seconds)
      this.onSay(text, seconds)
    }
    this.splinters.onTick = (speed, x) => sound.tick(speed, x)
    penguin.sights = [vector(), vector(), stage.camera.position]
    stage.coat()
    this.fit()
    this.newRound(1)
  }

  get icy(): boolean {
    return this.stage.look.blocks === 'ice'
  }

  /** false when another look was picked before this one was ready */
  async setLook(id: LookId): Promise<boolean> {
    if (!(await this.stage.show(id))) return false
    this.sound.setLook(id)
    const arctic = id === 'arctic'
    this.snowfall.visible = arctic
    this.penguin.hungover = id === 'bar'
    this.penguin.model.setTie(id === 'bar')
    this.splinters.afloat = arctic
    if (!this.icy) this.splinters.clear()
    this.moveGround(this.ground)
    this.fit()
    return true
  }

  /** after a change of size or quality */
  fit(): void {
    const { look, renderer, quality } = this.stage
    this.penguin.model.setShells(quality.featherShells)
    this.powder.setLight(look.place === 'arctic' ? new Color(1.25, 1.32, 1.42) : new Color(0.86, 0.9, 0.95), renderer.domElement.height)
  }

  newRound(seed: number): void {
    this.gone.fill(0)
    this.debris.reset(this.ground)
    this.splinters.clear()
    this.stage.blocks.freshen(seed)
    this.penguin.reset()
    this.slowFor = 0
    this.beforeSwing = null
    this.patter.silent = false
  }

  /** put everything back to how it was before the last swing, to show it again. false when that is not known */
  rewind(): boolean {
    const { beforeSwing } = this
    if (!beforeSwing) return false
    this.gone.set(beforeSwing.gone)
    restoreDamage(beforeSwing.damage)
    this.debris.reset(this.ground)
    for (const { index, position, rotation } of beforeSwing.lying) this.debris.drop(index, position, rotation, vector(), vector())
    this.splinters.clear()
    this.penguin.reset()
    this.slowFor = 0
    // until the next round: it gets up once more after the replay, and has complained about that already
    this.patter.silent = true
    return true
  }

  private get replaying(): boolean {
    return this.playback !== null && this.playback.pace !== null
  }

  private get ground(): Ground {
    return this.stage.look.place === 'arctic' ? 'water' : 'table'
  }

  /** the same pieces on a different floor: let them drop a little onto the new one */
  private moveGround(ground: Ground): void {
    const lying = this.lying()
    this.debris.reset(ground)
    for (const { index, position, rotation } of lying) {
      const y = ground === 'water' ? -6 : Math.max(position.y, 0) + 22
      this.debris.drop(index, position.setY(y), rotation, vector(), vector())
    }
    if (this.gone[LARGE]) {
      if (!this.debris.pieces.has(BIRD)) this.debris.drop(BIRD, this.footing.position.clone().setY(ground === 'water' ? -4 : 40), new Quaternion(), vector(), vector())
      this.penguin.reset()
      this.penguin.startFalling()
      if (ground === 'water') this.penguin.splash()
    }
  }

  private lying(): Lying[] {
    return [...this.debris.pieces.values()].map((piece) => {
      const [position, rotation] = [new Vector3(), new Quaternion()]
      this.debris.place(piece, position, rotation)
      return { index: piece.index, position, rotation }
    })
  }

  /** what comes with the dive bar: the penguin talks, and some blocks hold a card */
  visitBar(inside: boolean, cards: DealtCard[]): void {
    this.patter.visitBar(inside)
    // an unsigned number, because the last block uses the highest of the 32 bits
    world.cards.value = inside ? cards.reduce((bits, { block }) => bits | (1 << block), 0) >>> 0 : 0
  }

  isStanding(block: number): boolean {
    return block >= 0 && !this.gone[block] && (this.playback?.isPresent(block) ?? true)
  }

  blockPlace(block: number): { position: Vector3; rotation: Quaternion } {
    return { position: this.position[block]!, rotation: this.rotation[block]! }
  }

  onEvent(event: GameEvent): void {
    switch (event.type) {
      case 'swing':
        if (!this.replaying) this.beforeSwing = { damage: saveDamage(), gone: this.gone.slice(), lying: this.lying() }
        this.hands[event.seat].strike(event)
        this.sound.swing(event.power)
        return
      case 'hit':
        this.hit(event)
        return
      case 'gone':
        this.drop(event)
        return
      case 'card':
        this.patter.card()
    }
  }

  private hit({ at, block, x, z, strength }: Extract<GameEvent, { type: 'hit' }>): void {
    const spec = BLOCKS[block]!
    const position = this.position[block]!
    const worn = wear(block)
    // everyone derives the same breaks from the same hit
    const cuts = this.stage.blocks.strike(block, x - spec.x, z - spec.z, strength, Math.floor(at * 7) + block * 7919)
    this.sound.hit(strength, worn, x)
    this.splinters.jolt(block, strength)
    if (this.icy) {
      this.splinters.burst(cuts, strength, position, this.rotation[block]!, this.stage.quality.name === 'low' ? 0.5 : 1)
      this.powder.puff(SPOT.set(x, position.y + BLOCK_HEIGHT / 2 + 1, z), strength)
    }
    this.penguin.jolt(strength, x, z)
    this.patter.hit(strength)
    this.rig.shake(strength * 0.55)
  }

  private drop(event: Extract<GameEvent, { type: 'gone' }>): void {
    const i = event.block
    this.gone[i] = 1
    const position = new Vector3(...event.position)
    const rotation = new Quaternion(...event.rotation).normalize()
    const [velocity, spin] = [new Vector3(...event.velocity), new Vector3(...event.spin)]
    this.debris.drop(i, position, rotation, velocity, spin)
    if (this.icy) this.powder.puff(SPOT.copy(position), 0.25)
    if (i !== LARGE) {
      this.sound.crackle(0.5, position.x / 260)
      // they were counted before this block went
      this.patter.drop(this.standing - 1)
      return
    }
    // the moment everything was about: let it last
    this.sound.collapse()
    const up = new Vector3(0, BLOCK_HEIGHT / 2 + MIDDLE, 0).applyQuaternion(rotation)
    const lean = new Vector3(spread(0.003), 0, spread(0.003)).applyQuaternion(rotation)
    this.debris.drop(BIRD, up.add(position), rotation, velocity, spin.clone().multiplyScalar(0.5).add(lean))
    this.penguin.startFalling()
    this.patter.fall()
    if (!this.replaying) this.slowFor = SLOW_SECONDS
    this.rig.setView(this.replaying ? 'replay-fall' : 'fall')
  }

  private land({ kind, index, position, strength }: Impact): void {
    const heavy = index === LARGE ? 2.6 : index === BIRD ? 1.4 : 1
    if (index === BIRD) {
      if (kind === 'splash') this.penguin.splash()
      else if (this.ground === 'table') this.penguin.land()
      this.sound.land(kind === 'splash' ? 'splash' : 'ground', strength * 0.6, position.x, heavy)
    } else this.sound.land(kind, strength, position.x, heavy)

    if (kind === 'splash') {
      const force = Math.min(1.2, 0.45 + strength * 0.4) * Math.cbrt(heavy)
      this.powder.splash(position.x, position.z, force, index === LARGE ? 26 : 13)
      ripple(position.x, position.z, force)
    } else if (this.icy && index !== BIRD && strength > 0.55) {
      this.splinters.scatter(position, Math.round(3 + strength * 6), 240 + strength * 260)
      if (strength > 0.9) this.powder.puff(SPOT.copy(position).setY(Math.max(2, position.y - 12)), Math.min(0.5, strength * 0.3))
    }
  }

  /** `dt` in real seconds. returns how much time passed in the game's own world */
  update(dt: number, active: Seat | null): number {
    this.slowFor = Math.max(0, this.slowFor - dt)
    const slowed = this.slowFor > 0 ? slowMotion(1 - this.slowFor / 0.45) : 1
    if (this.playback) this.playback.rate = slowed
    const tempo = this.playback?.pace ?? slowed
    const step = dt * tempo
    this.clock += step

    this.placeSheet(step)
    this.debris.advance(step)
    for (const piece of this.debris.pieces.values()) {
      if (piece.index === BIRD) continue
      this.debris.place(piece, PLACE, TURN)
      this.stage.blocks.place(piece.index, 'fallen', PLACE, TURN)
    }
    this.splinters.update(step, this.floor)
    this.powder.update(step)
    this.movePenguin(step, active)
    this.patter.update(dt, active !== null, this.penguin.doomed)
    return step
  }

  /** where the penguin is, for the camera */
  get birdPlace(): Vector3 {
    return this.bird.copy(this.footing.position)
  }

  /** just over its head, for the words it says */
  get birdHead(): Vector3 {
    this.penguin.model.bones.head.getWorldPosition(this.head)
    return this.head.setY(this.head.y + 13)
  }

  private placeSheet(dt: number): void {
    let standing = 0
    let slid = 0
    let slidAt = 0
    for (let i = 0; i < BODY_COUNT; i++) {
      const [position, rotation] = [this.position[i]!, this.rotation[i]!]
      const before = position.y
      if (!this.playback?.read(i, position, rotation)) {
        position.set(BLOCKS[i]!.x, SHEET_Y, BLOCKS[i]!.z)
        rotation.copy(LEVEL)
      }
      if (this.isStanding(i)) {
        this.stage.blocks.place(i, 'sheet', position, rotation)
        const drop = before - position.y
        if (drop > slid && drop < 5) [slid, slidAt] = [drop, position.x]
        if (i < SMALL_COUNT) standing++
      } else if (!this.debris.pieces.has(i)) this.stage.blocks.hide(i)
    }
    this.standing = standing
    cover.value += (standing / SMALL_COUNT - cover.value) * Math.min(1, dt * 6)
    if (slid > 0.16 && this.clock - this.lastCreak > 0.11) {
      this.lastCreak = this.clock
      this.sound.creak(Math.min(1, slid * 1.4), slidAt)
    }
  }

  private movePenguin(dt: number, active: Seat | null): void {
    const { penguin, footing } = this
    if (penguin.mode === 'rising') this.debris.release(BIRD)
    // it may come down so softly, or on a floating block, that no bump was felt
    if (penguin.mode === 'falling' && penguin.sinceChange > 2) {
      if (this.ground === 'water') penguin.splash()
      else penguin.land()
    }
    const body = this.debris.pieces.get(BIRD)
    if (body) this.debris.place(body, footing.position, footing.rotation)
    else if (penguin.mode === 'standing') {
      footing.rotation.copy(this.rotation[LARGE]!)
      footing.position.set(0, BLOCK_HEIGHT / 2, 0).applyQuaternion(footing.rotation).add(this.position[LARGE]!)
    }
    const seat = active ?? 0
    const [near, far] = [this.hands[seat], this.hands[other(seat)]]
    penguin.sights[0]!.set(near.face.x, near.face.y + 25, near.face.z)
    penguin.sights[1]!.set(far.face.x, far.face.y + 25, far.face.z)
    penguin.threat = active !== null && near.aim ? near.aim.raise : 0
    penguin.update(dt, footing)
    // time to complain: back on its feet, or paddling about
    const recovered = penguin.mode === 'landed' || (penguin.mode === 'swimming' && penguin.sinceChange > 1.5)
    if (recovered && !this.wasRecovered) this.patter.landed()
    this.wasRecovered = recovered
  }

  /** what a splinter at (x, z) would land on */
  private readonly floor: Floor = (x, z) => {
    const out = Math.max(Math.abs(x), Math.abs(z))
    if (out < HALF_OPENING) {
      const block = blockAt(x, z)
      if (this.isStanding(block)) {
        FLOOR.height = this.position[block]!.y + BLOCK_HEIGHT / 2
        FLOOR.block = block
        return FLOOR
      }
    } else if (out < RIM_HALF - 2) {
      FLOOR.height = this.ground === 'water' ? FRAME_HEIGHT + 1.5 : RIM_TOP
      FLOOR.block = -2
      return FLOOR
    }
    FLOOR.height = 0
    FLOOR.block = -1
    return FLOOR
  }
}

const FLOOR = { height: 0, block: -1 }
const SPOT = new Vector3()
const PLACE = new Vector3()
const TURN = new Quaternion()
const vector = (): Vector3 => new Vector3()
