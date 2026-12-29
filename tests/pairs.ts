import { expect, test } from 'vitest'
import { LARGE } from '../src/shared/layout.ts'
import { Sheet } from '../src/shared/sheet.ts'
import { standingAfter } from '../src/shared/support.ts'
import { settle, standing } from './helpers.ts'

/** take out every pair of blocks in this share, and compare what falls with the paper model */
export function comparePairs(share: number, shares: number): void {
  test(`pairs of gaps, part ${share + 1} of ${shares}: the simulation drops what the paper model drops`, () => {
    const sheet = new Sheet(11)
    const full = sheet.save()
    let count = 0
    for (let a = 0; a < LARGE; a++) {
      for (let b = a + 1; b < LARGE; b++) {
        if (count++ % shares !== share) continue
        sheet.restore(full)
        sheet.remove(a)
        sheet.remove(b)
        expect(settle(sheet), `blocks ${a} and ${b}: the ice comes to rest`).toBe(true)
        expect(standing(sheet), `blocks ${a} and ${b}`).toEqual([...standingAfter([a, b])].sort((x, y) => x - y))
      }
    }
  }, 120_000)
}
