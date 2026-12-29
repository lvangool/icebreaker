export type Random = () => number

/** mulberry32: small, seedable and the same in the browser and on the server */
export function createRandom(seed: number): Random {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = state
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

/** a value spread evenly within ±spread around 1 */
export const around = (random: Random, spread: number): number => 1 + (random() * 2 - 1) * spread
