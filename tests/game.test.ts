import { beforeEach, describe, expect, test } from 'vitest'
import { Game } from '../src/shared/game.ts'
import { BLOCKS, LARGE } from '../src/shared/layout.ts'
import type { Seat } from '../src/shared/protocol.ts'
import { at } from './helpers.ts'

let game: Game

const run = (duration: number): void => {
  for (let t = 0; t < duration; t += 16) game.advance(16)
}
const strike = (seat: Seat, block: number, power = 1): boolean => {
  const done = game.strike(seat, BLOCKS[block]!.x, BLOCKS[block]!.z, power)
  run(900)
  return done
}

beforeEach(() => {
  let seed = 40
  game = new Game(() => seed++)
  game.start(0)
})

describe('turns', () => {
  test('dropping a block passes the turn', () => {
    expect(strike(0, 0)).toBe(true)
    expect(game.sheet.present[0]).toBe(0)
    expect(game.state).toMatchObject({ turn: 1, committed: -1, cleared: [1, 0] })
  })

  test('ice that never comes to rest holds the turn for two seconds at most, and the page hears of the wait', () => {
    const restless = (duration: number): void => {
      for (let t = 0; t < duration; t += 16) {
        game.sheet.wake()
        game.advance(16)
      }
    }
    game.strike(0, BLOCKS[0]!.x, BLOCKS[0]!.z, 1)
    for (let t = 0; t < 1000 && game.sheet.present[0]; t += 16) game.advance(16)
    expect(game.sheet.present[0]).toBe(0)
    restless(300)
    expect(game.state).toMatchObject({ turn: 0, committed: 0, settling: false })
    restless(700)
    expect(game.state).toMatchObject({ turn: 0, committed: 0, settling: true })
    restless(1100)
    expect(game.state).toMatchObject({ turn: 1, committed: -1, settling: false })
  })

  test('only the player whose turn it is can strike', () => {
    expect(strike(1, 0)).toBe(false)
    expect(game.sheet.present[0]).toBe(1)
  })

  test('the first hit ties the turn to that block', () => {
    strike(0, 0, 0)
    expect(game.state).toMatchObject({ turn: 0, committed: 0 })
    // aiming far away still lands on the chosen block
    game.takeEvents()
    game.strike(0, BLOCKS[31]!.x, BLOCKS[31]!.z, 0)
    run(900)
    const swing = game.takeEvents().find((event) => event.type === 'swing')
    expect(swing).toMatchObject({ x: BLOCKS[0]!.x + 13, z: BLOCKS[0]!.z + 13 })
    expect(game.sheet.present[31]).toBe(1)
  })

  test('the penguin block, holes and the frame cannot be chosen', () => {
    strike(0, 0)
    for (const [x, z] of [[0, 0], [BLOCKS[0]!.x, BLOCKS[0]!.z], [95, 0], [Number.NaN, 0]] as const) {
      expect(game.strike(1, x, z, 1)).toBe(false)
    }
    expect(game.state.committed).toBe(-1)
  })

  test('a second strike has to wait until the mallet is up again', () => {
    expect(game.strike(0, BLOCKS[0]!.x, BLOCKS[0]!.z, 0)).toBe(true)
    game.advance(16)
    expect(game.strike(0, BLOCKS[0]!.x, BLOCKS[0]!.z, 0)).toBe(false)
  })
})

describe('the end', () => {
  /** leave one strip, so the next block to go takes the penguin with it */
  const leaveStrip = (): number => {
    const strip = [at(0, 2), at(1, 2), at(4, 2), at(5, 2)]
    for (let block = 0; block < LARGE; block++) if (!strip.includes(block)) game.sheet.remove(block)
    game.sheet.takeEvents()
    run(1500)
    return strip[0]!
  }

  test('whoever drops the penguin loses, and starts the next round', () => {
    const last = leaveStrip()
    expect(game.state.phase).toBe('playing')
    strike(0, last)
    expect(game.state).toMatchObject({ phase: 'over', loser: 0, wins: [0, 1] })
    expect(game.takeEvents().some((event) => event.type === 'gone' && event.block === LARGE)).toBe(true)

    game.start()
    expect(game.state).toMatchObject({ phase: 'playing', turn: 0, round: 2, loser: null, wins: [0, 1] })
    expect(game.sheet.present[LARGE]).toBe(1)
  })

  test('nobody can strike once it is over', () => {
    strike(0, leaveStrip())
    expect(strike(1, at(5, 2))).toBe(false)
  })
})
