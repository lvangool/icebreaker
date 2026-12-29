import { MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three'
import { beforeEach, describe, expect, test } from 'vitest'
import { CameraRig } from '../src/client/play/camera.ts'
import { Hand } from '../src/client/play/hand.ts'
import { HANDLE, HEAD, Mallet } from '../src/client/render/mallet.ts'
import { FRAME_HEIGHT } from '../src/shared/layout.ts'
import { swingFor } from '../src/shared/swing.ts'

const [WIDTH, HEIGHT] = [1200, 750]
const FRAME = 1 / 60
let camera: PerspectiveCamera
let rig: CameraRig
let mallet: Mallet
let hand: Hand
let now = 0

beforeEach(() => {
  camera = new PerspectiveCamera(27, WIDTH / HEIGHT, 20, 6000)
  rig = new CameraRig(camera)
  rig.setView('play')
  rig.setSeat(0, true)
  look(900)
  const plastic = new MeshBasicMaterial()
  mallet = new Mallet(plastic, plastic)
  hand = new Hand(mallet, 0)
  hand.held = true
  now = 1000
})

function look(frames: number): void {
  for (let n = 0; n < frames; n++) rig.update(FRAME)
  camera.updateMatrixWorld()
}
function wait(seconds: number): void {
  for (let t = 0; t < seconds; t += FRAME) hand.update((now += FRAME * 1000), FRAME, camera.position)
}
/** where the middle of the lower face really is, as it is drawn */
function face(): Vector3 {
  mallet.group.updateMatrixWorld(true)
  return mallet.group.localToWorld(new Vector3(0, -HEAD / 2, -HANDLE))
}
const pixels = (place: Vector3): [number, number] => {
  const p = place.clone().project(camera)
  return [((p.x + 1) / 2) * WIDTH, ((1 - p.y) / 2) * HEIGHT]
}
/** from the pointer to the face of the mallet, in pixels. a block is about 80 wide */
const offBy = (x: number, z: number): number => {
  const [a, b] = [pixels(new Vector3(x, FRAME_HEIGHT, z)), pixels(face())]
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}
const SPOTS = [[-45, 45], [45, -45], [0, 75], [75, 0], [-75, -75]] as const

describe('the mallet in your own hand', () => {
  test('hangs right under the pointer, from wherever you look', () => {
    for (const [turn, tilt] of [[0, 0], [240, 0], [-300, 60], [0, -70]] as const) {
      rig.recentre()
      rig.orbit(turn, tilt)
      look(900)
      for (const [x, z] of SPOTS) {
        hand.aim = { x, z, raise: 0 }
        wait(2)
        expect(offBy(x, z)).toBeLessThan(7)
      }
    }
  })

  test('stays with a moving pointer, and does not swing past it', () => {
    hand.aim = { x: -75, z: 45, raise: 0 }
    wait(1)
    for (let x = -75; x <= 75; x += 5) {
      hand.aim = { x, z: 45, raise: 0 }
      wait(FRAME)
      expect(offBy(x, 45)).toBeLessThan(10)
    }
    wait(FRAME * 2)
    expect(offBy(75, 45)).toBeLessThan(8)
  })

  test('comes over quickly but not in one jump when the turn starts', () => {
    wait(0.5)
    hand.aim = { x: -45, z: 45, raise: 0 }
    const before = face()
    wait(FRAME)
    expect(face().distanceTo(before)).toBeLessThan(80)
    wait(0.35)
    expect(offBy(-45, 45)).toBeLessThan(10)
  })

  test('comes down where you let go, even when the pointer has moved on', () => {
    for (const power of [0, 0.4, 1]) {
      hand.aim = { x: -45, z: 45, raise: power }
      wait(1)
      hand.letGo({ x: -45, z: 45 }, power, now)
      hand.aim = { x: 60, z: -30, raise: 0 }
      wait(0.06)
      const { duration } = swingFor(power)
      const swing = { type: 'swing', at: now, seat: 0, x: -44, z: 46, power, surface: FRAME_HEIGHT } as const
      hand.strike(swing)
      let last = face()
      while (now + FRAME * 1000 < swing.at + duration) {
        wait(FRAME)
        // the hardest swing lands at 4.6 m/s, which is 77 mm in one frame. nothing may be quicker than that
        expect(face().distanceTo(last)).toBeLessThan(85)
        last = face()
      }
      hand.update(swing.at + duration - 0.01, 0.001, camera.position)
      expect(Math.hypot(hand.face.x + 44, hand.face.z - 46)).toBeLessThan(0.5)
      expect(hand.height).toBeLessThan(0.6)
      now = swing.at + duration
      wait(1)
    }
  })
})

test('a strike that the game refuses brings the mallet back to the pointer', () => {
  hand.aim = { x: -45, z: 45, raise: 0.5 }
  wait(1)
  hand.letGo({ x: -45, z: 45 }, 0.5, now)
  hand.aim = { x: 45, z: -45, raise: 0 }
  wait(0.5)
  expect(offBy(45, -45)).toBeGreaterThan(150)
  wait(1.5)
  expect(offBy(45, -45)).toBeLessThan(7)
})

test('the mallet of somebody on another device hangs straight above its spot', () => {
  hand.held = false
  hand.aim = { x: -45, z: 45, raise: 0 }
  wait(2)
  expect(Math.hypot(hand.face.x + 45, hand.face.z - 45)).toBeLessThan(0.5)
})
