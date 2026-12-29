import './style.css'
import { type GameState, ROOM_CODE, type Seat } from '../shared/protocol.ts'
import { CameraRig } from './play/camera.ts'
import { Input } from './play/input.ts'
import { recall, remember } from './play/link.ts'
import { Match } from './play/match.ts'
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

const canvas = document.querySelector<HTMLCanvasElement>('#stage')!
const sound = new Sound()
/** ?quality=high holds the picture there, for screenshots and for comparing */
const fixedQuality = QUALITIES[new URLSearchParams(location.search).get('quality') as Quality['name']]?.name
const keeper = new QualityKeeper(fixedQuality ?? firstGuess())
let match: Match | null = null
let look: LookId = savedLook()
let curtain = 0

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
  })
}

function showState(state: GameState, before: GameState | null): void {
  if (!match) return
  ui.showState(state)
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
      sound.finish(seat === null || state.loser !== seat)
      if (match?.state?.phase !== 'over') return
      rig.makeRoomBelow()
      ui.showOver(match.state)
    }, before === null ? 0 : CURTAIN_MS)
  }
}

function leave(): void {
  match?.close()
  match = null
  clearTimeout(curtain)
  ui.notice('')
  history.replaceState(null, '', '/')
  theatre.newRound(1)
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
  return saved && saved in LOOKS ? (saved as LookId) : 'ice'
}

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
  stage.render(time)
  if (!fixedQuality && keeper.watch(elapsed)) {
    stage.useQuality(keeper.quality, keeper.scale)
    theatre.fit()
  }
}
requestAnimationFrame(frame)

ui.setLook(look, false)
const code = location.pathname.slice(1)
ui.showMenu()
ui.ready()
if (ROOM_CODE.test(code)) play({ room: code.toUpperCase() })

// a small window into the game for automated checks
declare global { interface Window { icebreaker?: { phase(): string; quality(): string } } }
window.icebreaker = { phase: () => match?.state?.phase ?? 'menu', quality: () => `${keeper.quality} ${keeper.scale.toFixed(2)}` }
