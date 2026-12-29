import { beforeEach, describe, expect, test } from 'vitest'
import { BLOCKS, LARGE } from '../src/shared/layout.ts'
import type { ServerMessage } from '../src/shared/protocol.ts'
import { Session } from '../src/shared/session.ts'

let sent: ServerMessage[]
let session: Session

const start = (shared: boolean): void => {
  let seed = 7
  sent = []
  session = new Session({ send: (message) => sent.push(message), sendSnapshot: () => {} }, shared, () => seed++)
  session.begin(0)
}
/** leave the penguin on nothing during the turn of seat 1 */
const loseAsPurple = (): void => {
  session.game.state.turn = 1
  for (let block = 0; block < LARGE; block++) session.game.sheet.remove(block)
  for (let now = 0; now < 3000; now += 16) session.tick(now)
  expect(session.game.state).toMatchObject({ phase: 'over', loser: 1, wins: [1, 0] })
}

describe('playing again', () => {
  describe('on two devices', () => {
    beforeEach(() => start(false))

    test('both have to ask, and the loser goes first', () => {
      loseAsPurple()
      session.handle(0, { type: 'again' })
      expect(session.game.state).toMatchObject({ phase: 'over', ready: [true, false] })
      expect(sent.at(-1)).toMatchObject({ type: 'state', state: { ready: [true, false] } })
      session.handle(1, { type: 'again' })
      expect(session.game.state).toMatchObject({ phase: 'playing', turn: 1, round: 2, wins: [1, 0], ready: [false, false] })
      expect(session.game.sheet.present.every((there) => there === 1)).toBe(true)
    })

    test('asking in the middle of a round does nothing', () => {
      session.handle(0, { type: 'again' })
      session.handle(1, { type: 'again' })
      expect(session.game.state).toMatchObject({ phase: 'playing', round: 1, ready: [false, false] })
    })
  })

  test('on one screen, one press is enough', () => {
    start(true)
    loseAsPurple()
    session.handle(0, { type: 'again' })
    expect(session.game.state).toMatchObject({ phase: 'playing', turn: 1, round: 2 })
  })
})

test('a mallet far outside the board is shown at its edge', () => {
  start(false)
  session.handle(0, { type: 'aim', x: 1e9, z: BLOCKS[0]!.z, raise: 7 })
  expect(sent.at(-1)).toMatchObject({ type: 'aim', seat: 0, x: 400, raise: 1 })
})
