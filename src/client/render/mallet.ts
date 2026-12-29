import { type BufferGeometry, Group, LatheGeometry, type Material, MathUtils, Mesh, Vector2 } from 'three'
import { FRAME_HEIGHT } from '../../shared/layout.ts'
import type { Seat } from '../../shared/protocol.ts'
import { merge, softBox } from './geometry.ts'

// a light plastic mallet: a long thin handle and a head with a round flat face at each end. nobody holds
// it. it hangs in the air, drifts a little, and swings about the end of its handle.

export const HEAD = 72
export const HANDLE = 176
/** the penguin needs this much room, so handles swing round it instead of through it */
const PENGUIN_ROOM = 44

export class Mallet {
  readonly group = new Group()

  constructor(material: Material, grip: Material) {
    const head = new Mesh(headGeometry(), material)
    const handle = new Mesh(handleGeometry(), material)
    const ribs = new Mesh(gripGeometry(), grip)
    for (const mesh of [head, handle, ribs]) mesh.castShadow = mesh.receiveShadow = true

    // the group sits at the end of the handle, the point the mallet turns about
    this.group.add(head, handle, ribs)
    this.group.rotation.order = 'YXZ'
  }

  /** put the lower face over (x, z), `height` above `surface`, with the handle towards `azimuth` */
  pose(x: number, z: number, surface: number, height: number, azimuth: number, roll = 0): void {
    const pitch = Math.asin(Math.min(0.95, height / HANDLE))
    // the hand itself lifts as well, so a high swing doesn't dip the handle into the ice
    const lift = height * 0.28
    const swing = Math.asin(Math.min(0.95, (height - lift) / HANDLE))
    const reach = HANDLE * Math.cos(swing * 0.35)
    this.group.position.set(
      x + Math.sin(azimuth) * reach,
      surface + lift + HEAD / 2,
      z + Math.cos(azimuth) * reach,
    )
    this.group.rotation.set(swing - pitch * 0.02, azimuth, roll)
  }
}

/** which way the handle points for a hit at (x, z): towards its player, but never through the penguin */
export function handleAzimuth(x: number, z: number, seat: Seat): number {
  const home = seat === 0 ? 0 : Math.PI
  // lean towards the outside, as an arm would
  const lean = Math.max(-0.5, Math.min(0.5, x / 200)) * (seat === 0 ? 1 : -1)
  const wanted = home + lean

  const blocked = (azimuth: number): boolean => {
    const [dx, dz] = [Math.sin(azimuth), Math.cos(azimuth)]
    const along = -(x * dx + z * dz)
    if (along < 0) return false
    return Math.hypot(x + dx * along, z + dz * along) < PENGUIN_ROOM
  }
  for (let turn = 0; turn < Math.PI; turn += 0.05) {
    // go round on the side the block is on
    const side = x * (seat === 0 ? 1 : -1) >= 0 ? 1 : -1
    if (!blocked(wanted + side * turn)) return wanted + side * turn
    if (!blocked(wanted - side * turn)) return wanted - side * turn
  }
  return wanted
}

/** where a mallet waits while the other player has the turn */
export function restingPlace(seat: Seat): { x: number; z: number; surface: number } {
  const side = seat === 0 ? 1 : -1
  return { x: 142 * side, z: 92 * side, surface: FRAME_HEIGHT - 10 }
}

function headGeometry(): BufferGeometry {
  const half = HEAD / 2
  const side: Array<[number, number]> = [
    [0, half], [11.6, half], [12.6, half - 0.35], [13, half - 1.1], [13, half - 4.6], [12.6, half - 5.5], [11.4, half - 6.4],
    [9.6, half - 8], [8.6, half - 10.5], [8.1, half - 14], [8.1, half - 19], [8.6, half - 23], [9.6, half - 26], [9.9, half - 28], [10, 0],
  ]
  const profile = [...side, ...side.slice(0, -1).reverse().map(([r, y]): [number, number] => [r, -y])]
  const geometry = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)).reverse(), 40)
  geometry.translate(0, 0, -HANDLE)
  return geometry
}

/** slim where it meets the head, broader where a hand would hold it */
function handleGeometry(): BufferGeometry {
  const bar = softBox(9, 8, HANDLE + 26, 3.4)
  bar.translate(0, 0, -HANDLE / 2 + 17)
  const p = bar.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const along = (p.getZ(i) + HANDLE) / (HANDLE + 30)
    const width = 0.78 + 0.75 * MathUtils.smoothstep(along, 0.45, 0.8)
    p.setX(i, p.getX(i) * width)
    p.setY(i, p.getY(i) * (0.9 + 0.35 * MathUtils.smoothstep(along, 0.45, 0.8)))
  }
  return bar
}

function gripGeometry(): BufferGeometry {
  return merge(
    Array.from({ length: 11 }, (_, n) => {
      const rib = softBox(14.1, 11, 3.4, 1.6)
      rib.translate(0, 0, -48 + n * 4.6)
      return rib
    }),
  )
}
