import { describe, expect, it } from 'vitest'
import { stepAside } from '../src/client/play/camera.ts'

describe('watching the penguin under the frame', () => {
  it('stays where it is when nothing is in the way', () => {
    expect(stepAside({ x: 0, z: 0 }, 0)).toBe(0)
  })

  it('steps aside for a leg, by the shorter way', () => {
    // straight ahead of a penguin at the left stands the front left leg
    const turn = stepAside({ x: -90, z: 0 }, 0)
    expect(turn).toBeGreaterThan(0.2)
    expect(turn).toBeLessThan(0.9)
  })

  it('does not swing back and forth while the penguin moves a little', () => {
    const turn = stepAside({ x: -90, z: 0 }, 0)
    expect(stepAside({ x: -91, z: 1 }, 0, turn)).toBe(turn)
  })

  it('finds the best view it can when the penguin lies against a leg', () => {
    expect(Number.isFinite(stepAside({ x: -100, z: 98 }, 0))).toBe(true)
  })
})
