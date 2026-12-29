import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { WebSocket } from 'ws'
import { createGameServer, type GameServer } from '../src/server/server.ts'
import { BLOCKS } from '../src/shared/layout.ts'
import { SNAPSHOT_BYTES, type GameState, type ServerMessage } from '../src/shared/protocol.ts'

let server: GameServer
let address: string
const clients: Client[] = []

class Client {
  readonly messages: ServerMessage[] = []
  snapshots = 0
  closed: number | null = null
  readonly socket: WebSocket

  constructor(query: string, origin?: string) {
    this.socket = new WebSocket(`ws://${address}/play${query}`, origin ? { origin } : {})
    this.socket.on('message', (data, isBinary) => {
      if (isBinary) {
        expect((data as Buffer).byteLength).toBe(SNAPSHOT_BYTES)
        this.snapshots++
      } else {
        this.messages.push(JSON.parse(String(data)))
      }
    })
    this.socket.on('close', (code) => (this.closed = code))
    this.socket.on('error', () => (this.closed ??= -1))
    clients.push(this)
  }

  get welcome() {
    return this.messages.find((message) => message.type === 'welcome')
  }

  get state(): GameState | undefined {
    return this.messages.findLast((message) => message.type === 'state')?.state
  }

  send(message: unknown): void {
    this.socket.send(JSON.stringify(message))
  }
}

const until = (check: () => unknown) => expect.poll(check, { timeout: 8000, interval: 10 }).toBeTruthy()

async function startGame(): Promise<{ code: string; players: [Client, Client] }> {
  const first = new Client('')
  await until(() => first.welcome)
  const code = first.welcome!.room
  const second = new Client(`?room=${code.toLowerCase()}`)
  await until(() => second.state?.phase === 'playing' && first.state?.phase === 'playing')
  return { code, players: [first, second] }
}

beforeEach(async () => {
  const root = await mkdtemp(join(tmpdir(), 'icebreaker-'))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'index.html'), '<h1>game</h1>')
  await writeFile(join(root, 'assets', 'app-1.js'), 'plain')
  await writeFile(join(root, 'assets', 'app-1.js.br'), 'small')
  server = createGameServer({ staticRoot: root, maxRooms: 2 })
  await new Promise<void>((ready) => server.http.listen(0, '127.0.0.1', ready))
  address = `127.0.0.1:${(server.http.address() as AddressInfo).port}`
})

afterEach(async () => {
  for (const client of clients.splice(0)) client.socket.terminate()
  await server.stop()
})

describe('rooms', () => {
  test('two people meet through a code, take turns, and see the same thing', async () => {
    const { players } = await startGame()
    expect(players.map((player) => player.welcome!.seat)).toEqual([0, 1])
    const turn = players[0].state!.turn

    players[1 - turn]!.send({ type: 'strike', x: BLOCKS[5]!.x, z: BLOCKS[5]!.z, power: 1 })
    players[turn]!.send({ type: 'strike', x: BLOCKS[0]!.x, z: BLOCKS[0]!.z, power: 1 })
    await until(() => players.every((player) => player.state!.turn === 1 - turn))
    for (const player of players) {
      const gone = player.messages.flatMap((message) => (message.type === 'events' ? message.events : []))
        .filter((event) => event.type === 'gone')
      expect(gone.map((event) => event.block)).toEqual([0])
      expect(player.snapshots).toBeGreaterThan(5)
    }
  })

  test('someone who drops out gets their own seat back', async () => {
    const { code, players } = await startGame()
    const { token } = players[1].welcome!
    players[1].socket.terminate()
    await until(() => players[0].state!.connected[1] === false)

    const back = new Client(`?room=${code}&token=${token}`)
    await until(() => back.state?.connected[1])
    expect(back.welcome!.seat).toBe(1)
    expect(back.state!.round).toBe(1)
  })

  test('a third person can watch but not play', async () => {
    const { code, players } = await startGame()
    const watcher = new Client(`?room=${code}`)
    await until(() => watcher.state)
    expect(watcher.welcome!.seat).toBeNull()
    watcher.send({ type: 'strike', x: BLOCKS[0]!.x, z: BLOCKS[0]!.z, power: 1 })
    watcher.send({ type: 'name', name: 'intruder' })
    players[0].send({ type: 'name', name: 'Ada' })
    await until(() => watcher.state!.names[0] === 'Ada')
    expect(watcher.state).toMatchObject({ committed: -1, names: ['Ada', 'Purple'] })
  })

  test('a full server clears the game that was left the longest ago, and never one with somebody in it', async () => {
    const rooms: Client[] = []
    for (let n = 0; n < 2; n++) {
      const host = new Client('')
      await until(() => host.welcome)
      rooms.push(host)
    }
    // the second one is left first, so this is not simply about which room is older
    const [leftLater, leftFirst] = rooms as [Client, Client]
    for (const host of [leftFirst, leftLater]) {
      host.socket.close()
      await until(() => host.closed !== null)
    }

    const next = new Client('')
    await until(() => next.welcome)
    const gone = new Client(`?room=${leftFirst.welcome!.room}`)
    await until(() => gone.closed !== null)
    expect(gone.messages).toEqual([{ type: 'refused', reason: 'no-room' }])
    const back = new Client(`?room=${leftLater.welcome!.room}`)
    await until(() => back.welcome)

    const extra = new Client('')
    await until(() => extra.closed !== null)
    expect(extra.messages).toEqual([{ type: 'refused', reason: 'busy' }])
  })

  test('a wrong code and a full server are refused with a reason', async () => {
    const lost = new Client('?room=ZZZZ')
    await until(() => lost.closed)
    expect(lost.messages).toEqual([{ type: 'refused', reason: 'no-room' }])

    const open = [new Client(''), new Client('')]
    await until(() => open.every((client) => client.welcome))
    const extra = new Client('')
    await until(() => extra.closed)
    expect(extra.messages).toEqual([{ type: 'refused', reason: 'busy' }])
  })

  test('garbage is ignored, and a flood ends the connection', async () => {
    const { players } = await startGame()
    for (const text of ['', '{', '[]', '{"type":"strike"}', 'null']) players[0].socket.send(text)
    players[0].send({ type: 'name', name: 'still here' })
    await until(() => players[1].state!.names[0] === 'still here')

    for (let n = 0; n < 400; n++) players[0].send({ type: 'aim', x: 0, z: 0, raise: 0 })
    await until(() => players[0].closed)
    expect(players[0].closed).toBe(1008)
  })

  test('another website cannot open a game', async () => {
    const stranger = new Client('', 'https://example.com')
    await until(() => stranger.closed)
    expect(stranger.welcome).toBeUndefined()
    expect(server.lobby.size).toBe(0)
  })
})

describe('files', () => {
  test('the page, room links and hashed assets', async () => {
    for (const path of ['/', '/BCDF', '/bcdf']) {
      const page = await fetch(`http://${address}${path}`)
      expect(await page.text()).toBe('<h1>game</h1>')
      expect(page.headers.get('cache-control')).toBe('no-cache')
      expect(page.headers.get('content-security-policy')).toContain("default-src 'self'")
    }
    const plain = await fetch(`http://${address}/assets/app-1.js`, { headers: { 'accept-encoding': 'identity' } })
    expect(await plain.text()).toBe('plain')
    expect(plain.headers.get('cache-control')).toContain('immutable')
    // fetch unpacks what it gets, and this file is not really packed: ask for the headers only
    const packed = await fetch(`http://${address}/assets/app-1.js`, { method: 'HEAD', headers: { 'accept-encoding': 'gzip, br' } })
    expect(packed.headers.get('content-encoding')).toBe('br')
    expect(packed.headers.get('content-length')).toBe(String('small'.length))
  })

  test('nothing outside the folder', async () => {
    for (const path of ['/..%2f..%2fetc%2fpasswd', '/%2e%2e/%2e%2e/etc/passwd', '/missing.js', '/%00']) {
      expect((await fetch(`http://${address}${path}`)).status).toBeGreaterThanOrEqual(400)
    }
  })

  test('health', async () => {
    expect(await (await fetch(`http://${address}/healthz`)).json()).toEqual({ ok: true, rooms: 0 })
  })
})
