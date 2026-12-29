import { randomBytes, randomInt } from 'node:crypto'
import type { WebSocket } from 'ws'
import { CLOSED, CODE_LENGTH, parseClientMessage, type Refusal, type Seat, type ServerMessage } from '../shared/protocol.ts'
import { Session } from '../shared/session.ts'

// games between two devices. each room runs its own simulation here, so both screens show one truth
// and a phone that locks or loses its connection can come back to the same game.

/** no vowels and no look-alikes: nothing to misread, and no words by accident */
const LETTERS = 'BCDFGHJKLMNPQRTVWXZ'
const EMPTY_ROOM_MS = 10 * 60_000
const IDLE_ROOM_MS = 3 * 60 * 60_000
const MAX_WATCHERS = 8
/** a slow reader misses pictures, never rules: snapshots are skipped while this much is waiting */
const BACKLOG_BYTES = 64 * 1024

const MESSAGES_PER_SECOND = 90
const MESSAGE_BURST = 180

interface Player {
  token: string
  socket: WebSocket | null
}

export class Room {
  readonly code: string
  private readonly players: [Player | null, Player | null] = [null, null]
  private readonly watchers = new Set<WebSocket>()
  private readonly session: Session
  private lastActive: number
  private emptySince: number | null

  constructor(code: string, now: number) {
    this.code = code
    this.lastActive = now
    this.emptySince = now
    this.session = new Session(
      { send: (message) => this.broadcast(message), sendSnapshot: (data) => this.broadcastSnapshot(data) },
      false,
      () => randomInt(2 ** 31),
    )
  }

  /** seat a visitor: back in their own chair if they hold its token, else a free one, else watching */
  join(socket: WebSocket, token: string | null, now: number): void {
    const seat = this.claimSeat(token)
    if (seat === null && this.watchers.size >= MAX_WATCHERS) {
      refuse(socket, 'busy')
      return
    }

    this.lastActive = now
    this.emptySince = null
    if (seat === null) {
      this.watchers.add(socket)
    } else {
      const player = this.players[seat]!
      player.socket?.close(CLOSED.openedElsewhere, 'opened somewhere else')
      player.socket = socket
    }
    write(socket, { type: 'welcome', room: this.code, seat, token: seat === null ? '' : this.players[seat]!.token })
    this.listen(socket, seat)

    if (seat === null) this.session.publishState()
    else this.session.setConnected(seat, true)
    if (this.session.game.state.phase === 'waiting' && this.players[0]?.socket && this.players[1]?.socket) {
      this.session.begin(randomInt(2) as Seat)
    }
    socket.send(this.session.snapshot())
  }

  tick(now: number): void {
    if (this.emptySince === null) this.session.tick(now)
  }

  /** when the last person left, or null while somebody is here */
  get leftAt(): number | null {
    return this.emptySince
  }

  expired(now: number): boolean {
    return (this.emptySince !== null && now - this.emptySince > EMPTY_ROOM_MS) || now - this.lastActive > IDLE_ROOM_MS
  }

  close(): void {
    for (const socket of this.sockets()) socket.close(CLOSED.roomGone, 'room closed')
  }

  private claimSeat(token: string | null): Seat | null {
    for (const seat of [0, 1] as const) {
      if (token && this.players[seat]?.token === token) return seat
    }
    for (const seat of [0, 1] as const) {
      if (this.players[seat]) continue
      this.players[seat] = { token: randomBytes(16).toString('base64url'), socket: null }
      return seat
    }
    return null
  }

  private listen(socket: WebSocket, seat: Seat | null): void {
    let allowance = MESSAGE_BURST
    let refilled = performance.now()

    socket.on('message', (data, isBinary) => {
      const now = performance.now()
      allowance = Math.min(MESSAGE_BURST, allowance + ((now - refilled) / 1000) * MESSAGES_PER_SECOND)
      refilled = now
      if (--allowance < 0) {
        socket.close(1008, 'too many messages')
        return
      }
      if (seat === null || isBinary || this.players[seat]?.socket !== socket) return
      const message = parseClientMessage(parseJson(String(data)))
      if (!message) return
      this.lastActive = now
      this.session.handle(seat, message)
    })

    socket.on('close', () => {
      this.watchers.delete(socket)
      if (seat !== null && this.players[seat]?.socket === socket) {
        this.players[seat]!.socket = null
        this.session.setConnected(seat, false)
      }
      if (this.sockets().length === 0) this.emptySince = performance.now()
    })
  }

  private sockets(): WebSocket[] {
    const sockets = [...this.watchers]
    for (const player of this.players) if (player?.socket) sockets.push(player.socket)
    return sockets
  }

  private broadcast(message: ServerMessage): void {
    const text = JSON.stringify(message)
    for (const socket of this.sockets()) {
      // nobody needs their own mallet read back to them
      if (message.type === 'aim' && this.players[message.seat]?.socket === socket) continue
      socket.send(text)
    }
  }

  private broadcastSnapshot(data: ArrayBuffer): void {
    for (const socket of this.sockets()) {
      if (socket.bufferedAmount < BACKLOG_BYTES) socket.send(data)
    }
  }
}

export class Lobby {
  private readonly rooms = new Map<string, Room>()
  private readonly limit: number

  constructor(limit: number) {
    this.limit = limit
  }

  get size(): number {
    return this.rooms.size
  }

  /** a new room, or null when the server is full of games that somebody is in */
  open(now: number): Room | null {
    this.sweep(now)
    if (this.rooms.size >= this.limit) this.dropLongestLeft()
    if (this.rooms.size >= this.limit) return null
    let code: string
    do {
      code = Array.from({ length: CODE_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('')
    } while (this.rooms.has(code))
    const room = new Room(code, now)
    this.rooms.set(code, room)
    return room
  }

  /** an empty room is only kept for players who may come back. a new game needs the place more */
  private dropLongestLeft(): void {
    let longest: Room | null = null
    for (const room of this.rooms.values()) {
      if (room.leftAt !== null && room.leftAt < (longest?.leftAt ?? Infinity)) longest = room
    }
    if (!longest) return
    longest.close()
    this.rooms.delete(longest.code)
  }

  find(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase())
  }

  tick(now: number): void {
    for (const room of this.rooms.values()) room.tick(now)
  }

  sweep(now: number): void {
    for (const [code, room] of this.rooms) {
      if (!room.expired(now)) continue
      room.close()
      this.rooms.delete(code)
    }
  }

  closeAll(): void {
    for (const room of this.rooms.values()) room.close()
    this.rooms.clear()
  }
}

export function refuse(socket: WebSocket, reason: Refusal): void {
  write(socket, { type: 'refused', reason })
  socket.close(CLOSED.refused, reason)
}

function write(socket: WebSocket, message: ServerMessage): void {
  socket.send(JSON.stringify(message))
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
