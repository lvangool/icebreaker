import { Quaternion, Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Playback } from '../src/client/play/playback.ts'
import { BODY_COUNT } from '../src/shared/layout.ts'
import { type GameEvent, type GameState, packSnapshot } from '../src/shared/protocol.ts'

let clock = 0

beforeEach(() => {
  clock = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
})
afterEach(() => vi.restoreAllMocks())

/** every block at the same height, so a test can tell the pictures apart */
const picture = (at: number, height: number): ArrayBuffer => {
  const rotation = new Float64Array(BODY_COUNT * 4)
  for (let i = 0; i < BODY_COUNT; i++) rotation[i * 4 + 3] = 1
  return packSnapshot(at, { present: new Uint8Array(BODY_COUNT).fill(1), position: new Float64Array(BODY_COUNT * 3).fill(height), rotation })
}
const height = (playback: Playback): number => {
  const position = new Vector3()
  expect(playback.read(0, position, new Quaternion())).toBe(true)
  return position.y
}
const nothing = (): void => {}
const step = (playback: Playback, elapsed = 16): void => {
  clock += elapsed
  playback.advance(elapsed, nothing, nothing)
}
/** a steady game: one picture every 16 ms, whose height is its time */
const play = (playback: Playback, pictures: number, gameTime = 0): number => {
  for (let n = 0; n < pictures; n++) {
    gameTime += 16
    playback.addSnapshot(picture(gameTime, gameTime / 10))
    step(playback)
  }
  return gameTime
}
const hit = (at: number): GameEvent => ({ type: 'hit', at, block: 0, x: 0, z: 0, strength: 1 })

describe('the picture', () => {
  test('there is none before the first snapshot', () => {
    expect(new Playback(true).read(0, new Vector3(), new Quaternion())).toBe(false)
  })

  test('it runs just behind the game, and moves evenly between snapshots', () => {
    const playback = new Playback(true)
    const gameTime = play(playback, 20)
    expect(gameTime - playback.now).toBeGreaterThan(0)
    expect(gameTime - playback.now).toBeLessThan(60)
    expect(height(playback)).toBeCloseTo(playback.now / 10, 1)
  })

  test('a snapshot that arrives after a newer one is dropped', () => {
    const playback = new Playback(true)
    const gameTime = play(playback, 20)
    const before = height(playback)
    playback.addSnapshot(picture(gameTime - 8, 0))
    expect(height(playback)).toBe(before)
  })
})

describe('the clock', () => {
  test('a slow device does not run ahead of what it has been sent', () => {
    const playback = new Playback(true)
    let gameTime = 0
    for (let frame = 0; frame < 30; frame++) {
      for (let n = 0; n < 4; n++) playback.addSnapshot(picture((gameTime += 16), 0))
      step(playback, 64)
      // the newest picture is 64 ms old by now, less the time that playback holds back
      expect(playback.now).toBeLessThanOrEqual(gameTime + 64 - 26 + 1)
    }
  })

  test('slow motion falls behind, and is caught up with afterwards without a jump', () => {
    const playback = new Playback(true)
    let gameTime = play(playback, 20)
    playback.rate = 0.25
    gameTime = play(playback, 60, gameTime)
    const behind = gameTime - playback.now
    expect(behind).toBeGreaterThan(600)

    playback.rate = 1
    const before = playback.now
    gameTime = play(playback, 1, gameTime)
    expect(playback.now - before).toBeLessThan(30)
    gameTime = play(playback, 120, gameTime)
    expect(gameTime - playback.now).toBeLessThan(80)
  })

  test('after a long gap it goes straight to the present', () => {
    const playback = new Playback(true)
    let gameTime = play(playback, 20)
    clock += 5000
    gameTime = play(playback, 1, gameTime + 5000)
    expect(gameTime - playback.now).toBeLessThan(60)
  })

  test('an uneven connection is given more time than a steady one', () => {
    const lag = (late: (n: number) => number): number => {
      const playback = new Playback(false)
      for (let n = 0; n < 80; n++) {
        clock = 1000 + n * 16 + late(n)
        playback.addSnapshot(picture(n * 16, 0))
      }
      clock = 1000 + 80 * 16
      playback.advance(16, nothing, nothing)
      return 80 * 16 - playback.now
    }
    const steady = lag(() => 0)
    const uneven = lag((n) => (n % 4) * 25)
    expect(steady).toBeLessThan(60)
    expect(uneven).toBeGreaterThan(steady + 40)
  })
})

test('events and states come out once, in order, when the picture reaches them', () => {
  const playback = new Playback(true)
  const gameTime = play(playback, 20)
  const state = { phase: 'over' } as GameState
  const seen: string[] = []
  playback.addEvents([hit(gameTime + 5), hit(gameTime + 10)])
  clock += 12
  playback.addState(state)
  playback.advance(1, () => seen.push('early'), () => seen.push('early'))
  expect(seen).toEqual([])

  for (let n = 0; n < 6; n++) {
    clock += 16
    playback.advance(16, (event) => seen.push(`hit ${event.at - gameTime}`), (given) => seen.push(given.phase))
  }
  expect(seen).toEqual(['hit 5', 'hit 10', 'over'])
})
