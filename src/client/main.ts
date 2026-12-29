import './style.css'
import { CARDS, type Night } from '../shared/after-dark.ts'
import { type GameState, other, ROOM_CODE, type Seat } from '../shared/protocol.ts'
import { CameraRig } from './play/camera.ts'
import { Input } from './play/input.ts'
import { recall, remember } from './play/link.ts'
import { Match } from './play/match.ts'
import { Pass, tabStorage } from './play/pass.ts'
import { Theatre } from './play/theatre.ts'
import { LOOKS, type LookId } from './render/looks.ts'
import { firstGuess, QUALITIES, type Quality, QualityKeeper } from './render/quality.ts'
import { Stage } from './render/stage.ts'
import { Sound } from './sound.ts'
import { Ui } from './ui.ts'

const NAME_KEY = 'icebreaker-name'
const LOOK_KEY = 'icebreaker-look'
const MUTE_KEY = 'icebreaker-muted'
/** let the penguin finish falling before anything covers it */
const CURTAIN_MS = 4300
/** a card is only read out once its block has hit the table */
const CARD_MS = 1100

const canvas = document.querySelector<HTMLCanvasElement>('#stage')!
const sound = new Sound()
/** ?quality=high holds the picture there, for screenshots and for comparing */
const fixedQuality = QUALITIES[new URLSearchParams(location.search).get('quality') as Quality['name']]?.name
const keeper = new QualityKeeper(fixedQuality ?? firstGuess())
const pass = new Pass(tabStorage())
let match: Match | null = null
let look: LookId = savedLook()
let curtain = 0
let cardTimer = 0
/** people who asked for less movement are not shown a replay by surprise */
const calm = matchMedia('(prefers-reduced-motion: reduce)')

const ui = new Ui({
  playShared: () => play('shared'),
  playRemote: (room) => play({ room }),
  again: () => match?.send({ type: 'again' }),
  leave,
  look: (id) => void setLook(id),
  mute: (muted) => {
    sound.setMuted(muted)
    remember(MUTE_KEY, muted ? 'yes' : 'no')
  },
  rename: (names) => {
    for (const [seat, name] of names) match?.send({ type: 'name', name }, seat)
    if (match && !match.shared) remember(NAME_KEY, names[0]![1])
  },
  night: askAge,
})
const muted = recall(MUTE_KEY) === 'yes'
ui.setMuted(muted)
sound.setMuted(muted)

const { stage, rig, theatre, input } = await setTheStage()

async function setTheStage(): Promise<{ stage: Stage; rig: CameraRig; theatre: Theatre; input: Input }> {
  let stage: Stage
  try {
    stage = new Stage(canvas, keeper.quality)
  } catch {
    document.querySelector('#loading span')!.textContent = 'This browser can’t show 3D graphics. Try a newer one, or turn on hardware acceleration.'
    throw new Error('webgl2 is not available')
  }
  const rig = new CameraRig(stage.camera)
  const theatre = await Theatre.create(stage, sound, rig)
  await theatre.setLook(look)
  theatre.onSay = (text, seconds) => ui.speak(text, seconds)
  const input = new Input(canvas, stage.camera, {
    aim: (at) => match?.aim(at),
    strike: (at, power) => match?.strike(at, power),
    orbit: (dx, dy) => rig.orbit(dx, dy),
    zoom: (factor) => rig.zoom(factor),
    recentre: () => rig.recentre(),
    touched: () => sound.wake(),
  })
  return { stage, rig, theatre, input }
}

function play(where: 'shared' | { room: string | null }): void {
  sound.wake()
  match?.close()
  clearTimeout(curtain)
  clearTimeout(cardTimer)
  const shared = where === 'shared'
  ui.startGame(shared)
  rig.recentre()
  rig.setView('play')
  match = new Match(theatre, input, where, {
    state: showState,
    welcome: (room, seat) => {
      ui.setSeat(seat)
      rig.setSeat(seat ?? 0, false)
      history.replaceState(null, '', `/${room}`)
      const name = recall(NAME_KEY)
      if (name && seat !== null) match?.send({ type: 'name', name })
      askForNight(true)
      if (seat === null) ui.notice('Both seats are taken, so you are watching')
    },
    refused: (reason) => reason === 'no-room'
      ? ui.showTrouble('That game is gone', 'The code is wrong, or the game ended a while ago. Start a new one and send a new link.')
      : ui.showTrouble('It is busy', 'There are too many games going on right now. Try again in a few minutes.'),
    status: (status) => {
      if (status === 'lost') ui.notice('Connection lost. Trying again', true)
      else if (status === 'closed') ui.showTrouble('This game moved', 'It was opened on another screen, or it has ended.')
      else ui.notice('')
    },
    card: (seat, index) => {
      const card = CARDS[index]
      if (!card || !pass.adult) return
      clearTimeout(cardTimer)
      cardTimer = window.setTimeout(() => ui.whenClear(() => ui.showCard(card, seat)), CARD_MS)
    },
  })
  if (shared) askForNight(false)
}

/** tell the game what this screen wants. `always` also says no, in case the seat still remembers a yes */
function askForNight(always: boolean): void {
  if (always || pass.wanted !== 'off') match?.send({ type: 'night', level: pass.wanted })
}

/** the 18+ button: first the question, and only then the choice */
function askAge(): void {
  if (pass.adult) {
    chooseNight()
    return
  }
  ui.showAgeCheck(() => {
    pass.confirm()
    showNight(match?.state ?? null)
    chooseNight()
  })
}

/** what the player on the other device agreed to, or null when there is no such player */
function rivalWants(state: GameState | null): Night | null {
  if (!match || !state || match.shared || match.seat === null) return null
  return state.agreed[other(match.seat)]
}

function chooseNight(): void {
  ui.showNight(pass.wanted, (night) => {
    pass.want(night)
    askForNight(true)
    showNight(match?.state ?? null)
    if (!match) ui.notice(night === 'off' ? 'The penguin will behave' : 'It starts with your next game')
    else if (night !== 'off' && rivalWants(match.state) === 'off') ui.notice('It starts when the other player says yes too')
  })
}

/** nothing of it shows on a screen where nobody said they were old enough, not even to somebody watching */
function showNight(state: GameState | null): void {
  const night: Night = pass.shows(state?.night ?? 'off')
  ui.setNight(pass.adult, night, pass.wanted)
  theatre.showNight(night, state?.cards ?? [])
}

function showState(state: GameState, before: GameState | null): void {
  if (!match) return
  ui.showState(state)
  showNight(state)
  const asked = (rivalWants(state) ?? 'off') !== 'off' && (rivalWants(before) ?? 'off') === 'off'
  if (asked && pass.wanted === 'off') ui.notice(`${state.names[other(match.seat!)]} wants to play the 18+ version. Press 18+ to join in`)
  if (state.phase === 'waiting') {
    const room = location.pathname.slice(1)
    if (ui.showing !== 'invite') ui.showInvite(room)
    return
  }
  ui.hideInvite()

  const newTurn = state.turn !== before?.turn || state.round !== before.round
  if (state.phase === 'playing') {
    if (state.round !== before?.round) {
      clearTimeout(curtain)
      clearTimeout(cardTimer)
      ui.close()
      rig.setView('play')
    }
    if (newTurn) {
      if (match.shared) rig.setSeat(state.turn, true)
      if (match.shared || state.turn === match.seat) sound.turn(state.turn)
    }
    return
  }
  // already on the table: keep it up to date. otherwise wait for the penguin
  if (ui.showing === 'over') ui.showOver(state)
  else if (before?.phase !== 'over') {
    const seat: Seat | null = match.shared ? null : match.seat
    curtain = window.setTimeout(() => {
      // a card may still be open, and it goes first
      ui.whenClear(() => (before === null || calm.matches ? showResult(seat) : showFallAgain(seat)))
    }, before === null ? 0 : CURTAIN_MS)
  }
}

/** the hit that did it, in slow motion, and then the result */
function showFallAgain(seat: Seat | null): void {
  if (match?.state?.phase !== 'over') return
  const hit = match.startReplay(() => {
    ui.announceReplay(false)
    rig.setView('fall')
    showResult(seat)
  })
  if (!hit) {
    showResult(seat)
    return
  }
  ui.announceReplay(true)
  rig.filmReplay(hit)
}

function showResult(seat: Seat | null): void {
  ui.whenClear(() => {
    if (match?.state?.phase !== 'over') return
    sound.finish(seat === null || match.state.loser !== seat)
    rig.makeRoomBelow()
    ui.showOver(match.state)
  })
}

function leave(): void {
  match?.close()
  match = null
  clearTimeout(curtain)
  clearTimeout(cardTimer)
  ui.notice('')
  history.replaceState(null, '', '/')
  theatre.newRound(1)
  showNight(null)
  rig.setView('menu')
  ui.showMenu()
}

async function setLook(id: LookId): Promise<void> {
  look = id
  ui.setLook(id, true)
  remember(LOOK_KEY, id)
  try {
    await theatre.setLook(id)
  } catch {
    ui.notice('That look could not be loaded. Check the connection and try again')
  }
  // somebody may have picked another one in the meantime
  if (look === id) ui.setLook(theatre.stage.look.id, false)
}

function savedLook(): LookId {
  const saved = new URLSearchParams(location.search).get('look') ?? recall(LOOK_KEY)
  if (!saved || !(saved in LOOKS)) return 'ice'
  const id = saved as LookId
  return LOOKS[id].adult && !pass.adult ? 'ice' : id
}

canvas.addEventListener('pointerdown', () => match?.skipReplay())
window.addEventListener('keydown', ({ key }) => {
  if (key === ' ' || key === 'Enter' || key === 'Escape') match?.skipReplay()
})
window.addEventListener('resize', () => {
  stage.resize()
  theatre.fit()
})

let last = performance.now()
let time = 0
function frame(now: number): void {
  requestAnimationFrame(frame)
  const elapsed = now - last
  last = now
  if (elapsed <= 0) return
  const dt = Math.min(elapsed / 1000, 0.1)
  match?.update(dt)
  time += theatre.update(dt, match?.acting ?? match?.state?.turn ?? null)
  for (const hand of theatre.hands) hand.update(theatre.playback?.now ?? now, dt)
  rig.update(dt, theatre.birdPlace)
  const head = theatre.birdHead.project(stage.camera)
  ui.placeBubble(((head.x + 1) / 2) * innerWidth, ((1 - head.y) / 2) * innerHeight)
  stage.render(time)
  if (!fixedQuality && keeper.watch(elapsed)) {
    stage.useQuality(keeper.quality, keeper.scale)
    theatre.fit()
  }
}
requestAnimationFrame(frame)

ui.setLook(look, false)
showNight(null)
const code = location.pathname.slice(1)
ui.showMenu()
ui.ready()
if (ROOM_CODE.test(code)) play({ room: code.toUpperCase() })

// a small window into the game for automated checks
declare global { interface Window { icebreaker?: { phase(): string; quality(): string } } }
window.icebreaker = { phase: () => match?.state?.phase ?? 'menu', quality: () => `${keeper.quality} ${keeper.scale.toFixed(2)}` }
