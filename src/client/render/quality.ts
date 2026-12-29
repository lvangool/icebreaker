// picture quality steps down by itself when a device can't keep up, and back up when it has room.

export interface Quality {
  name: 'high' | 'medium' | 'low'
  pixelRatio: number
  samples: number
  /** how finely light is traced through clouds in the ice */
  iceSteps: number
  occlusion: boolean
  depthOfField: boolean
  shadowSize: number
  /** layers of feather fringe on the penguin */
  featherShells: number
  /** varnish on wood and plastic, and the soft sheen of snow and down */
  coats: boolean
}

export const QUALITIES: Record<Quality['name'], Quality> = {
  high: {
    name: 'high', pixelRatio: 2, samples: 4, iceSteps: 9, occlusion: true, depthOfField: true, shadowSize: 2048,
    featherShells: 10, coats: true,
  },
  medium: {
    name: 'medium', pixelRatio: 1.5, samples: 4, iceSteps: 5, occlusion: true, depthOfField: false, shadowSize: 1536,
    featherShells: 6, coats: true,
  },
  low: {
    name: 'low', pixelRatio: 1, samples: 2, iceSteps: 3, occlusion: false, depthOfField: false, shadowSize: 1024,
    featherShells: 2, coats: false,
  },
}

const ORDER = ['low', 'medium', 'high'] as const
const TOO_SLOW_MS = 24
const SMOOTH_MS = 17.6
const LEAST_SCALE = 0.6

export function firstGuess(): Quality['name'] {
  const phone = matchMedia('(pointer: coarse)').matches
  const cores = navigator.hardwareConcurrency ?? 4
  if (phone) return cores >= 6 ? 'medium' : 'low'
  return cores >= 8 ? 'high' : 'medium'
}

/** watches frame times and says when to change. slow to rise and quick to fall, so it doesn't flicker */
export class QualityKeeper {
  quality: Quality['name']
  /** extra scaling of the resolution, below the lowest step */
  scale = 1
  private times: number[] = []
  private ceiling: number = ORDER.length - 1
  private calm = 0

  constructor(start: Quality['name']) {
    this.quality = start
  }

  /** give it the time since the last frame. returns true when something changed */
  watch(elapsed: number): boolean {
    // a hidden tab or a busy moment says nothing about the picture
    if (elapsed > 250) {
      this.times = []
      return false
    }
    this.times.push(elapsed)
    if (this.times.length < 45) return false
    const typical = this.times.sort((a, b) => a - b)[Math.floor(this.times.length * 0.6)]!
    this.times = []

    const step = ORDER.indexOf(this.quality)
    if (typical > TOO_SLOW_MS) {
      this.calm = 0
      if (step > 0) {
        this.quality = ORDER[step - 1]!
        // do not climb back to a step that was already too much
        this.ceiling = step - 1
        return true
      }
      if (this.scale > LEAST_SCALE) {
        this.scale = Math.max(LEAST_SCALE, this.scale * 0.85)
        return true
      }
      return false
    }
    if (typical < SMOOTH_MS && ++this.calm > 6 && step < this.ceiling) {
      this.calm = 0
      this.quality = ORDER[step + 1]!
      return true
    }
    return false
  }
}
