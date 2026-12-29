// picture quality steps down by itself when a device can't keep up, and back up when it has room. none of
// these steps may need another shader: building one takes a phone seconds, in the middle of a game.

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
}

export const QUALITIES: Record<Quality['name'], Quality> = {
  high: {
    name: 'high', pixelRatio: 2, samples: 4, iceSteps: 9, occlusion: true, depthOfField: true, shadowSize: 2048,
    featherShells: 10,
  },
  medium: {
    name: 'medium', pixelRatio: 1.5, samples: 4, iceSteps: 5, occlusion: true, depthOfField: false, shadowSize: 1536,
    featherShells: 6,
  },
  low: {
    name: 'low', pixelRatio: 1, samples: 2, iceSteps: 3, occlusion: false, depthOfField: false, shadowSize: 1024,
    featherShells: 2,
  },
}

interface Rung {
  quality: Quality['name']
  /** extra scaling of the resolution */
  scale: number
}

const LADDER: readonly Rung[] = [
  { quality: 'low', scale: 0.6 }, { quality: 'low', scale: 0.72 }, { quality: 'low', scale: 0.85 }, { quality: 'low', scale: 1 },
  { quality: 'medium', scale: 1 }, { quality: 'high', scale: 1 },
]
const rungOf = (quality: Quality['name']): number => LADDER.findIndex((rung) => rung.quality === quality && rung.scale === 1)

const TOO_SLOW_MS = 24
const SMOOTH_MS = 17.6
/** a picture that takes longer than this to make is what is slow */
const HEAVY_MS = 14
/** below this there is room for a better picture */
const LIGHT_MS = 8
/** frames to look at before judging them */
const WINDOW = 45
/** pictures to weigh before a step. each makes the page wait for the graphics chip, so not all the time */
const WEIGHINGS = 7
/** windows to leave it alone after a slow spell that the picture did not cause */
const PATIENCE = 12

/** a phone has little memory, a small screen, and a chip that slows down when it gets warm */
export const onPhone = (): boolean => matchMedia('(pointer: coarse)').matches

export function firstGuess(): { start: Quality['name']; most: Quality['name'] } {
  if (onPhone()) return { start: 'medium', most: 'medium' }
  return { start: (navigator.hardwareConcurrency ?? 4) >= 8 ? 'high' : 'medium', most: 'high' }
}

/** watches frame times and says when to change. slow to rise and quick to fall, so it doesn't flicker */
export class QualityKeeper {
  private rung: number
  private ceiling: number
  private times: number[] = []
  private weights: number[] = []
  private calm = 0
  private patience = 0
  private wanted: 'up' | 'down' | null = null

  constructor(start: Quality['name'], most: Quality['name'] = 'high') {
    this.rung = rungOf(start)
    this.ceiling = rungOf(most)
  }

  get quality(): Quality['name'] {
    return LADDER[this.rung]!.quality
  }

  get scale(): number {
    return LADDER[this.rung]!.scale
  }

  /** the next pictures have to be weighed: only that tells a slow device from one that saves its battery */
  get weighing(): boolean {
    return this.wanted !== null
  }

  /** before anything is shown: go down until a picture is quick enough. `weigh` makes one at the current step */
  settle(weigh: () => number): void {
    while (weigh() > HEAVY_MS && this.rung > 0) this.rung--
  }

  /** give it the time since the last frame, and what the picture weighed if it asked. true when something changed */
  watch(elapsed: number, weight?: number): boolean {
    // a hidden tab or a busy moment says nothing about the picture
    if (elapsed > 250) {
      this.times = []
      this.weights = []
      return false
    }
    if (this.weighing) return weight !== undefined && this.judge(weight)

    this.times.push(elapsed)
    if (this.times.length < WINDOW) return false
    const typical = pick(this.times, 0.6)
    this.times = []
    if (typical > TOO_SLOW_MS) {
      this.calm = 0
      if (this.rung > 0 && this.patience-- <= 0) this.wanted = 'down'
    } else if (typical < SMOOTH_MS && ++this.calm > 6) {
      this.calm = 0
      if (this.rung < this.ceiling) this.wanted = 'up'
    }
    return false
  }

  private judge(weight: number): boolean {
    this.weights.push(weight)
    if (this.weights.length < WEIGHINGS) return false
    const typical = pick(this.weights, 0.5)
    const { wanted } = this
    this.weights = []
    this.wanted = null
    if (wanted === 'up') {
      if (typical < LIGHT_MS) this.rung++
      return typical < LIGHT_MS
    }
    if (typical <= HEAVY_MS) {
      this.patience = PATIENCE
      return false
    }
    this.rung--
    // do not climb back to a step that was already too much
    this.ceiling = this.rung
    this.patience = 0
    return true
  }
}

function pick(values: number[], part: number): number {
  return values.sort((a, b) => a - b)[Math.floor(values.length * part)]!
}
