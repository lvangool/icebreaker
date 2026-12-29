import { isNight, type Night } from '../../shared/after-dark.ts'

// who may see the 18+ part on this screen. nobody, until somebody says they are old enough. it is kept for
// this tab only: on a shared family tablet the next visitor has to answer for themselves.

const KEY = 'icebreaker-night'

export class Pass {
  /** somebody at this screen said that everyone here is 18 or older */
  adult: boolean
  /** what they would like to play. the game itself only follows once both players agree */
  wanted: Night
  private readonly store: Pick<Storage, 'getItem' | 'setItem'> | null

  constructor(store: Pick<Storage, 'getItem' | 'setItem'> | null) {
    this.store = store
    // only a confirmed screen ever saves a level, so any level at all means yes, even 'off'
    const saved = store?.getItem(KEY) ?? null
    this.adult = isNight(saved)
    this.wanted = isNight(saved) ? saved : 'off'
  }

  confirm(): void {
    this.adult = true
    this.keep()
  }

  want(night: Night): void {
    if (!this.adult) return
    this.wanted = night
    this.keep()
  }

  /** what may be shown here of the night the game is having */
  shows(night: Night): Night {
    return this.adult ? night : 'off'
  }

  private keep(): void {
    try {
      this.store?.setItem(KEY, this.wanted)
    } catch {
      // storage may be full or blocked. then the question simply comes back after a reload
    }
  }
}

/** storage may be blocked altogether, and then even asking for it throws */
export function tabStorage(): Storage | null {
  try {
    return sessionStorage
  } catch {
    return null
  }
}
