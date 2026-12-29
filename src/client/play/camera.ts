import { type PerspectiveCamera, Vector3 } from 'three'
import type { Seat } from '../../shared/protocol.ts'
import { Spring } from '../render/spring.ts'

// the camera floats around the ice. players can turn and zoom it, and it helps by itself: it moves to
// whoever has the turn, dips to watch the penguin fall, and shivers when the ice takes a hard hit.

export type View = 'menu' | 'play' | 'fall' | 'replay' | 'replay-fall'

const HOME = { elevation: 0.74, distance: 560 }
const AT_THE_ICE = new Vector3(0, 96, 0)

export class CameraRig {
  private readonly camera: PerspectiveCamera
  private readonly azimuth = new Spring(0.5, 0.42, 1)
  private readonly elevation = new Spring(0.42, 0.42, 1)
  private readonly distance = new Spring(760, 0.42, 1)
  private readonly target = { x: new Spring(0, 0.6, 1), y: new Spring(96, 0.6, 1), z: new Spring(0, 0.6, 1) }
  private view: View = 'menu'
  private home = 0
  /** what the player added by dragging and zooming */
  private readonly own = { azimuth: 0, elevation: 0, zoom: 1 }
  /** how far the camera has stepped aside so that no leg of the frame hides the penguin */
  private aside = 0
  /** lifts the picture, to keep the penguin clear of the box with the result */
  private readonly lift = new Spring(0, 0.6, 1)
  /** where the hit of a replay lands */
  private hit = { x: 0, z: 0 }
  /** the next picture jumps to its new place, like a cut in a film */
  private cut = false
  private shiver = 0
  private clock = 0

  constructor(camera: PerspectiveCamera) {
    this.camera = camera
  }

  setView(view: View): void {
    this.view = view
    this.aside = 0
    this.lift.target = 0
    if (view === 'menu') this.recentre()
  }

  /** from behind the penguin, looking at the hit that will bring it down */
  filmReplay(hit: { x: number; z: number }): void {
    this.setView('replay')
    this.recentre()
    this.hit = { x: hit.x, z: hit.z }
    this.cut = true
  }

  /** something is about to cover the bottom of the picture */
  makeRoomBelow(): void {
    this.lift.target = 0.1
  }

  /** two people at one screen sit side by side, so the camera only leans towards each of them */
  setSeat(seat: Seat, shared: boolean): void {
    const angle = shared ? (seat === 0 ? 0.3 : -0.3) : seat === 0 ? 0.22 : Math.PI + 0.22
    this.home = angle
  }

  orbit(dx: number, dy: number): void {
    this.own.azimuth -= dx * 0.0062
    this.own.elevation = Math.max(0.14, Math.min(1.46, HOME.elevation + this.own.elevation + dy * 0.005)) - HOME.elevation
  }

  zoom(factor: number): void {
    this.own.zoom = Math.max(0.42, Math.min(1.6, this.own.zoom * factor))
  }

  recentre(): void {
    Object.assign(this.own, { azimuth: 0, elevation: 0, zoom: 1 })
  }

  shake(strength: number): void {
    this.shiver = Math.min(1, this.shiver + strength)
  }

  update(dt: number, watch?: Vector3): void {
    this.clock += dt
    // tall, narrow screens need more distance to fit the whole board
    const fit = Math.max(1, 0.98 / this.camera.aspect)
    const { own, target } = this
    if (this.view === 'menu') {
      this.azimuth.target = this.home + Math.sin(this.clock * 0.07) * 0.85
      this.elevation.target = 0.4 + Math.sin(this.clock * 0.11) * 0.07
      this.distance.target = 640 * Math.max(1, 0.8 / this.camera.aspect)
      this.lookAt(0, 128, 0)
    } else if (this.view === 'fall' && watch) {
      const wanted = this.home + own.azimuth + 0.35
      this.aside = stepAside(watch, wanted, this.aside)
      this.azimuth.target = wanted + this.aside
      this.elevation.target = 0.26 + own.elevation * 0.5
      this.distance.target = 470 * Math.max(1, 0.75 / this.camera.aspect) * own.zoom
      this.lookAt(watch.x * 0.92, Math.max(26, watch.y * 0.7 + 14), watch.z * 0.92)
    } else if ((this.view === 'replay' || this.view === 'replay-fall') && watch) {
      const { hit } = this
      const narrow = Math.max(1, 0.8 / this.camera.aspect)
      // a little to one side, so the penguin does not stand in front of the mallet
      this.azimuth.target = Math.atan2(hit.x, hit.z) + Math.PI + 0.55
      if (this.view === 'replay') {
        this.elevation.target = 0.36
        this.distance.target = 330 * narrow
        this.lookAt(hit.x * 0.35, 128, hit.z * 0.35)
      } else {
        // and then look down after it, through the hole. it may drift off below, but the hole stays in view
        this.elevation.target = 0.98
        this.distance.target = 360 * narrow
        this.lookAt(watch.x * 0.25, 74, watch.z * 0.25)
      }
    } else {
      this.azimuth.target = this.home + own.azimuth
      this.elevation.target = HOME.elevation + own.elevation
      this.distance.target = HOME.distance * fit * own.zoom
      this.lookAt(AT_THE_ICE.x, AT_THE_ICE.y, AT_THE_ICE.z)
    }

    if (this.cut) {
      this.cut = false
      for (const spring of [this.azimuth, this.elevation, this.distance, target.x, target.y, target.z]) spring.set(spring.target)
    }
    const [a, e, d] = [this.azimuth.step(dt), this.elevation.step(dt), this.distance.step(dt)]
    this.shiver = Math.max(0, this.shiver - dt * 3.4)
    const s = this.shiver ** 2
    const at = AIM.set(
      target.x.step(dt) + Math.sin(this.clock * 71) * s * 2.6, target.y.step(dt) + Math.sin(this.clock * 83 + 1) * s * 3, target.z.step(dt),
    )
    at.y -= this.lift.step(dt) * d
    this.camera.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(d).add(at)
    this.camera.lookAt(at)
    // whoever aims in this frame looks through the new place already, not the one of the last picture
    this.camera.updateMatrixWorld()
  }

  private lookAt(x: number, y: number, z: number): void {
    this.target.x.target = x
    this.target.y.target = y
    this.target.z.target = z
  }
}

const AIM = new Vector3()

const LEG_FROM_MIDDLE = 100
/** half a leg and most of a penguin */
const CLEAR = 46
const SIDESTEP = 0.1

/** the smallest turn from an angle that gives a clear view of a spot under the frame. `now` is kept while it still does */
export function stepAside(spot: { x: number; z: number }, angle: number, now = 0): number {
  if (clearance(spot, angle + now) >= CLEAR) return now
  let best = now
  for (let n = 0; n * SIDESTEP <= Math.PI / 2; n++) {
    for (const turn of [n * SIDESTEP, -n * SIDESTEP]) {
      if (clearance(spot, angle + turn) >= CLEAR) return turn
      if (clearance(spot, angle + turn) > clearance(spot, angle + best)) best = turn
    }
  }
  return best
}

/** how close the line of sight to a spot passes by the nearest leg that stands in front of it */
function clearance(spot: { x: number; z: number }, angle: number): number {
  const [towardsX, towardsZ] = [Math.sin(angle), Math.cos(angle)]
  let nearest = Infinity
  for (const x of [-LEG_FROM_MIDDLE, LEG_FROM_MIDDLE]) {
    for (const z of [-LEG_FROM_MIDDLE, LEG_FROM_MIDDLE]) {
      const [dx, dz] = [x - spot.x, z - spot.z]
      if (dx * towardsX + dz * towardsZ > 0) nearest = Math.min(nearest, Math.abs(dx * towardsZ - dz * towardsX))
    }
  }
  return nearest
}
