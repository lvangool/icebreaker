import { describe, expect, test } from 'vitest'
import { BLOCKS, BODY_COUNT, LARGE, SHEET_Y } from '../src/shared/layout.ts'
import { Sheet, type SheetTuning } from '../src/shared/sheet.ts'
import { swingFor } from '../src/shared/swing.ts'
import { at, settle, small, standing } from './helpers.ts'

const sag = (sheet: Sheet, block: number): number => SHEET_Y - sheet.boxHeight(block)

function hit(sheet: Sheet, block: number, power: number, dx = 0, dz = 0): void {
  const { height, speed } = swingFor(power)
  sheet.hit(BLOCKS[block]!.x + dx, BLOCKS[block]!.z + dz, speed, height)
  settle(sheet)
}

function tapsToDrop(sheet: Sheet, block: number, power: number): number {
  let taps = 0
  while (sheet.present[block] && taps < 40) {
    hit(sheet, block, power)
    taps++
  }
  return taps
}

describe('an untouched sheet', () => {
  test.each([1, 2, 3, 4, 5, 6])('seed %i stands level, and does not creep', (seed) => {
    const sheet = new Sheet(seed)
    expect(standing(sheet)).toHaveLength(BODY_COUNT)
    const before = BLOCKS.map((block) => sag(sheet, block.index))
    expect(Math.max(...before)).toBeLessThan(0.6)

    for (let n = 0; n < 5; n++) {
      sheet.wake()
      settle(sheet)
    }
    for (const block of BLOCKS) expect(sag(sheet, block.index)).toBeCloseTo(before[block.index]!, 2)
  })

  test('the same seed gives the same sheet', () => {
    const [one, two] = [new Sheet(9), new Sheet(9)]
    hit(one, 7, 0.4)
    hit(two, 7, 0.4)
    expect(Array.from(one.position)).toEqual(Array.from(two.position))
  })
})

describe('taking blocks out', () => {
  test('one block out drops nothing else', () => {
    const sheet = new Sheet(21)
    const full = sheet.save()
    for (const block of small) {
      sheet.restore(full)
      sheet.remove(block)
      settle(sheet)
      expect(standing(sheet), `block ${block}`).toHaveLength(BODY_COUNT - 1)
    }
  })

  test('all four corner groups can go, and the cross still stands', () => {
    const sheet = new Sheet(22)
    for (const row of [0, 1, 4, 5]) for (const column of [0, 1, 4, 5]) {
      sheet.remove(at(column, row))
      settle(sheet)
    }
    expect(standing(sheet)).toHaveLength(17)
  })

  test.each([
    ['a straight strip', [at(0, 2), at(1, 2), at(4, 2), at(5, 2)]],
    ['a stepped strip', [at(0, 2), at(1, 2), at(4, 3), at(5, 3)]],
  ])('%s of four blocks holds the penguin, and any one of them is vital', (_, strip) => {
    const sheet = new Sheet(23)
    for (const block of small) {
      if (strip.includes(block)) continue
      sheet.remove(block)
      settle(sheet, 400)
    }
    expect(settle(sheet)).toBe(true)
    expect(sheet.present[LARGE]).toBe(1)

    const last = sheet.save()
    for (const block of strip) {
      sheet.restore(last)
      sheet.remove(block)
      settle(sheet)
      expect(sheet.present[LARGE], `without block ${block}`).toBe(0)
    }
  })
})

describe('coming to rest', () => {
  const takeOut = (seed: number, blocks: number[]): Sheet => {
    const sheet = new Sheet(seed)
    for (const block of blocks) {
      settle(sheet)
      sheet.remove(block)
    }
    return sheet
  }

  // in these sheets a wedged block keeps trembling, fast but by less than the width of a hair
  test.each([
    [4942, [3, 10, 16, 18, 21, 8, 26]],
    [2720, [23, 29, 19, 14, 17, 11, 2, 4]],
    [4230, [24, 27, 0, 11, 18, 22, 16, 23]],
    [3118, [1, 26, 10, 31, 14, 18, 8, 23]],
    [4958, [8, 24, 12, 17, 5, 22, 10, 31, 27]],
    [544, [14, 18, 13, 28, 16, 15, 20, 8, 2]],
  ])('seed %i rests although a block trembles in its place', (seed, blocks) => {
    expect(settle(takeOut(seed, blocks))).toBe(true)
  })

  test.each([
    [1383, [4, 14, 16, 25, 24, 23, 21, 13, 10, 26, 8]],
    [2579, [7, 12, 3, 28, 21, 11, 14, 26, 17]],
    [3057, [19, 30, 22, 21, 2, 11, 13, 28, 29]],
  ])('seed %i does not rest while a block still creeps', (seed, blocks) => {
    const sheet = takeOut(seed, blocks)
    const past: Float64Array[] = []
    for (let t = 0; t < 8000 && !sheet.asleep; t += 10) {
      past.push(Float64Array.from(sheet.position))
      sheet.advance(10)
    }
    expect(sheet.asleep).toBe(true)
    // 150 ms back, so within the 200 ms that the sheet watches before it rests
    const earlier = past.at(-15)!
    const crept = sheet.position.map((value, n) => (sheet.present[Math.floor(n / 3)] ? Math.abs(value - earlier[n]!) : 0))
    expect(Math.max(...crept)).toBeLessThan(0.1)
  })
})

describe('the mallet', () => {
  test('gentle taps sink a block bit by bit, and it takes several', () => {
    const sheet = new Sheet(31)
    hit(sheet, 7, 0)
    const first = sag(sheet, 7)
    hit(sheet, 7, 0)
    expect(first).toBeGreaterThan(0.5)
    expect(sag(sheet, 7)).toBeGreaterThan(first + 0.5)

    const taps = 2 + tapsToDrop(sheet, 7, 0)
    expect(taps).toBeGreaterThanOrEqual(4)
    expect(taps).toBeLessThanOrEqual(16)
  })

  test('a full swing goes straight through, wherever it lands', () => {
    const sheet = new Sheet(32)
    const full = sheet.save()
    for (const block of [at(0, 0), at(2, 0), at(1, 1), at(1, 2), at(5, 3)]) {
      sheet.restore(full)
      expect(tapsToDrop(sheet, block, 1)).toBe(1)
      expect(standing(sheet)).toHaveLength(BODY_COUNT - 1)
    }
  })

  test('a sunk block can still be reached', () => {
    const sheet = new Sheet(33)
    for (let n = 0; n < 3; n++) hit(sheet, 0, 0.1)
    const before = sag(sheet, 0)
    hit(sheet, 0, 0.1)
    expect(!sheet.present[0] || sag(sheet, 0) > before).toBe(true)
  })

  test('a hit on a seam disturbs the neighbour, a centred one does not', () => {
    const sheet = new Sheet(34)
    const full = sheet.save()
    const [block, neighbour] = [at(1, 1), at(0, 1)]
    hit(sheet, block, 0.3)
    const clean = sag(sheet, neighbour)
    sheet.restore(full)
    hit(sheet, block, 0.3, -13)
    expect(sag(sheet, neighbour)).toBeGreaterThan(clean + 0.5)
  })

  test('it reports where it landed and what fell', () => {
    const sheet = new Sheet(35)
    hit(sheet, 0, 1)
    const events = sheet.takeEvents()
    expect(events.map((event) => event.type).sort()).toEqual(['gone', 'hit'])
    expect(events.every((event) => event.block === 0)).toBe(true)
  })
})

describe('chance', () => {
  const steadyHand = { hitSpread: 0, aimSpread: 0 }
  const sagAfterOneTap = (tuning?: Partial<SheetTuning>): number => {
    const sheet = new Sheet(5, tuning)
    hit(sheet, 7, 0)
    return sag(sheet, 7)
  }

  test('a hit does not land exactly where and how it was meant to, but close', () => {
    const steady = sagAfterOneTap(steadyHand)
    const off = Math.abs(sagAfterOneTap() - steady)
    expect(off).toBeGreaterThan(0.001)
    expect(off).toBeLessThan(steady * 0.15)
  })

  test('it belongs to the sheet, so the same seed still gives the same game', () => {
    expect(sagAfterOneTap()).toBe(sagAfterOneTap())
  })
})
