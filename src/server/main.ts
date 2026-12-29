import { fileURLToPath } from 'node:url'
import { createGameServer } from './server.ts'

const port = Number(process.env.PORT ?? 8080)
const host = process.env.HOST ?? '0.0.0.0'
const server = createGameServer({
  staticRoot: process.env.STATIC_ROOT ?? fileURLToPath(new URL('../client', import.meta.url)),
  maxRooms: Number(process.env.MAX_ROOMS ?? 24),
})

server.http.listen(port, host, () => console.log(`icebreaker is listening on ${host}:${port}`))

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    server.stop().then(() => process.exit(0))
  })
}
