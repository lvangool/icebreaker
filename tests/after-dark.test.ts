import { beforeEach, describe, expect, test } from 'vitest'
import { CARDS, dealCards } from '../src/shared/after-dark.ts'
import { BLOCKS, LARGE, SMALL_COUNT } from '../src/shared/layout.ts'
import { type GameEvent, parseClientMessage, type ServerMessage } from '../src/shared/protocol.ts'
import { Session } from '../src/shared/session.ts'

let sent: ServerMessage[]
let session: Session

const start = (shared: boolean): void => {
  let seed = 7
  sent = []
  session = new Session({ send: (message) => sent.push(message), sendSnapshot: () => {} }, shared, () => seed++)
  session.begin(0)
}
const events = (): GameEvent[] => sent.flatMap((message) => (message.type === 'events' ? message.events : []))
const play = (duration: number): void => {
  for (let t = 0; t < duration; t += 16) session.tick((clock += 16))
}
let clock = 0

beforeEach(() => {
  clock = 0
  start(false)
})

describe('agreeing to it', () => {
  test('it is off until both players have agreed', () => {
    expect(session.game.state.night).toBe('off')
    session.handle(0, { type: 'night', level: 'rowdy' })
    expect(session.game.state).toMatchObject({ night: 'off', agreed: ['rowdy', 'off'] })
    expect(session.game.state.cards).toEqual([])
    session.handle(1, { type: 'night', level: 'rowdy' })
    expect(session.game.state.night).toBe('rowdy')
  })

  test('the milder wish counts', () => {
    session.handle(0, { type: 'night', level: 'spicy' })
    session.handle(1, { type: 'night', level: 'rowdy' })
    expect(session.game.state.night).toBe('rowdy')
  })

  test('either player can end it at once, and no card is left', () => {
    for (const seat of [0, 1] as const) session.handle(seat, { type: 'night', level: 'spicy' })
    expect(session.game.state.cards.length).toBeGreaterThan(0)
    session.handle(1, { type: 'night', level: 'off' })
    expect(session.game.state).toMatchObject({ night: 'off', cards: [] })
  })

  test('on one screen, one answer counts for both', () => {
    start(true)
    session.handle(0, { type: 'night', level: 'spicy' })
    expect(session.game.state.night).toBe('spicy')
  })

  test('only known levels pass', () => {
    expect(parseClientMessage({ type: 'night', level: 'spicy' })).toEqual({ type: 'night', level: 'spicy' })
    for (const level of ['xxx', 1, null, undefined, 'toString']) expect(parseClientMessage({ type: 'night', level })).toBeNull()
  })
})

describe('the cards', () => {
  test('they are dealt to small blocks that still stand, each one once, from the right deck', () => {
    const present = Uint8Array.from({ length: LARGE + 1 }, (_, i) => (i % 2 === 0 ? 1 : 0))
    for (const night of ['rowdy', 'spicy'] as const) {
      const cards = dealCards(night, 5, present)
      expect(cards.length).toBeGreaterThan(3)
      expect(cards.every(({ block }) => block < SMALL_COUNT && present[block] === 1)).toBe(true)
      expect(new Set(cards.map(({ block }) => block)).size).toBe(cards.length)
      expect(new Set(cards.map(({ card }) => card)).size).toBe(cards.length)
      expect(cards.every(({ card }) => CARDS[card] !== undefined && (night === 'spicy' || !CARDS[card]!.spicy))).toBe(true)
    }
    expect(dealCards('off', 5, present)).toEqual([])
  })

  test('knocking a card out plays it for whoever has the turn, and takes it out of the ice', () => {
    for (const seat of [0, 1] as const) session.handle(seat, { type: 'night', level: 'rowdy' })
    const { block, card } = session.game.state.cards[0]!
    const left = session.game.state.cards.length - 1
    session.handle(0, { type: 'strike', x: BLOCKS[block]!.x, z: BLOCKS[block]!.z, power: 1 })
    play(1500)
    expect(events().filter((event) => event.type === 'card')).toMatchObject([{ seat: 0, card }])
    expect(session.game.state.cards).toHaveLength(left)
    expect(session.game.state.cards.some((dealt) => dealt.block === block)).toBe(false)
  })

  test('a collapse plays one card, not a whole stack', () => {
    for (const seat of [0, 1] as const) session.handle(seat, { type: 'night', level: 'rowdy' })
    for (let block = 0; block < SMALL_COUNT; block++) session.game.playCard(block)
    expect(session.game.takeEvents().filter((event) => event.type === 'card')).toHaveLength(1)
    expect(session.game.state.cards).toEqual([])
  })

  test('the next turn may bring the next card', () => {
    for (const seat of [0, 1] as const) session.handle(seat, { type: 'night', level: 'rowdy' })
    for (const seat of [0, 1] as const) {
      const { block } = session.game.state.cards[0]!
      expect(session.game.state.turn).toBe(seat)
      for (let hits = 0; hits < 6 && session.game.state.turn === seat; hits++) {
        session.handle(seat, { type: 'strike', x: BLOCKS[block]!.x, z: BLOCKS[block]!.z, power: 1 })
        play(1500)
      }
    }
    expect(events().filter((event) => event.type === 'card')).toMatchObject([{ seat: 0 }, { seat: 1 }])
  })

  test('a new round deals new cards, and they can be played', () => {
    for (const seat of [0, 1] as const) session.handle(seat, { type: 'night', level: 'rowdy' })
    const before = JSON.stringify(session.game.state.cards)
    session.begin()
    expect(session.game.state.cards.length).toBeGreaterThan(3)
    expect(JSON.stringify(session.game.state.cards)).not.toBe(before)
    session.game.playCard(session.game.state.cards[0]!.block)
    session.begin()
    session.game.playCard(session.game.state.cards[0]!.block)
    expect(session.game.takeEvents().filter((event) => event.type === 'card')).toHaveLength(1)
  })
})
