import { describe, expect, test } from 'vitest'
import { Pass } from '../src/client/play/pass.ts'

describe('the 18+ pass', () => {
  const store = (): Pick<Storage, 'getItem' | 'setItem'> => {
    const kept = new Map<string, string>()
    return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) }
  }

  test('shows nothing until somebody says they are old enough, whatever the game says', () => {
    const pass = new Pass(store())
    expect(pass.shows('spicy')).toBe('off')
    pass.want('spicy')
    expect(pass.wanted).toBe('off')
    pass.confirm()
    expect(pass.shows('spicy')).toBe('spicy')
  })

  test('is kept for this tab, and works without storage', () => {
    const tab = store()
    const pass = new Pass(tab)
    pass.confirm()
    pass.want('rowdy')
    expect(new Pass(tab)).toMatchObject({ adult: true, wanted: 'rowdy' })
    expect(new Pass(store()).adult).toBe(false)
    expect(new Pass(null).adult).toBe(false)
  })
})
