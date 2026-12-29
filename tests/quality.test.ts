import { afterEach, expect, test, vi } from 'vitest'
import { firstGuess, QualityKeeper } from '../src/client/render/quality.ts'

const WINDOW = 45

/** show enough frames of one length for the keeper to judge them `times` times. `weight` is ms for one picture */
const show = (keeper: QualityKeeper, frame: number, weight: number, times = 1): void => {
  for (let n = 0; n < WINDOW * times; n++) keeper.watch(frame, keeper.weighing ? weight : undefined)
  while (keeper.weighing) keeper.watch(frame, weight)
}

afterEach(() => vi.unstubAllGlobals())

test('heavy pictures step the quality down, and then the resolution, to a limit', () => {
  const keeper = new QualityKeeper('high')
  show(keeper, 40, 35)
  expect(keeper).toMatchObject({ quality: 'medium', scale: 1 })
  show(keeper, 40, 35)
  expect(keeper).toMatchObject({ quality: 'low', scale: 1 })
  show(keeper, 40, 35)
  expect(keeper.scale).toBeCloseTo(0.85)
  show(keeper, 40, 35, 20)
  expect(keeper).toMatchObject({ quality: 'low', scale: 0.6 })
})

test('a phone that saves its battery shows 30 frames a second, and that is no reason for a worse picture', () => {
  const keeper = new QualityKeeper('medium')
  show(keeper, 33.3, 6, 80)
  expect(keeper).toMatchObject({ quality: 'medium', scale: 1 })
})

test('a slow spell that the picture did not cause does not hide a heavy picture later on', () => {
  const keeper = new QualityKeeper('medium')
  show(keeper, 33.3, 6)
  show(keeper, 40, 35, 20)
  expect(keeper.quality).toBe('low')
})

test('smooth frames raise it, but only after a while', () => {
  const keeper = new QualityKeeper('low')
  show(keeper, 16, 4, 6)
  expect(keeper.quality).toBe('low')
  show(keeper, 16, 4)
  expect(keeper.quality).toBe('medium')
})

test('smooth frames do not raise it when there is no time to spare', () => {
  const keeper = new QualityKeeper('low')
  show(keeper, 16, 12, 40)
  expect(keeper.quality).toBe('low')
})

test('it never goes back to a quality that was too slow', () => {
  const keeper = new QualityKeeper('high')
  show(keeper, 40, 35)
  show(keeper, 16, 4, 40)
  expect(keeper.quality).toBe('medium')
})

test('a few long frames, or a hidden tab, change nothing', () => {
  const keeper = new QualityKeeper('high')
  for (let n = 0; n < 200; n++) keeper.watch(n % 10 === 0 ? 60 : 16)
  for (let n = 0; n < 200; n++) keeper.watch(1000)
  expect(keeper.quality).toBe('high')
  expect(keeper.weighing).toBe(false)
})

test('before the game starts it goes down until a picture is quick enough, and it may still climb back later', () => {
  const keeper = new QualityKeeper('high')
  keeper.settle(() => ({ high: 40, medium: 22, low: 9 })[keeper.quality])
  expect(keeper).toMatchObject({ quality: 'low', scale: 1 })
  show(keeper, 16, 4, 7)
  expect(keeper.quality).toBe('medium')
})

test('a phone starts at the best quality it can ever get, so it never has to climb during a game', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  expect(firstGuess()).toEqual({ start: 'medium', most: 'medium' })
  const keeper = new QualityKeeper('medium', 'medium')
  show(keeper, 16, 4, 40)
  expect(keeper.quality).toBe('medium')
})
