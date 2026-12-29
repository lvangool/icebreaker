import { type ClientMessage, CLOSED, type Seat, type ServerMessage } from '../../shared/protocol.ts'
import type { ToWorker } from './local.worker.ts'

// where a game is played: in a worker inside this browser when two people share a screen, or on the server
// when they are on two devices. the rest of the page can't tell the difference.

export type LinkStatus = 'connecting' | 'open' | 'lost' | 'closed'

export interface LinkEvents {
  message(message: ServerMessage): void
  snapshot(data: ArrayBuffer): void
  status(status: LinkStatus): void
}

export interface Link {
  readonly shared: boolean
  send(message: ClientMessage, seat?: Seat): void
  close(): void
}

export class LocalLink implements Link {
  readonly shared = true
  private readonly worker = new Worker(new URL('./local.worker.ts', import.meta.url), { type: 'module' })

  constructor(events: LinkEvents) {
    this.worker.onmessage = ({ data }: MessageEvent<ServerMessage | ArrayBuffer>) => {
      if (data instanceof ArrayBuffer) events.snapshot(data)
      else events.message(data)
    }
    events.status('open')
  }

  send(message: ClientMessage, seat?: Seat): void {
    this.worker.postMessage({ message, ...(seat !== undefined && { seat }) } satisfies ToWorker)
  }

  close(): void {
    this.worker.terminate()
  }
}

const RETRY_MS = [250, 700, 1500, 3000, 5000]
const tokenKey = (room: string): string => `icebreaker-seat-${room}`

export class RemoteLink implements Link {
  readonly shared = false
  private readonly events: LinkEvents
  private room: string | null
  private socket: WebSocket | null = null
  private tries = 0
  private retry = 0
  private finished = false

  /** join a room, or open a new one when there is no code yet */
  constructor(room: string | null, events: LinkEvents) {
    this.room = room
    this.events = events
    this.connect()
    // a phone that was locked comes back with a dead connection that still looks alive
    document.addEventListener('visibilitychange', this.wake)
    window.addEventListener('online', this.wake)
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  close(): void {
    this.finished = true
    clearTimeout(this.retry)
    document.removeEventListener('visibilitychange', this.wake)
    window.removeEventListener('online', this.wake)
    this.socket?.close()
  }

  private readonly wake = (): void => {
    if (document.visibilityState !== 'visible' || this.finished) return
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) return
    this.tries = 0
    this.connect()
  }

  private connect(): void {
    clearTimeout(this.retry)
    this.events.status(this.tries === 0 ? 'connecting' : 'lost')
    const address = new URL('/play', location.href)
    address.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    if (this.room) {
      address.searchParams.set('room', this.room)
      const token = recall(tokenKey(this.room))
      if (token) address.searchParams.set('token', token)
    }
    const socket = new WebSocket(address)
    socket.binaryType = 'arraybuffer'
    this.socket = socket

    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      if (this.socket !== socket) return
      if (data instanceof ArrayBuffer) {
        this.events.snapshot(data)
        return
      }
      const message = JSON.parse(data) as ServerMessage
      if (message.type === 'welcome') {
        this.room = message.room
        this.tries = 0
        if (message.token) remember(tokenKey(message.room), message.token)
        this.events.status('open')
      }
      if (message.type === 'refused') this.finished = true
      this.events.message(message)
    }
    socket.onclose = ({ code }) => {
      if (this.socket !== socket || this.finished) return
      if (code === CLOSED.openedElsewhere || code === CLOSED.roomGone) {
        this.finished = true
        this.events.status('closed')
        return
      }
      this.events.status('lost')
      this.retry = window.setTimeout(() => this.connect(), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)])
    }
  }
}

/** storage may be blocked in private windows. the game works without it, only without a way back to a seat */
export function recall(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // nothing to do: see above
  }
}
