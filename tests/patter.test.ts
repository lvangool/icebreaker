import { describe, expect, test } from 'vitest'
import { Patter } from '../src/client/play/patter.ts'

function listen(night: 'off' | 'rowdy' | 'spicy'): { patter: Patter; said: string[] } {
  const said: string[] = []
  // always in the mood to talk
  const patter = new Patter(() => 0)
  patter.onSay = (text) => said.push(text)
  patter.setNight(night)
  return { patter, said }
}

describe('the penguin', () => {
  test('says nothing on an ordinary day', () => {
    const { patter, said } = listen('off')
    patter.hit(1)
    patter.card()
    patter.fall()
    patter.update(60, true, true)
    expect(said).toEqual([])
  })

  test('leaves room between remarks, but always gets its last words in', () => {
    const { patter, said } = listen('rowdy')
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
    const { patter, said } = listen('spicy')
    for (let n = 0; n < 8; n++) patter.landed()
    const landed = said.slice(1)
    expect(new Set(landed.slice(0, 6)).size).toBe(6)
  })

  test('holds its tongue during a replay, and loses no lines or patience over it', () => {
    const { patter, said } = listen('rowdy')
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
    const { patter, said } = listen('rowdy')
    for (let n = 0; n < 40; n++) patter.update(1, false, false)
    expect(said).toHaveLength(1)
    for (let n = 0; n < 14; n++) patter.update(1, true, false)
    expect(said).toHaveLength(2)
  })
})
