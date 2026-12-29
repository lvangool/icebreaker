import { PerspectiveCamera } from 'three'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Input } from '../src/client/play/input.ts'

const newSurface = () => Object.assign(new EventTarget(), {
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }),
  setPointerCapture: () => {},
})
let surface: ReturnType<typeof newSurface>
let camera: PerspectiveCamera
let input: Input
let aimed: { x: number; z: number } | null
let struck: Array<{ x: number; z: number }>

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('HTMLElement', class {})
  camera = new PerspectiveCamera(27, 1, 20, 6000)
  lookFrom(0)
  aimed = null
  struck = []
  surface = newSurface()
  input = new Input(surface as unknown as HTMLElement, camera, {
    aim: (at) => (aimed = at), strike: (at) => struck.push({ x: at.x, z: at.z }),
    orbit: () => {}, zoom: () => {}, recentre: () => {}, touched: () => {},
  })
  input.mayStrike = true
})
afterEach(() => vi.unstubAllGlobals())

function lookFrom(angle: number): void {
  camera.position.set(Math.sin(angle) * 400, 480, Math.cos(angle) * 400)
  camera.lookAt(0, 114, 0)
  camera.updateMatrixWorld()
}
const point = (type: string, x: number, y: number, more = {}): void =>
  void surface.dispatchEvent(Object.assign(new Event(`pointer${type}`), { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y, ...more }))

test('a mouse that lies still keeps pointing at the same place on the screen while the camera turns', () => {
  point('move', 400, 560)
  const before = { ...aimed! }
  lookFrom(0.6)
  input.follow()
  const after = { ...aimed! }
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(10)
  point('move', 400, 560)
  expect(aimed).toEqual(after)
})

test('a raised mallet stays with its block, whatever the camera does', () => {
  point('move', 400, 560)
  point('down', 400, 560)
  const chosen = { ...aimed! }
  lookFrom(0.6)
  input.follow()
  expect(aimed).toEqual(chosen)
  point('up', 400, 560)
  expect(struck).toEqual([chosen])
})

test('a mouse that left the page is not followed', () => {
  point('move', 400, 560)
  point('leave', 400, 560)
  lookFrom(0.6)
  input.follow()
  expect(aimed).toBeNull()
})

test('a finger is not followed: it is only there while it presses', () => {
  point('move', 400, 560, { pointerType: 'touch' })
  const touched = { ...aimed! }
  lookFrom(0.6)
  input.follow()
  expect(aimed).toEqual(touched)
})

test('the arrow keys take over from the mouse, until it moves again', () => {
  point('move', 400, 560)
  const moused = { ...aimed! }
  window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowRight' }))
  const keyed = { ...aimed! }
  expect(keyed).not.toEqual(moused)
  input.follow()
  expect(aimed).toEqual(keyed)
  point('move', 400, 560)
  expect(aimed).toEqual(moused)
})

test('dragging the camera leaves the mallet alone, and afterwards it goes to the mouse', () => {
  input.mayStrike = false
  point('move', 400, 560)
  const before = { ...aimed! }
  point('down', 400, 560)
  point('move', 520, 520)
  input.follow()
  expect(aimed).toEqual(before)
  point('up', 520, 520)
  input.follow()
  expect(aimed).not.toEqual(before)
})
