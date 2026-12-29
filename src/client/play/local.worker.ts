import type { ClientMessage, Seat, ServerMessage } from '../../shared/protocol.ts'
import { Session, TICK_MS } from '../../shared/session.ts'

// the whole game for two people at one screen. it runs beside the page, so a heavy moment in the ice never
// makes the picture stutter.

export interface ToWorker {
  message: ClientMessage
  /** left out for anything done by whoever has the turn */
  seat?: Seat
}

const post = postMessage as (message: ServerMessage | ArrayBuffer, transfer?: Transferable[]) => void
const session = new Session(
  { send: (message) => post(message), sendSnapshot: (data) => post(data, [data]) },
  true,
  () => crypto.getRandomValues(new Uint32Array(1))[0]!,
)
session.game.state.connected = [true, true]
session.begin(Math.random() < 0.5 ? 0 : 1)

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  session.handle(data.seat ?? session.game.state.turn, data.message)
}
setInterval(() => session.tick(performance.now()), TICK_MS)
