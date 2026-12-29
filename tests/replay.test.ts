import { Quaternion, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { Recorder, type Replay } from '../src/client/play/replay.ts'
import { damageTexture, repairAll, restoreDamage, saveDamage, strikeBlock, wear } from '../src/client/render/damage.ts'
import { BODY_COUNT, LARGE } from '../src/shared/layout.ts'
import type { GameEvent, Snapshot } from '../src/shared/protocol.ts'

const swing = (at: number): GameEvent => ({ type: 'swing', at, seat: 1, x: 40, z: -20, power: 0.6, surface: 113 })
const hit = (at: number): GameEvent => ({ type: 'hit', at, block: 3, x: 40, z: -20, strength: 0.8 })
const gone = (at: number, block: number): GameEvent =>
  ({ type: 'gone', at, block, position: [0, 0, 0], rotation: [0, 0, 0, 1], velocity: [0, 0, 0], spin: [0, 0, 0] })
const picture = (at: number): Snapshot =>
  ({ at, present: new Uint8Array(BODY_COUNT).fill(1), position: new Float32Array(BODY_COUNT * 3).fill(at), rotation: new Float32Array(BODY_COUNT * 4) })

/** a hit at `at` that brings the penguin down `later` ms after it */
function fall(recorder: Recorder, at: number, later = 500): void {
  for (let t = at - 600; t < at + later + 1200; t += 16) recorder.addSnapshot(picture(t))
  for (const event of [swing(at - 80), hit(at), gone(at + 200, 3), gone(at + later, LARGE)]) recorder.addEvent(event)
}
/** play it at 60 frames a second. returns what was shown, and how many real ms each took to come up */
function watch(replay: Replay): Array<{ type: string; after: number }> {
  const shown: Array<{ type: string; after: number }> = []
  for (let real = 0; !replay.over && real < 60_000; real += 16) replay.advance(16, ({ type }) => shown.push({ type, after: real }))
  return shown
}

describe('the replay of a fall', () => {
  test('there is none while the penguin stands, or when the hit was missed', () => {
    const recorder = new Recorder()
    expect(recorder.replay()).toBeNull()
    recorder.addSnapshot(picture(900))
    recorder.addEvent(gone(1000, LARGE))
    expect(recorder.replay()).toBeNull()
    recorder.addEvent(swing(2000))
    recorder.addEvent(hit(2080))
    expect(recorder.replay()).toBeNull()
  })

  test('it shows only the last hit, from just before it until the penguin is down', () => {
    const recorder = new Recorder()
    recorder.addEvent(swing(1000))
    recorder.addEvent(hit(1080))
    fall(recorder, 9000)
    const replay = recorder.replay()!
    expect(replay.now).toBeLessThan(8920)
    expect(replay.now).toBeGreaterThan(8000)
    expect(watch(replay).map(({ type }) => type)).toEqual(['swing', 'hit', 'gone', 'gone'])
    expect(replay.now).toBeGreaterThan(9500)
  })

  test('the hit and the fall are slow, and a long wait between them is not', () => {
    const recorder = new Recorder()
    fall(recorder, 9000, 4000)
    const replay = recorder.replay()!
    while (replay.now < 9000) replay.advance(16, () => {})
    expect(replay.pace).toBeLessThan(0.35)
    while (replay.now < 11_000) replay.advance(16, () => {})
    expect(replay.pace).toBe(1)
    while (replay.now < 13_000) replay.advance(16, () => {})
    expect(replay.pace).toBeLessThan(0.35)
  })

  test('it reads the ice as it was then', () => {
    const recorder = new Recorder()
    fall(recorder, 9000)
    const replay = recorder.replay()!
    while (replay.now < 9000) replay.advance(16, () => {})
    const place = new Vector3()
    expect(replay.read(0, place, new Quaternion())).toBe(true)
    expect(Math.abs(place.x - replay.now)).toBeLessThan(1)
  })

  test('skipping it still hands out everything that happened, once', () => {
    const recorder = new Recorder()
    fall(recorder, 9000)
    const replay = recorder.replay()!
    const shown: string[] = []
    while (replay.now < 9050) replay.advance(16, ({ type }) => shown.push(type))
    replay.finish(({ type }) => shown.push(type))
    replay.finish(({ type }) => shown.push(type))
    expect(shown).toEqual(['swing', 'hit', 'gone', 'gone'])
    expect(replay.over).toBe(true)
  })

  test('cards are not dealt a second time', () => {
    const recorder = new Recorder()
    fall(recorder, 9000)
    recorder.addEvent({ type: 'card', at: 9300, seat: 1, card: 4 })
    expect(watch(recorder.replay()!).some(({ type }) => type === 'card')).toBe(false)
  })
})

test('damage can be put back to how it was, even where the same spot was hit again', () => {
  repairAll()
  strikeBlock(7, 2, 3, 0.8, 11)
  const [saved, worn, picture_] = [saveDamage(), wear(7), Array.from(damageTexture.image.data as Float32Array)]
  strikeBlock(7, 2, 3, 0.9, 12)
  strikeBlock(8, 0, 0, 0.9, 13)
  restoreDamage(saved)
  expect(wear(7)).toBe(worn)
  expect(wear(8)).toBe(0)
  expect(Array.from(damageTexture.image.data as Float32Array)).toEqual(picture_)
  // and what was saved is a copy, so it can be used again
  strikeBlock(7, 2, 3, 0.9, 12)
  restoreDamage(saved)
  expect(Array.from(damageTexture.image.data as Float32Array)).toEqual(picture_)
})
