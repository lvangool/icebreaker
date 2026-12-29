import { BLOCKS, BODY_COUNT, LARGE } from '../src/shared/layout.ts'
import { Sheet } from '../src/shared/sheet.ts'

/** let the ice come to rest. returns false if it never does */
export function settle(sheet: Sheet, longest = 1500): boolean {
  for (let t = 0; t < longest && !sheet.asleep; t += 10) sheet.advance(10)
  return sheet.asleep
}

export const standing = (sheet: Sheet): number[] =>
  Array.from({ length: BODY_COUNT }, (_, i) => i).filter((i) => sheet.present[i])

export const small = Array.from({ length: LARGE }, (_, i) => i)

export const at = (column: number, row: number): number =>
  BLOCKS.findIndex((block) => block.index !== LARGE && block.cells[0]![0] === column && block.cells[0]![1] === row)
