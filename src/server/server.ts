import { createServer, type IncomingMessage, type Server } from 'node:http'
import { resolve } from 'node:path'
import { WebSocketServer } from 'ws'
import { TICK_MS } from '../shared/session.ts'
import { serveFile } from './files.ts'
import { Lobby, refuse } from './rooms.ts'

const SWEEP_MS = 60_000
const PING_MS = 20_000
/** the largest message a player ever needs to send is well under this */
const LARGEST_MESSAGE = 512

export interface ServerOptions {
  staticRoot: string
  maxRooms: number
}

export interface GameServer {
  http: Server
  lobby: Lobby
  stop(): Promise<void>
}

export function createGameServer(options: ServerOptions): GameServer {
  const root = resolve(options.staticRoot)
  const lobby = new Lobby(options.maxRooms)
  const sockets = new WebSocketServer({ noServer: true, maxPayload: LARGEST_MESSAGE, perMessageDeflate: false })

  const http = createServer((request, response) => {
    if (request.url === '/healthz') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, rooms: lobby.size }))
      return
    }
    serveFile(root, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })

  http.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (url.pathname !== '/play' || !sameOrigin(request)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      return
    }
    sockets.handleUpgrade(request, socket, head, (client) => {
      client.on('error', () => client.terminate())
      const now = performance.now()
      const code = url.searchParams.get('room')
      const room = code ? lobby.find(code) : lobby.open(now)
      if (room) room.join(client, url.searchParams.get('token'), now)
      else refuse(client, code ? 'no-room' : 'busy')
    })
  })

  const ticker = setInterval(() => lobby.tick(performance.now()), TICK_MS)
  const sweeper = setInterval(() => lobby.sweep(performance.now()), SWEEP_MS)
  const pinger = watchConnections(sockets)

  return {
    http,
    lobby,
    async stop() {
      for (const timer of [ticker, sweeper, pinger]) clearInterval(timer)
      lobby.closeAll()
      sockets.close()
      await new Promise<void>((done) => {
        http.close(() => done())
        http.closeAllConnections()
      })
    },
  }
}

/** drop connections that stopped answering, so the other player learns about it */
function watchConnections(sockets: WebSocketServer): NodeJS.Timeout {
  const answered = new WeakSet()
  sockets.on('connection', (client) => answered.add(client))
  return setInterval(() => {
    for (const client of sockets.clients) {
      if (!client.listenerCount('pong')) {
        client.on('pong', () => answered.add(client))
      } else if (!answered.has(client)) {
        client.terminate()
        continue
      }
      answered.delete(client)
      client.ping()
    }
  }, PING_MS)
}

/** other websites must not be able to open a game from a visitor's browser */
function sameOrigin(request: IncomingMessage): boolean {
  const { origin, host } = request.headers
  if (!origin) return true
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}
