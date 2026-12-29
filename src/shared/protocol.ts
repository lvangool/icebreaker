import type { DealtCard } from './dive-bar.ts'
import { BODY_COUNT } from './layout.ts'

// messages between a player's screen and whoever runs the game: a worker in the same browser when two
// people share a screen, or the server when they play on two devices. both speak exactly this.

export type Seat = 0 | 1
export const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0)

export type Phase = 'waiting' | 'playing' | 'over'

export interface GameState {
  phase: Phase
  turn: Seat
  /** the block this turn is tied to, or -1 while the player is still choosing */
  committed: number
  /** that block is out, but the ice takes its time to come to rest before the turn can pass */
  settling: boolean
  loser: Seat | null
  /** counts up with every rebuilt sheet */
  round: number
  wins: [number, number]
  /** small blocks knocked out by each player this round */
  cleared: [number, number]
  names: [string, string]
  connected: [boolean, boolean]
  /** who has asked to play again */
  ready: [boolean, boolean]
  /** who is playing in the dive bar. the look is up to each player, but the cards need both */
  inBar: [boolean, boolean]
  /** the cards still frozen in the ice */
  cards: DealtCard[]
}

export type Vector = [number, number, number]
export type Quaternion = [number, number, number, number]

export type GameEvent =
  | { type: 'swing'; at: number; seat: Seat; x: number; z: number; power: number; surface: number }
  /** x and z are on the board; strength runs from 0 to 1 */
  | { type: 'hit'; at: number; block: number; x: number; z: number; strength: number }
  | {
      type: 'gone'; at: number; block: number
      position: Vector; rotation: Quaternion; velocity: Vector; spin: Vector
    }
  /** a card fell out of the ice, for the player who knocked it out */
  | { type: 'card'; at: number; seat: Seat; card: number }

export type ClientMessage =
  | { type: 'aim'; x: number; z: number; raise: number }
  | { type: 'strike'; x: number; z: number; power: number }
  | { type: 'again' }
  | { type: 'name'; name: string }
  | { type: 'bar'; inside: boolean }

export type ServerMessage =
  | { type: 'welcome'; room: string; seat: Seat | null; token: string }
  | { type: 'state'; state: GameState }
  | { type: 'events'; events: GameEvent[] }
  /** the other player's mallet, for show only */
  | { type: 'aim'; seat: Seat; x: number; z: number; raise: number }
  | { type: 'refused'; reason: Refusal }

export type Refusal = 'no-room' | 'busy'

/** a room is named by four letters, which people may type in either case */
export const ROOM_CODE = /^[a-z]{4}$/i
export const CODE_LENGTH = 4

/** why the server ended a connection for good */
export const CLOSED = { openedElsewhere: 4000, roomGone: 4001, refused: 4002 } as const

export const NAME_LENGTH = 16
export const DEFAULT_NAMES: [string, string] = ['Green', 'Purple']

export function cleanName(raw: unknown, seat: Seat): string {
  if (typeof raw !== 'string') return DEFAULT_NAMES[seat]
  // control and direction characters could garble the other player's screen
  const name = raw.replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim()
  return [...name].slice(0, NAME_LENGTH).join('') || DEFAULT_NAMES[seat]
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** check a message from the network; anything malformed becomes null */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== 'object' || raw === null) return null
  const message = raw as Record<string, unknown>
  switch (message.type) {
    case 'aim':
      return finite(message.x) && finite(message.z) && finite(message.raise)
        ? { type: 'aim', x: message.x, z: message.z, raise: message.raise }
        : null
    case 'strike':
      return finite(message.x) && finite(message.z) && finite(message.power)
        ? { type: 'strike', x: message.x, z: message.z, power: message.power }
        : null
    case 'again':
      return { type: 'again' }
    case 'name':
      return typeof message.name === 'string' ? { type: 'name', name: message.name } : null
    case 'bar':
      return typeof message.inside === 'boolean' ? { type: 'bar', inside: message.inside } : null
    default:
      return null
  }
}

// snapshots of the sheet go out up to 60 times a second, so they are packed: a clock, a bit for every
// block still in the sheet, then position (1/200 mm) and rotation as 16 bit integers.

const POSITION_SCALE = 200
const ROTATION_SCALE = 32767
const HEADER = 8 + 8
export const SNAPSHOT_BYTES = HEADER + BODY_COUNT * 14

export interface Snapshot {
  at: number
  present: Uint8Array
  position: Float32Array
  rotation: Float32Array
}

interface Bodies {
  present: ArrayLike<number>
  position: ArrayLike<number>
  rotation: ArrayLike<number>
}

export function packSnapshot(at: number, bodies: Bodies): ArrayBuffer {
  const buffer = new ArrayBuffer(SNAPSHOT_BYTES)
  const view = new DataView(buffer)
  view.setFloat64(0, at, true)
  for (let i = 0; i < BODY_COUNT; i++) {
    if (bodies.present[i]) {
      const byte = 8 + (i >> 3)
      view.setUint8(byte, view.getUint8(byte) | (1 << (i & 7)))
    }
    const o = HEADER + i * 14
    for (let axis = 0; axis < 3; axis++) {
      const value = Math.round(bodies.position[i * 3 + axis]! * POSITION_SCALE)
      view.setInt16(o + axis * 2, Math.max(-32768, Math.min(32767, value)), true)
    }
    for (let part = 0; part < 4; part++) {
      view.setInt16(o + 6 + part * 2, Math.round(bodies.rotation[i * 4 + part]! * ROTATION_SCALE), true)
    }
  }
  return buffer
}

export function unpackSnapshot(buffer: ArrayBuffer): Snapshot {
  const view = new DataView(buffer)
  const present = new Uint8Array(BODY_COUNT)
  const position = new Float32Array(BODY_COUNT * 3)
  const rotation = new Float32Array(BODY_COUNT * 4)
  for (let i = 0; i < BODY_COUNT; i++) {
    present[i] = (view.getUint8(8 + (i >> 3)) >> (i & 7)) & 1
    const o = HEADER + i * 14
    for (let axis = 0; axis < 3; axis++) position[i * 3 + axis] = view.getInt16(o + axis * 2, true) / POSITION_SCALE
    for (let part = 0; part < 4; part++) rotation[i * 4 + part] = view.getInt16(o + 6 + part * 2, true) / ROTATION_SCALE
  }
  return { at: view.getFloat64(0, true), present, position, rotation }
}
