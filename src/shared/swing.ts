// how far a mallet is raised decides how fast it lands. shared by the physics and the pictures,
// so the mallet on screen touches the ice at the moment the simulation says it does.

const LOWEST = 22
const HIGHEST = 112
const GENTLEST = 0.75
const HARDEST = 4.6

/** a strike no longer than this counts as a tap, whatever the frame rate */
export const FULL_RAISE_MS = 900

export interface Swing {
  /** mm above the ice at the top of the swing */
  height: number
  /** m/s at the moment of contact */
  speed: number
  /** ms from the top of the swing to contact */
  duration: number
}

export function swingFor(power: number): Swing {
  const p = Math.min(1, Math.max(0, power))
  const height = LOWEST + (HIGHEST - LOWEST) * p
  const speed = GENTLEST + (HARDEST - GENTLEST) * p ** 1.35
  return { height, speed, duration: (2 * height) / speed }
}
