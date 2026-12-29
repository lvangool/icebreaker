import { describe, expect, test } from 'vitest'
import { Patter } from '../src/client/play/patter.ts'

function listen(inBar: boolean): { patter: Patter; said: string[] } {
  const said: string[] = []
  // always in the mood to talk
  const patter = new Patter(() => 0)
  patter.onSay = (text) => said.push(text)
  patter.visitBar(inBar)
  return { patter, said }
}

describe('the penguin', () => {
  test('says nothing outside the bar', () => {
    const { patter, said } = listen(false)
    patter.hit(1)
    patter.card()
    patter.fall()
    patter.update(60, true, true)
    expect(said).toEqual([])
  })

  test('says hello once on the way in, and stops talking on the way out', () => {
    const { patter, said } = listen(true)
    patter.visitBar(true)
    expect(said).toHaveLength(1)
    patter.visitBar(false)
    patter.fall()
    expect(said).toHaveLength(1)
  })

  test('leaves room between remarks, but always gets its last words in', () => {
    const { patter, said } = listen(true)
    expect(said).toHaveLength(1)
    patter.hit(1)
    expect(said).toHaveLength(1)
    patter.fall()
    expect(said).toHaveLength(2)
    patter.update(20, false, false)
    patter.hit(1)
    expect(said).toHaveLength(3)
  })

  test('does not repeat itself until it has said everything', () => {
    const { patter, said } = listen(true)
    for (let n = 0; n < 8; n++) patter.landed()
    const landed = said.slice(1)
    expect(new Set(landed.slice(0, 6)).size).toBe(6)
  })

  test('holds its tongue during a replay, and loses no lines or patience over it', () => {
    const { patter, said } = listen(true)
    patter.update(20, false, false)
    patter.silent = true
    patter.hit(1)
    patter.fall()
    patter.landed()
    expect(said).toHaveLength(1)
    patter.silent = false
    patter.hit(1)
    expect(said).toHaveLength(2)
  })

  test('complains when nobody moves, but not when nobody has to', () => {
    const { patter, said } = listen(true)
    for (let n = 0; n < 40; n++) patter.update(1, false, false)
    expect(said).toHaveLength(1)
    for (let n = 0; n < 14; n++) patter.update(1, true, false)
    expect(said).toHaveLength(2)
  })
})
