import { describe, expect, test } from 'vitest'
import { BODY_COUNT, SHEET_Y } from '../src/shared/layout.ts'
import { cleanName, packSnapshot, parseClientMessage, unpackSnapshot } from '../src/shared/protocol.ts'
import { Session } from '../src/shared/session.ts'
import { Sheet } from '../src/shared/sheet.ts'

describe('messages from the network', () => {
  test('good ones pass, and extra fields are dropped', () => {
    expect(parseClientMessage({ type: 'strike', x: 1, z: 2, power: 0.5, seat: 1 }))
      .toEqual({ type: 'strike', x: 1, z: 2, power: 0.5 })
    expect(parseClientMessage({ type: 'again' })).toEqual({ type: 'again' })
  })

  test.each([
    null, 7, 'strike', {}, { type: 'start' },
    { type: 'strike', x: '1', z: 2, power: 1 },
    { type: 'aim', x: Number.NaN, z: 0, raise: 0 },
    { type: 'strike', x: Number.POSITIVE_INFINITY, z: 0, power: 0 },
    { type: 'name', name: 4 },
  ])('%j is ignored', (message) => {
    expect(parseClientMessage(message)).toBeNull()
  })
})

test('names are trimmed, shortened, and never empty', () => {
  expect(cleanName('  Ada \n Lovelace  ', 0)).toBe('Ada Lovelace')
  expect(cleanName('x'.repeat(50), 0)).toHaveLength(16)
  expect(cleanName('\u202e\u0000 ', 1)).toBe('Purple')
  expect(cleanName(undefined, 0)).toBe('Green')
})

test('a snapshot survives packing', () => {
  const sheet = new Sheet(5)
  sheet.remove(3)
  sheet.remove(30)
  const copy = unpackSnapshot(packSnapshot(1234.5, sheet))
  expect(copy.at).toBe(1234.5)
  expect(Array.from(copy.present)).toEqual(Array.from(sheet.present))
  for (let i = 0; i < BODY_COUNT * 3; i++) expect(copy.position[i]).toBeCloseTo(sheet.position[i]!, 1)
  for (let i = 0; i < BODY_COUNT * 4; i++) expect(copy.rotation[i]).toBeCloseTo(sheet.rotation[i]!, 3)
})

// the ice sags by about a tenth of a mm under its own weight
test('an untouched sheet is sent with every block level with its neighbours', () => {
  const session = new Session({ send: () => {}, sendSnapshot: () => {} }, true, () => 3)
  const { position } = unpackSnapshot(session.snapshot())
  for (let i = 0; i < BODY_COUNT; i++) expect(Math.abs(position[i * 3 + 1]! - SHEET_Y)).toBeLessThan(0.3)
})
