import qrcode from 'qrcode-generator'
import { type Card, type CardKind, type Night } from '../shared/after-dark.ts'
import { DEFAULT_NAMES, type GameState, NAME_LENGTH, other, ROOM_CODE, type Seat } from '../shared/protocol.ts'
import type { LookId } from './render/looks.ts'

// everything written on the screen. it knows nothing about ice: it shows a state and reports clicks.

export interface UiEvents {
  playShared(): void
  playRemote(room: string | null): void
  again(): void
  leave(): void
  look(id: LookId): void
  mute(muted: boolean): void
  rename(names: Array<[Seat, string]>): void
  /** the 18+ button */
  night(): void
}

const find = <T extends Element>(selector: string): T => {
  const element = document.querySelector<T>(selector)
  if (!element) throw new Error(`missing ${selector}`)
  return element
}

type Topic = 'rules' | 'invite' | 'over' | 'names' | 'trouble' | 'age' | 'night' | 'card'

const CARD_TITLE: Record<CardKind, string> = { drink: 'Drink', dare: 'Dare', confess: 'Confess' }

export class Ui {
  private readonly events: UiEvents
  private readonly dialog = find<HTMLDialogElement>('#sheet')
  private readonly inner = find<HTMLElement>('#sheet .inner')
  private topic: Topic | null = null
  private names = DEFAULT_NAMES
  private readonly bubble = find<HTMLElement>('#bubble')
  private bubbleTimer = 0
  /** what to show once the open box is closed */
  private next: (() => void) | null = null
  private noticeTimer = 0
  private muted = false
  private seat: Seat | null = null
  private shared = true

  constructor(events: UiEvents) {
    this.events = events
    find('#play-shared').addEventListener('click', () => events.playShared())
    find('#play-remote').addEventListener('click', () => events.playRemote(null))
    find<HTMLFormElement>('#join').addEventListener('submit', (event) => {
      event.preventDefault()
      const code = find<HTMLInputElement>('#code').value.trim().toUpperCase()
      if (ROOM_CODE.test(code)) events.playRemote(code)
      else this.notice('A code is four letters')
    })
    find('#help').addEventListener('click', () => this.showRules())
    find('#leave').addEventListener('click', () => events.leave())
    find('#night').addEventListener('click', () => events.night())
    find('#mute').addEventListener('click', () => this.setMuted(!this.muted, true))
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-look]')) {
      button.addEventListener('click', () => events.look(button.dataset.look as LookId))
    }
    for (const button of document.querySelectorAll<HTMLButtonElement>('.player')) {
      button.addEventListener('click', () => this.showNames())
    }
    // a button clicked with a pointer would keep the keyboard, and space would press it again instead of
    // swinging. this runs before the button acts, so a dialog does not hand the focus back to it either
    document.addEventListener('click', (event) => {
      if (event.detail > 0 && event.target instanceof Element) event.target.closest<HTMLElement>('button')?.blur()
    }, true)
    this.dialog.addEventListener('close', () => {
      // the browser reports this a moment later, when another box may already be open
      if (this.dialog.open) return
      this.topic = null
      const { next } = this
      this.next = null
      next?.()
    })
    this.dialog.addEventListener('click', (event) => {
      // a click outside the box lands on the dialog itself
      if (event.target === this.dialog && this.topic !== 'invite' && this.topic !== 'trouble') this.dialog.close()
    })
  }

  ready(): void {
    find('#loading').classList.add('done')
    find<HTMLElement>('#tools').hidden = false
  }

  showMenu(): void {
    this.close()
    find<HTMLElement>('#menu').hidden = false
    find<HTMLElement>('#score').hidden = true
    find<HTMLElement>('#leave').hidden = true
  }

  startGame(shared: boolean): void {
    this.shared = shared
    this.seat = null
    this.close()
    find<HTMLElement>('#menu').hidden = true
    find<HTMLElement>('#leave').hidden = false
    find<HTMLElement>('#stage').focus({ preventScroll: true })
  }

  setSeat(seat: Seat | null): void {
    this.seat = seat
  }

  setLook(id: LookId, busy: boolean): void {
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-look]')) {
      const chosen = button.dataset.look === id
      button.setAttribute('aria-checked', String(chosen))
      button.setAttribute('aria-busy', String(chosen && busy))
    }
  }

  setMuted(muted: boolean, tell = false): void {
    this.muted = muted
    const button = find<HTMLButtonElement>('#mute')
    button.textContent = muted ? 'Sound off' : 'Sound on'
    button.setAttribute('aria-pressed', String(muted))
    if (tell) this.events.mute(muted)
  }

  showState(state: GameState): void {
    this.names = state.names
    find<HTMLElement>('#score').hidden = state.phase === 'waiting'
    for (const button of document.querySelectorAll<HTMLButtonElement>('.player')) {
      const seat = Number(button.dataset.seat) as Seat
      button.querySelector('.name')!.textContent = this.nameOf(state, seat)
      button.querySelector('.wins')!.textContent = String(state.wins[seat])
      button.classList.toggle('active', state.phase === 'playing' && state.turn === seat)
      button.classList.toggle('away', !state.connected[seat])
      button.title = 'Change names'
    }
    find('#status').textContent = this.describe(state)
  }

  /** the line at the top while the fall is shown again */
  announceReplay(playing: boolean): void {
    this.hush()
    find('#status').textContent = playing ? 'Replay. Tap to skip' : ''
  }

  private nameOf(state: GameState, seat: Seat): string {
    const plain = state.names[seat] === DEFAULT_NAMES[seat]
    return !this.shared && this.seat === seat ? (plain ? 'You' : `${state.names[seat]} (you)`) : state.names[seat]
  }

  private describe(state: GameState): string {
    if (state.phase === 'over') return ''
    const mine = !this.shared && state.turn === this.seat
    const away = !this.shared && !state.connected[other(this.seat ?? 0)]
    if (away) return `${state.names[other(this.seat ?? 0)]} lost the connection. Their seat is kept.`
    const name = state.names[state.turn]
    if (state.committed >= 0) return mine ? 'Keep hitting until it falls' : `${name} keeps hitting until it falls`
    return mine ? 'Your turn. Choose a block' : this.shared ? `${name}, choose a block` : `${name} is choosing a block`
  }

  // --- dialogs

  showRules(): void {
    this.open('rules', 'How to play', `
      <ul>
        <li>Choose a block and hit it until it falls. Your first hit decides which block it is.</li>
        <li>Other blocks may fall with it. That is fine, as long as the penguin stays up.</li>
        <li>If the penguin falls in your turn, you lose.</li>
      </ul>
      <p><strong>To hit,</strong> press on a block, hold to raise the mallet, and let go. A quick tap is a light hit. Slide off the ice to change your mind.</p>
      <p><strong>To look around,</strong> drag next to the ice. Zoom with the wheel or two fingers. On a keyboard, use the arrows and space.</p>
      <div class="actions"><button type="button" class="main" data-do="close">Got it</button></div>`)
  }

  showInvite(room: string): void {
    const link = new URL(`/${room}`, location.href).href
    const code = qrcode(0, 'M')
    code.addData(link)
    code.make()
    // phones on a plain home network address have no share or clipboard function, so the link is always there to copy
    const canShare = typeof navigator.share === 'function'
    this.open('invite', 'Waiting for the other player', `
      <div class="invite">${code.createSvgTag({ cellSize: 4, margin: 8, scalable: true })}
        <div><p>Scan this, or go to this page and enter</p><p class="big">${room}</p></div></div>
      <p class="link">${link}</p>
      <div class="actions">
        <button type="button" class="main" data-do="copy">${canShare ? 'Share the link' : 'Copy the link'}</button>
        <button type="button" class="plain" data-do="leave">Back</button>
      </div>`, {
      copy: async () => {
        if (canShare) await navigator.share({ title: 'Icebreaker', url: link }).catch(() => {})
        else this.notice((await copy(link)) ? 'Link copied' : 'Select the link above to copy it')
      },
      leave: () => this.events.leave(),
    })
  }

  hideInvite(): void {
    if (this.topic === 'invite' || this.topic === 'trouble') this.close()
  }

  showOver(state: GameState): void {
    const loser = state.loser ?? 0
    const winner = other(loser)
    const title = this.shared || this.seat === null ? `${state.names[winner]} wins` : winner === this.seat ? 'You win' : 'You lose'
    const who = this.shared || loser !== this.seat ? state.names[loser] : 'You'
    const waiting = !this.shared && this.seat !== null && state.ready[this.seat]
    const asked = !this.shared && this.seat !== null && state.ready[other(this.seat)]
    this.open('over', title, `
      <p>${escape(who)} dropped the penguin, with ${state.cleared[0] + state.cleared[1]} blocks out. It stands ${state.wins[0]} to ${state.wins[1]}.</p>
      ${asked && !waiting ? `<p>${escape(state.names[other(this.seat!)])} wants to play again.</p>` : ''}
      <div class="actions">
        ${this.seat === null && !this.shared ? '' : `<button type="button" class="main" data-do="again" ${waiting ? 'disabled' : ''}>${waiting ? 'Waiting for the other player' : 'Play again'}</button>`}
        <button type="button" class="plain" data-do="leave">Back to the start</button>
      </div>`, { again: () => this.events.again(), leave: () => this.events.leave() })
  }

  // --- the 18+ part

  /** `night` is what the game is having, and `wanted` what this screen asked for */
  setNight(adult: boolean, night: Night, wanted: Night): void {
    const button = find<HTMLButtonElement>('#night')
    button.setAttribute('aria-pressed', String(night !== 'off'))
    button.classList.toggle('waiting', night === 'off' && wanted !== 'off')
    find<HTMLElement>('[data-look="bar"]').hidden = !adult
    if (night === 'off') this.hush()
  }

  showAgeCheck(confirmed: () => void): void {
    this.open('age', 'Adults only', `
      <p>After dark, the penguin swears like a sailor and there are cards frozen in the ice, with drinks, dares and confessions. Some are about sex. It is all words, no pictures.</p>
      <p>Only go on if everyone at this screen is 18 or older.</p>
      <div class="actions">
        <button type="button" class="main" data-do="confirm">We are all 18 or older</button>
        <button type="button" class="plain" data-do="close">Go back</button>
      </div>`, { confirm: confirmed })
  }

  showNight(wanted: Night, choose: (night: Night) => void): void {
    const option = (night: Night, title: string, text: string): string =>
      `<button type="button" class="main" data-do="${night}" aria-pressed="${night === wanted}">${title}<small>${text}</small></button>`
    const pick = (night: Night) => (): void => {
      this.dialog.close()
      choose(night)
    }
    this.open('night', 'After dark', `
      <div class="actions">
        ${option('rowdy', 'Rowdy', 'A foul-mouthed penguin, drinks and dares')}
        ${option('spicy', 'Spicy', 'All of that, and a much dirtier mind')}
        ${option('off', 'Off', 'A penguin with manners')}
      </div>
      <p>You may skip any card, and water counts as a drink. On two devices it starts when you have both said yes, at the milder of your two choices.</p>
      <p>There is also a new look, Bar.</p>`, { rowdy: pick('rowdy'), spicy: pick('spicy'), off: pick('off') })
  }

  showCard(card: Card, seat: Seat): void {
    const mine = this.shared || seat === this.seat
    const who = this.shared || !mine ? this.names[seat] : 'You'
    this.open('card', CARD_TITLE[card.kind], `
      <p class="who">${escape(who)} knocked this out of the ice</p>
      <p class="card-text">${escape(card.text)}</p>
      <div class="actions">
        <button type="button" class="main" data-do="close">${mine ? 'Done' : 'Go on'}</button>
        ${mine ? '<button type="button" class="plain" data-do="close">Skip it</button>' : ''}
      </div>`)
    this.dialog.dataset.kind = card.kind
  }

  /** words over the penguin's head */
  speak(text: string, seconds: number): void {
    clearTimeout(this.bubbleTimer)
    this.bubble.textContent = text
    this.bubble.hidden = false
    this.bubbleTimer = window.setTimeout(() => this.hush(), seconds * 1000 + 900)
  }

  private hush(): void {
    this.bubble.hidden = true
  }

  /** keep the words over a point on the screen, and all of them in view */
  placeBubble(x: number, y: number): void {
    if (this.bubble.hidden) return
    const { offsetWidth: width, offsetHeight: height } = this.bubble
    const above = y - height - 14
    // on a low screen there is no room over its head, so the words go beside it
    const beside = above < 58
    this.bubble.classList.toggle('beside', beside)
    const left = Math.max(12, Math.min(innerWidth - width - 12, beside ? x + 38 : x - width / 2))
    const top = beside ? Math.max(58, y) : above
    this.bubble.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`
    this.bubble.style.setProperty('--tail', `${Math.max(18, Math.min(width - 18, x - left)).toFixed(1)}px`)
  }

  showTrouble(title: string, text: string): void {
    this.open('trouble', title, `<p>${escape(text)}</p><div class="actions"><button type="button" class="main" data-do="leave">Back to the start</button></div>`, {
      leave: () => this.events.leave(),
    })
  }

  private showNames(): void {
    const seats: Seat[] = this.shared ? [0, 1] : this.seat === null ? [] : [this.seat]
    if (seats.length === 0) return
    const chosen = (seat: Seat): string => (this.names[seat] === DEFAULT_NAMES[seat] ? '' : this.names[seat])
    this.open('names', seats.length > 1 ? 'Names' : 'Your name', `
      <form method="dialog">
        ${seats.map((seat) => `<label>${this.shared ? `${DEFAULT_NAMES[seat]} mallet` : 'Name'}
          <input name="${seat}" maxlength="${NAME_LENGTH}" autocomplete="off" placeholder="${DEFAULT_NAMES[seat]}" value="${escape(chosen(seat))}" /></label>`).join('')}
        <div class="actions"><button type="submit" class="main">Save</button></div>
      </form>`)
    this.inner.querySelector('form')!.addEventListener('submit', (event) => {
      const data = new FormData(event.currentTarget as HTMLFormElement)
      this.events.rename(seats.map((seat) => [seat, String(data.get(String(seat)) ?? '')]))
    })
  }

  private open(topic: Topic, title: string, body: string, actions: Record<string, () => void> = {}): void {
    this.topic = topic
    this.dialog.dataset.topic = topic
    this.inner.innerHTML = `<h2 id="sheet-title" tabindex="-1">${escape(title)}</h2>${body}`
    this.inner.onclick = (event) => {
      const wanted = (event.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do
      // not this.close(): whatever waits behind this box should still show
      if (wanted === 'close') this.dialog.close()
      else if (wanted) actions[wanted]?.()
    }
    if (!this.dialog.open) this.dialog.showModal()
    // no text field may take the focus by itself: that would pop up a phone's keyboard
    this.inner.querySelector<HTMLElement>('h2')!.focus({ preventScroll: true })
  }

  /** show a box now, or as soon as the one that is open has been closed */
  whenClear(show: () => void): void {
    if (this.dialog.open) this.next = show
    else show()
  }

  /** close whatever is open, and forget what was waiting behind it */
  close(): void {
    this.topic = this.next = null
    if (this.dialog.open) this.dialog.close()
  }

  get showing(): Topic | null {
    return this.topic
  }

  /** a short message. `stay` keeps it until the next one */
  notice(text: string, stay = false): void {
    const box = find<HTMLElement>('#notice')
    clearTimeout(this.noticeTimer)
    box.textContent = text
    box.hidden = text === ''
    if (!stay && text) this.noticeTimer = window.setTimeout(() => (box.hidden = true), 3200)
  }
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // no clipboard without https: fall back to the old way, from inside the dialog so the focus may move there
    const field = document.createElement('textarea')
    field.value = text
    field.setAttribute('readonly', '')
    field.style.cssText = 'position:fixed;opacity:0;font-size:16px'
    ;(document.querySelector('dialog[open]') ?? document.body).append(field)
    field.select()
    const worked = document.execCommand('copy')
    field.remove()
    return worked
  }
}

const escape = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
