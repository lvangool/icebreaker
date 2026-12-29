import { describe, expect, test } from 'vitest'
import { LARGE } from '../src/shared/layout.ts'
import { standingAfter } from '../src/shared/support.ts'
import { at, small } from './helpers.ts'

// the numbers in the research notes, for the paper model itself

describe('the paper model', () => {
  test('one block out drops nothing else', () => {
    for (const block of small) expect(standingAfter([block]).size).toBe(32)
  })

  test('36 of the 496 pairs drop something', () => {
    let falls = 0
    for (const a of small) for (const b of small) if (b > a && standingAfter([a, b]).size < 31) falls++
    expect(falls).toBe(36)
  })

  test('four small blocks are the least that can hold the penguin', () => {
    const strip = [at(0, 2), at(1, 2), at(4, 3), at(5, 3)]
    expect(standingAfter(small.filter((block) => !strip.includes(block))).has(LARGE)).toBe(true)
    for (const block of strip) {
      const rest = strip.filter((kept) => kept !== block)
      expect(standingAfter(small.filter((other) => !rest.includes(other))).has(LARGE)).toBe(false)
    }
  })
})
