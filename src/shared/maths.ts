export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** from 0 to 1 with a soft start and a soft end */
export const smooth = (t: number): number => t * t * (3 - 2 * t)
