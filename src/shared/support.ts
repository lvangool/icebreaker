import { BLOCKS, CELL_TO_BLOCK, GRID } from './layout.ts'

// the paper model of the toy: a block stands if a wall or a standing block braces it on two opposite sides.
// only the tests use it, to check the simulated sheet.

const WALL = -2

function neighbour(column: number, row: number): number {
  if (column < 0 || column >= GRID || row < 0 || row >= GRID) return WALL
  return CELL_TO_BLOCK[row * GRID + column]!
}

/** the blocks that stay up, by the paper model, once `removed` are gone */
export function standingAfter(removed: Iterable<number>): Set<number> {
  const standing = new Set(BLOCKS.map((block) => block.index))
  for (const index of removed) standing.delete(index)

  const braces = (index: number): boolean => index === WALL || standing.has(index)

  let changed = true
  while (changed) {
    changed = false
    for (const block of BLOCKS) {
      if (!standing.has(block.index)) continue
      const columns = block.cells.map(([column]) => column)
      const rows = block.cells.map(([, row]) => row)
      const left = Math.min(...columns) - 1
      const right = Math.max(...columns) + 1
      const near = Math.max(...rows) + 1
      const far = Math.min(...rows) - 1

      const alongRow =
        rows.some((row) => braces(neighbour(left, row))) &&
        rows.some((row) => braces(neighbour(right, row)))
      const alongColumn =
        columns.some((column) => braces(neighbour(column, far))) &&
        columns.some((column) => braces(neighbour(column, near)))

      if (!alongRow && !alongColumn) {
        standing.delete(block.index)
        changed = true
      }
    }
  }
  return standing
}
