import { Quaternion, Vector3 } from 'three'
import { clamp, smooth } from '../../shared/maths.ts'
import type { Snapshot } from '../../shared/protocol.ts'

// a row of snapshots with a clock running along it: the live game, or a replay of it.

const SLOWEST = 0.24

/** the speed of slow motion: 0 is as slow as it gets, and from there it eases back to normal at 1 */
export const slowMotion = (recovered: number): number => SLOWEST + (1 - SLOWEST) * smooth(clamp(recovered, 0, 1))

export abstract class Film {
  /** the time in the game that is on the screen, in ms */
  now = 0
  /** 1 is normal speed. whoever shows it may ask for slow motion here */
  rate = 1
  /** a film that sets its own speed says so here, and does not listen to `rate` */
  readonly pace: number | null = null
  protected snapshots: Snapshot[] = []

  isPresent(block: number): boolean {
    return this.snapshots[0]?.present[block] === 1
  }

  /** where a block is right now. false when there is nothing to show yet */
  read(block: number, position: Vector3, rotation: Quaternion): boolean {
    const [a, b] = this.snapshots
    if (!a) return false
    const p = block * 3
    const r = block * 4
    position.fromArray(a.position, p)
    rotation.fromArray(a.rotation, r)
    if (b && b.present[block] && b.at > a.at) {
      const t = Math.min(1, Math.max(0, (this.now - a.at) / (b.at - a.at)))
      position.lerp(NEXT.fromArray(b.position, p), t)
      rotation.slerp(TURN.fromArray(b.rotation, r), t)
    }
    return true
  }

  protected dropOldSnapshots(): void {
    while (this.snapshots.length > 2 && this.snapshots[1]!.at <= this.now) this.snapshots.shift()
  }
}

const NEXT = new Vector3()
const TURN = new Quaternion()
