import { expect, test } from 'vitest'
import { QualityKeeper } from '../src/client/render/quality.ts'

/** show enough frames of one length for the keeper to judge them `times` times */
const show = (keeper: QualityKeeper, frame: number, times = 1): void => {
  for (let n = 0; n < 45 * times; n++) keeper.watch(frame)
}

test('slow frames step the quality down, and then the resolution, to a limit', () => {
  const keeper = new QualityKeeper('high')
  show(keeper, 40)
  expect(keeper).toMatchObject({ quality: 'medium', scale: 1 })
  show(keeper, 40)
  expect(keeper).toMatchObject({ quality: 'low', scale: 1 })
  show(keeper, 40)
  expect(keeper.scale).toBeCloseTo(0.85)
  show(keeper, 40, 20)
  expect(keeper).toMatchObject({ quality: 'low', scale: 0.6 })
})

test('smooth frames raise it, but only after a while', () => {
  const keeper = new QualityKeeper('low')
  show(keeper, 16, 6)
  expect(keeper.quality).toBe('low')
  show(keeper, 16)
  expect(keeper.quality).toBe('medium')
})

test('it never goes back to a quality that was too slow', () => {
  const keeper = new QualityKeeper('high')
  show(keeper, 40)
  show(keeper, 16, 40)
  expect(keeper.quality).toBe('medium')
})

test('a few long frames, or a hidden tab, change nothing', () => {
  const keeper = new QualityKeeper('high')
  for (let n = 0; n < 200; n++) keeper.watch(n % 10 === 0 ? 60 : 16)
  for (let n = 0; n < 200; n++) keeper.watch(1000)
  expect(keeper.quality).toBe('high')
})
