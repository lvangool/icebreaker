import { beforeEach, describe, expect, test } from 'vitest'
import { CARDS, dealCards } from '../src/shared/dive-bar.ts'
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
const bothInBar = (): void => {
  for (const seat of [0, 1] as const) session.handle(seat, { type: 'bar', inside: true })
}
let clock = 0

beforeEach(() => {
  clock = 0
  start(false)
})

describe('who gets cards', () => {
  test('none are dealt until both players are in the bar', () => {
    session.handle(0, { type: 'bar', inside: true })
    expect(session.game.state).toMatchObject({ inBar: [true, false], cards: [] })
    session.begin()
    expect(session.game.state.cards).toEqual([])
    session.handle(1, { type: 'bar', inside: true })
    expect(session.game.state.cards.length).toBeGreaterThan(3)
  })

  test('no card is left when either of them walks out', () => {
    bothInBar()
    session.handle(1, { type: 'bar', inside: false })
    expect(session.game.state).toMatchObject({ inBar: [true, false], cards: [] })
  })

  test('walking back in brings new cards', () => {
    bothInBar()
    const before = JSON.stringify(session.game.state.cards)
    session.handle(1, { type: 'bar', inside: false })
    session.handle(1, { type: 'bar', inside: true })
    expect(session.game.state.cards.length).toBeGreaterThan(3)
    expect(JSON.stringify(session.game.state.cards)).not.toBe(before)
  })

  test('nothing is dealt while the game still waits for a player', () => {
    session = new Session({ send: () => {}, sendSnapshot: () => {} }, false, () => 3)
    bothInBar()
    expect(session.game.state).toMatchObject({ phase: 'waiting', cards: [] })
    session.begin(0)
    expect(session.game.state.cards.length).toBeGreaterThan(3)
  })

  test('picking the bar again does not deal again', () => {
    bothInBar()
    const before = JSON.stringify(session.game.state.cards)
    session.handle(0, { type: 'bar', inside: true })
    expect(JSON.stringify(session.game.state.cards)).toBe(before)
  })

  test('on one screen, one look counts for both', () => {
    start(true)
    session.handle(0, { type: 'bar', inside: true })
    expect(session.game.state.cards.length).toBeGreaterThan(3)
  })

  test('only a plain yes or no passes', () => {
    expect(parseClientMessage({ type: 'bar', inside: true, extra: 1 })).toEqual({ type: 'bar', inside: true })
    for (const inside of ['yes', 1, null, undefined]) expect(parseClientMessage({ type: 'bar', inside })).toBeNull()
  })
})

describe('the cards', () => {
  test('they are dealt to small blocks that still stand, each one once, and most of them are spicy', () => {
    const present = Uint8Array.from({ length: LARGE + 1 }, (_, i) => (i % 2 === 0 ? 1 : 0))
    let [spicy, all] = [0, 0]
    for (let seed = 0; seed < 40; seed++) {
      const cards = dealCards(seed, present)
      expect(cards.length).toBeGreaterThan(3)
      expect(cards.every(({ block }) => block < SMALL_COUNT && present[block] === 1)).toBe(true)
      expect(new Set(cards.map(({ block }) => block)).size).toBe(cards.length)
      expect(new Set(cards.map(({ card }) => card)).size).toBe(cards.length)
      all += cards.length
      spicy += cards.filter(({ card }) => CARDS[card]!.spicy).length
    }
    expect(spicy / all).toBeGreaterThan(0.6)
    expect(spicy).toBeLessThan(all)
  })

  test('knocking a card out plays it for whoever has the turn, and takes it out of the ice', () => {
    bothInBar()
    const { block, card } = session.game.state.cards[0]!
    const left = session.game.state.cards.length - 1
    session.handle(0, { type: 'strike', x: BLOCKS[block]!.x, z: BLOCKS[block]!.z, power: 1 })
    play(1500)
    expect(events().filter((event) => event.type === 'card')).toMatchObject([{ seat: 0, card }])
    expect(session.game.state.cards).toHaveLength(left)
    expect(session.game.state.cards.some((dealt) => dealt.block === block)).toBe(false)
  })

  test('a collapse plays one card, not a whole stack', () => {
    bothInBar()
    for (let block = 0; block < SMALL_COUNT; block++) session.game.playCard(block)
    expect(session.game.takeEvents().filter((event) => event.type === 'card')).toHaveLength(1)
    expect(session.game.state.cards).toEqual([])
  })

  test('the next turn may bring the next card', () => {
    bothInBar()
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
    bothInBar()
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
