// the board: a 6 x 6 grid with 32 small blocks and one 2 x 2 block in the centre.
// units everywhere in the simulation: millimetres, grams, milliseconds. force then comes out in newtons.

export const GRID = 6
export const PITCH = 30
export const HALF_OPENING = (GRID * PITCH) / 2

export const BLOCK_HEIGHT = 28
export const FRAME_HEIGHT = 114
/** height of the middle of an untouched block above the table */
export const SHEET_Y = FRAME_HEIGHT - BLOCK_HEIGHT / 2

export const SMALL_COUNT = 32
/** index of the 2 x 2 block that carries the penguin */
export const LARGE = SMALL_COUNT
export const BODY_COUNT = SMALL_COUNT + 1

export interface BlockSpec {
  index: number
  /** grid cells this block covers, as [column, row] */
  cells: ReadonlyArray<readonly [number, number]>
  /** centre of the block in the sheet, in mm */
  x: number
  z: number
  /** half width before tolerances, in mm */
  half: number
}

const isCentre = (column: number, row: number): boolean =>
  (column === 2 || column === 3) && (row === 2 || row === 3)

const cellCentre = (cell: number): number => (cell + 0.5) * PITCH - HALF_OPENING

function buildBlocks(): BlockSpec[] {
  const blocks: BlockSpec[] = []
  for (let row = 0; row < GRID; row++) {
    for (let column = 0; column < GRID; column++) {
      if (isCentre(column, row)) continue
      blocks.push({
        index: blocks.length,
        cells: [[column, row]],
        x: cellCentre(column),
        z: cellCentre(row),
        half: PITCH / 2,
      })
    }
  }
  blocks.push({
    index: LARGE,
    cells: [[2, 2], [3, 2], [2, 3], [3, 3]],
    x: 0,
    z: 0,
    half: PITCH,
  })
  return blocks
}

export const BLOCKS: ReadonlyArray<BlockSpec> = buildBlocks()

/** block index for every grid cell, row by row */
export const CELL_TO_BLOCK: ReadonlyArray<number> = (() => {
  const map = new Array<number>(GRID * GRID).fill(-1)
  for (const block of BLOCKS) {
    for (const [column, row] of block.cells) map[row * GRID + column] = block.index
  }
  return map
})()

/** the block whose grid cell contains this point, or -1 outside the opening */
export function blockAt(x: number, z: number): number {
  const column = Math.floor((x + HALF_OPENING) / PITCH)
  const row = Math.floor((z + HALF_OPENING) / PITCH)
  if (column < 0 || column >= GRID || row < 0 || row >= GRID) return -1
  return CELL_TO_BLOCK[row * GRID + column]!
}
