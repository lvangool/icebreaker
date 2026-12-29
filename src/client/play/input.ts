import { Plane, type PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'
import { FRAME_HEIGHT, HALF_OPENING, PITCH } from '../../shared/layout.ts'
import { FULL_RAISE_MS } from '../../shared/swing.ts'

// mouse, touch and keys. press on the ice to raise the mallet, let go to strike: the longer the press, the
// harder the hit. slide off the ice to change your mind. anywhere else, the same press turns the camera.

export interface InputEvents {
  /** the pointer is over the ice, or null when it left */
  aim(at: { x: number; z: number } | null): void
  strike(at: { x: number; z: number }, power: number): void
  orbit(dx: number, dy: number): void
  zoom(factor: number): void
  recentre(): void
  /** any first touch: browsers only allow sound from here on */
  touched(): void
}

/** a click this short is the lightest tap there is */
const TAP_MS = 110
const EDGE = 8
/** how far a held press may slide off the ice before it is called off */
const LET_GO_EDGE = 26

export class Input {
  /** false while it is somebody else's turn: then every press turns the camera */
  mayStrike = false
  private readonly surface: HTMLElement
  private readonly camera: PerspectiveCamera
  private readonly events: InputEvents
  private readonly ray = new Raycaster()
  private readonly ice = new Plane(new Vector3(0, 1, 0), -FRAME_HEIGHT)
  private readonly pointers = new Map<number, { x: number; y: number }>()
  private press: { since: number; by: number | 'key'; x: number; z: number; off: boolean } | null = null
  private cursor = { x: -PITCH / 2, z: PITCH * 1.5 }
  /** where a mouse lies, on the screen. null when it is somewhere else, or when the arrow keys took over */
  private resting: { clientX: number; clientY: number } | null = null

  constructor(surface: HTMLElement, camera: PerspectiveCamera, events: InputEvents) {
    this.surface = surface
    this.camera = camera
    this.events = events
    surface.addEventListener('pointerdown', this.down)
    surface.addEventListener('pointermove', this.move)
    surface.addEventListener('pointerup', this.up)
    surface.addEventListener('pointercancel', this.cancel)
    surface.addEventListener('pointerleave', () => {
      this.resting = null
      if (!this.press) events.aim(null)
    })
    surface.addEventListener('wheel', this.wheel, { passive: false })
    surface.addEventListener('contextmenu', (event) => event.preventDefault())
    surface.addEventListener('dblclick', (event) => !this.onIce(event, EDGE) && events.recentre())
    window.addEventListener('keydown', this.keyDown)
    window.addEventListener('keyup', this.keyUp)
    window.addEventListener('blur', () => (this.press = null))
  }

  /** the camera moves by itself, and then a mouse that lies still points at another spot. a raised mallet stays put */
  follow(): void {
    if (this.resting && !this.press) this.events.aim(this.onIce(this.resting, EDGE))
  }

  /** how far the mallet is raised, 0 to 1 */
  get raise(): number {
    if (!this.press || this.press.off || !this.mayStrike) return 0
    return powerOf(performance.now() - this.press.since)
  }

  private readonly down = (event: PointerEvent): void => {
    this.events.touched()
    this.surface.setPointerCapture(event.pointerId)
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (this.pointers.size > 1) {
      // a second finger means zooming, not hitting
      this.press = null
      return
    }
    const at = this.onIce(event, EDGE)
    if (!this.mayStrike || !at || event.button !== 0) return
    this.press = { since: performance.now(), by: event.pointerId, ...at, off: false }
    this.events.aim(at)
  }

  private readonly move = (event: PointerEvent): void => {
    const before = this.pointers.get(event.pointerId)
    if (!before) {
      this.rest(event)
      this.events.aim(this.onIce(event, EDGE))
      return
    }
    const [dx, dy] = [event.clientX - before.x, event.clientY - before.y]
    if (this.pointers.size === 2) {
      const other = [...this.pointers].find(([id]) => id !== event.pointerId)![1]
      const [was, is] = [Math.hypot(before.x - other.x, before.y - other.y), Math.hypot(event.clientX - other.x, event.clientY - other.y)]
      if (was > 10 && is > 10) this.events.zoom(was / is)
      this.events.orbit(dx / 2, dy / 2)
    } else if (this.press?.by === event.pointerId) {
      const at = this.onIce(event, LET_GO_EDGE)
      this.press.off = !at
      if (at) Object.assign(this.press, at)
      this.events.aim(at)
    } else {
      this.resting = null
      this.events.orbit(dx, dy)
    }
    before.x = event.clientX
    before.y = event.clientY
  }

  private readonly up = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId)
    this.rest(event)
    if (this.press?.by !== event.pointerId) return
    this.release()
    // a finger that is gone points at nothing
    if (event.pointerType === 'touch') this.events.aim(null)
  }

  private rest({ pointerType, clientX, clientY }: PointerEvent): void {
    this.resting = pointerType === 'touch' ? null : { clientX, clientY }
  }

  private readonly cancel = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId)
    this.press = null
    this.events.aim(null)
  }

  private release(): void {
    const { press } = this
    this.press = null
    if (!press || press.off || !this.mayStrike) return
    this.events.strike(press, powerOf(performance.now() - press.since))
  }

  private readonly wheel = (event: WheelEvent): void => {
    event.preventDefault()
    this.events.zoom(Math.exp(Math.max(-60, Math.min(60, event.deltaY)) * 0.0022))
  }

  private readonly keyDown = (event: KeyboardEvent): void => {
    if (typing(event) || event.metaKey || event.ctrlKey || event.altKey) return
    const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const step = steps[event.key]
    if (step || event.key === ' ') this.resting = null
    if (step) {
      event.preventDefault()
      this.moveCursor(...step)
    } else if (event.key === ' ' && !event.repeat && this.mayStrike) {
      event.preventDefault()
      this.events.touched()
      this.press = { since: performance.now(), by: 'key', ...this.cursor, off: false }
      this.events.aim(this.cursor)
    } else if (event.key === 'Escape') this.press = null
  }

  private readonly keyUp = (event: KeyboardEvent): void => {
    if (event.key === ' ' && this.press?.by === 'key') this.release()
  }

  /** arrows follow the screen, whichever side the camera is on */
  private moveCursor(right: number, down: number): void {
    const turn = Math.round(Math.atan2(this.camera.position.x, this.camera.position.z) / (Math.PI / 2)) * (Math.PI / 2)
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    const most = HALF_OPENING - PITCH / 2
    const keep = (v: number): number => Math.max(-most, Math.min(most, v))
    this.cursor = { x: keep(this.cursor.x + (right * cos + down * sin) * PITCH), z: keep(this.cursor.z + (down * cos - right * sin) * PITCH) }
    if (this.press) Object.assign(this.press, this.cursor)
    this.events.aim(this.cursor)
  }

  private onIce(event: { clientX: number; clientY: number }, edge: number): { x: number; z: number } | null {
    const box = this.surface.getBoundingClientRect()
    SCREEN.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2)
    this.ray.setFromCamera(SCREEN, this.camera)
    if (!this.ray.ray.intersectPlane(this.ice, SPOT)) return null
    const most = HALF_OPENING + edge
    if (Math.abs(SPOT.x) > most || Math.abs(SPOT.z) > most) return null
    const keep = (v: number): number => Math.max(-HALF_OPENING + 1, Math.min(HALF_OPENING - 1, v))
    return { x: keep(SPOT.x), z: keep(SPOT.z) }
  }
}

const SCREEN = new Vector2()
const SPOT = new Vector3()
const powerOf = (held: number): number => Math.min(1, Math.max(0, (held - TAP_MS) / FULL_RAISE_MS))
const typing = (event: KeyboardEvent): boolean =>
  event.target instanceof HTMLElement && event.target.closest('input, textarea, button, a, [role="dialog"]') !== null
