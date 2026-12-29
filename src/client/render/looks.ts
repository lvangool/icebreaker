import { Color, Vector3 } from 'three'
import type { Substance } from './blocks.ts'
import type { IceLook } from './ice.ts'
import type { LensSettings } from './pipeline.ts'

export type LookId = 'ice' | 'plastic' | 'arctic' | 'bar'

export interface Look {
  id: LookId
  name: string
  blocks: Substance
  ice: IceLook
  place: 'room' | 'arctic' | 'bar'
  /** only for those who said they are 18 or older */
  adult?: true
  sun: { direction: Vector3; color: Color; strength: number; softness: number }
  /** turns the captured surroundings so its brightest side matches the sun */
  surroundings: { turn: number; light: number; backdrop: number; blur: number }
  ground: Color
  lens: LensSettings
}

const from = (azimuth: number, elevation: number): Vector3 => {
  const [a, e] = [(azimuth * Math.PI) / 180, (elevation * Math.PI) / 180]
  return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
}

/** light from the left and a little behind: it shines through the ice and rakes across every edge */
const ROOM_SUN = from(-118, 42)
const ARCTIC_SUN = from(-122, 30)
/** a lamp over the counter */
const BAR_LAMP = from(-112, 56)

const room = {
  place: 'room',
  sun: { direction: ROOM_SUN, color: new Color(1, 0.955, 0.9), strength: 3, softness: 7 },
  surroundings: { turn: 0, light: 0.72, backdrop: 0.5, blur: 0.28 },
  ground: new Color(0.075, 0.035, 0.015),
} satisfies Partial<Look>

export const LOOKS: Record<LookId, Look> = {
  ice: {
    ...room, id: 'ice', name: 'Real ice', blocks: 'ice',
    ice: { absorb: new Vector3(0.0135, 0.0042, 0.0014), cloud: 0.72, frost: 0.5, cracks: 0.9 },
    lens: { exposure: 1.42, bloom: 0.06, blur: 1, occlusion: 0.8, contrast: 1.26, saturation: 1.24 },
  },
  plastic: {
    ...room, id: 'plastic', name: 'Plastic toy', blocks: 'plastic',
    ice: { absorb: new Vector3(), cloud: 0, frost: 0, cracks: 0 },
    lens: { exposure: 1.3, bloom: 0.045, blur: 1, occlusion: 1, contrast: 1.26, saturation: 1.22 },
  },
  arctic: {
    id: 'arctic', name: 'Arctic', blocks: 'ice', place: 'arctic',
    ice: { absorb: new Vector3(0.011, 0.0036, 0.0017), cloud: 0.8, frost: 1, cracks: 1 },
    sun: { direction: ARCTIC_SUN, color: new Color(1, 0.94, 0.85), strength: 5.2, softness: 3 },
    surroundings: { turn: 0, light: 1.05, backdrop: 1, blur: 0.02 },
    ground: new Color(0.008, 0.022, 0.03),
    lens: { exposure: 1.62, bloom: 0.06, blur: 0.5, occlusion: 0.75, contrast: 1.2, saturation: 1.22 },
  },
  bar: {
    id: 'bar', name: 'Bar', blocks: 'ice', place: 'bar', adult: true,
    // the clear ice of a good drink, with a little whisky in it
    ice: { absorb: new Vector3(0.0016, 0.0042, 0.0098), cloud: 0.15, frost: 0.08, cracks: 0.7 },
    sun: { direction: BAR_LAMP, color: new Color(1, 0.76, 0.5), strength: 2.6, softness: 6 },
    surroundings: { turn: 0, light: 0.8, backdrop: 0.36, blur: 0.1 },
    ground: new Color(0.03, 0.012, 0.006),
    lens: { exposure: 1.35, bloom: 0.1, blur: 1.1, occlusion: 0.9, contrast: 1.3, saturation: 1.18 },
  },
}
