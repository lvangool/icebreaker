import { createRandom } from '../shared/random.ts'
import type { LookId } from './render/looks.ts'
import type { PenguinSound } from './render/penguin.ts'

// every sound is made on the spot from noise and decaying tones, the way struck things really ring. so no
// two hits sound the same, and hits, cracks and falls follow how hard the ice was really struck.

type Tone = [frequency: number, seconds: number, loudness: number]

const ICE: Tone[] = [[1840, 0.05, 0.5], [2710, 0.07, 0.42], [3960, 0.045, 0.34], [5480, 0.032, 0.26], [7350, 0.02, 0.18]]
const HOLLOW: Tone[] = [[640, 0.055, 0.7], [1130, 0.045, 0.5], [1720, 0.03, 0.34], [2850, 0.018, 0.2]]
const WOOD: Tone[] = [[108, 0.12, 0.9], [196, 0.09, 0.7], [334, 0.06, 0.4], [610, 0.03, 0.2]]
const MALLET: Tone[] = [[410, 0.05, 0.45], [905, 0.03, 0.3]]

export class Sound {
  private context: BaseAudioContext | null = null
  private out!: GainNode
  private echo!: GainNode
  private noise!: AudioBuffer
  private weather: { gain: GainNode; stop: () => void } | null = null
  private look: LookId = 'ice'
  private muted = false
  /** many things land at once when the sheet gives way: don't let them pile up into a roar */
  private busy = 0
  private static readonly VOLUME = 2.7

  /** browsers only allow sound after a tap or a key, so this is called from one */
  wake(): void {
    // somebody who follows a link has not touched the page yet: the first press will wake it
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
    if (!this.context) this.start(new AudioContext({ latencyHint: 'interactive' }))
    const { context } = this
    if (context instanceof AudioContext && context.state === 'suspended') void context.resume()
  }

  start(context: BaseAudioContext): void {
    this.context = context
    this.noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

    const limit = context.createDynamicsCompressor()
    limit.threshold.value = -9
    limit.ratio.value = 9
    limit.attack.value = 0.002
    limit.release.value = 0.12
    limit.connect(context.destination)
    this.out = context.createGain()
    this.out.gain.value = this.muted ? 0 : Sound.VOLUME
    this.out.connect(limit)
    const room = context.createConvolver()
    room.buffer = this.roomTone(0.55)
    this.echo = context.createGain()
    this.echo.gain.value = 0.2
    this.echo.connect(room).connect(this.out)
    this.setLook(this.look)
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (this.context) this.out.gain.setTargetAtTime(muted ? 0 : Sound.VOLUME, this.context.currentTime, 0.03)
  }

  setLook(look: LookId): void {
    this.look = look
    if (!this.context) return
    this.echo.gain.value = look === 'arctic' ? 0.09 : 0.2
    this.weather?.stop()
    this.weather = null
    if (look === 'arctic') this.weather = this.startWeather()
  }

  // --- the game

  swing(power: number): void {
    this.hiss({ from: 380 + power * 500, to: 1300 + power * 1500, q: 1.1, attack: 0.03, seconds: 0.08, loud: 0.04 + 0.2 * power })
  }

  /** the mallet lands. a tired block sounds duller and crunches more */
  hit(strength: number, worn: number, x: number): void {
    const pan = x / 260
    if (this.look === 'plastic') {
      this.ring(HOLLOW, 0.2 + 0.55 * strength, { pan, detune: 0.12 })
      this.hiss({ from: 2600, to: 1400, q: 0.8, attack: 0.001, seconds: 0.012, loud: 0.12 + 0.25 * strength, pan })
      this.thump(150, 0.05, 0.2 * strength, pan)
      return
    }
    this.ring(ICE, (0.13 + 0.4 * strength) * (1 - worn * 0.45), { pan, detune: 0.1, stretch: 1 - worn * 0.4 })
    this.ring(MALLET, 0.12 + 0.25 * strength, { pan, detune: 0.05 })
    this.thump(170 - 50 * worn, 0.07, 0.18 + 0.5 * strength, pan)
    this.hiss({ from: 5200, to: 2100, q: 0.6, attack: 0.001, seconds: 0.018 + 0.03 * strength, loud: 0.16 + 0.32 * strength, pan })
    this.crackle(strength * (0.6 + worn), pan)
  }

  /** ice splitting: a burst of tiny clicks that thins out */
  crackle(amount: number, pan = 0, delay = 0): void {
    if (!this.context || amount < 0.08 || this.look === 'plastic') return
    const clicks = Math.round(4 + 20 * amount)
    let when = delay
    for (let n = 0; n < clicks; n++) {
      when += Math.random() ** 2 * 0.028 * (1 + n * 0.09)
      this.hiss({
        from: 2400 + Math.random() * 5200, to: 1800 + Math.random() * 2600, q: 5, attack: 0.0004, seconds: 0.003 + Math.random() * 0.009,
        loud: (0.2 + 0.5 * Math.random()) * Math.min(1, amount) * (1 - n / clicks) ** 0.6, delay: when, pan: pan + (Math.random() - 0.5) * 0.3,
      })
    }
  }

  /** a splinter skipping over the ice */
  tick(speed: number, x: number): void {
    if (!this.room()) return
    const f = 4200 + Math.random() * 5200
    this.ring([[f, 0.016, 0.6], [f * 1.53, 0.011, 0.4]], Math.min(0.14, speed / 8500), { pan: x / 260, detune: 0 })
  }

  land(kind: 'ground' | 'block' | 'splash', strength: number, x: number, heavy = 1): void {
    if (!this.room()) return
    const pan = x / 260
    const force = Math.min(1, strength / 1.7)
    if (kind === 'splash') {
      this.splash(force * heavy, pan)
      return
    }
    const body = this.look === 'plastic' ? HOLLOW : ICE
    this.ring(body, (this.look === 'plastic' ? 0.3 : 0.2) * force, { pan, detune: 0.14, lower: 1 / Math.cbrt(heavy) })
    if (kind === 'ground') {
      this.ring(WOOD, 0.62 * force * Math.min(1.5, heavy), { pan, detune: 0.1 })
      this.hiss({ from: 900, to: 300, q: 0.7, attack: 0.001, seconds: 0.03, loud: 0.3 * force, pan })
    }
  }

  /** the big block lets go */
  collapse(): void {
    this.crackle(1, -0.2)
    this.crackle(1, 0.2, 0.06)
    this.thump(62, 0.5, 0.5)
    this.hiss({ from: 700, to: 160, q: 0.5, attack: 0.02, seconds: 0.5, loud: 0.22 })
  }

  /** a block that slides a little under a hit */
  creak(amount: number, x: number): void {
    if (!this.context || amount < 0.1) return
    const start = 190 + Math.random() * 160
    this.voice({ type: 'sawtooth', from: start, to: start * (0.75 + Math.random() * 0.15), seconds: 0.07 + 0.12 * amount, loud: 0.035 * amount, filter: 1500, q: 7, rasp: 55, pan: x / 260 })
  }

  bird(sound: PenguinSound, strength: number): void {
    switch (sound) {
      case 'call':
        // a gentoo throws its head back and brays: a rough note on every breath in and out
        for (let n = 0; n < 5; n++) {
          const inward = n % 2 === 1
          this.voice({
            type: 'sawtooth', from: inward ? 520 : 395, to: inward ? 640 : 330, seconds: inward ? 0.13 : 0.24, loud: 0.085 * strength * (1 - n * 0.09),
            filter: inward ? 1900 : 1250, q: 3.2, rasp: inward ? 34 : 47, delay: 0.25 + n * 0.27,
          })
        }
        return
      case 'alarm':
        this.voice({ type: 'sawtooth', from: 610 + Math.random() * 130, to: 430, seconds: 0.2, loud: 0.14 * strength, filter: 1750, q: 3, rasp: 62 })
        return
      case 'squeak':
        this.voice({ type: 'triangle', from: 780 + Math.random() * 240, to: 1180, seconds: 0.07, loud: 0.07 * strength, filter: 2600, q: 2, rasp: 40 })
        return
      case 'flap':
        for (let n = 0; n < 6; n++) this.hiss({ from: 420, to: 240, q: 1, attack: 0.02, seconds: 0.05, loud: 0.26 * strength, delay: 0.25 + n * 0.125 })
        return
      case 'shake':
        for (let n = 0; n < 9; n++) this.hiss({ from: 1700, to: 1100, q: 0.9, attack: 0.01, seconds: 0.022, loud: 0.18 * strength, delay: 0.12 + n * 0.075 })
        return
      case 'step':
        this.hiss({ from: 1500, to: 700, q: 1.2, attack: 0.002, seconds: 0.012, loud: 0.3 * Math.min(1, strength) })
        return
      case 'mutter':
        // here the strength is how many seconds it talks: a rough syllable every so often, never two alike
        for (let when = 0.03; when < strength - 0.1; when += 0.1 + Math.random() * 0.11) {
          const pitch = 300 + Math.random() * 190
          this.voice({
            type: 'sawtooth', from: pitch, to: pitch * (0.78 + Math.random() * 0.4), seconds: 0.05 + Math.random() * 0.07, loud: 0.05,
            filter: 900 + Math.random() * 1100, q: 4, rasp: 38 + Math.random() * 20, delay: when,
          })
        }
        return
      case 'splash':
        this.splash(1, 0)
    }
  }

  /** a soft double note when the turn passes, higher for one player than for the other */
  turn(seat: number): void {
    const base = seat === 0 ? 523 : 659
    this.voice({ type: 'sine', from: base, to: base, seconds: 0.16, loud: 0.035, filter: 4000, q: 0.5 })
    this.voice({ type: 'sine', from: base * 1.5, to: base * 1.5, seconds: 0.28, loud: 0.03, filter: 4000, q: 0.5, delay: 0.09 })
  }

  finish(won: boolean): void {
    const notes = won ? [523, 659, 784, 1047] : [440, 392, 330, 262]
    notes.forEach((f, n) => this.voice({ type: 'triangle', from: f, to: f, seconds: n === 3 ? 0.7 : 0.22, loud: 0.05, filter: 2600, q: 0.5, delay: n * 0.13 }))
  }

  // --- building blocks

  private room(): boolean {
    if (!this.context) return false
    const now = this.context.currentTime
    if (now < this.busy) return false
    this.busy = now + 0.007
    return true
  }

  private splash(force: number, pan: number): void {
    this.hiss({ from: 2600, to: 500, q: 0.5, attack: 0.008, seconds: 0.16 + 0.3 * force, loud: 0.3 + 0.4 * force, pan })
    this.hiss({ from: 520, to: 180, q: 0.8, attack: 0.012, seconds: 0.14, loud: 0.4 * force, pan })
    // air that was dragged under comes back up as bubbles, each with a rising note
    for (let n = 0; n < 5 + 9 * force; n++) {
      const f = 320 + Math.random() * 760
      this.voice({ type: 'sine', from: f, to: f * 1.7, seconds: 0.03 + Math.random() * 0.05, loud: 0.05 * force, filter: 5000, q: 0.3, delay: 0.1 + Math.random() * 0.55, pan })
    }
  }

  private ring(tones: Tone[], loud: number, how: { pan?: number; detune: number; stretch?: number; lower?: number }): void {
    const { context } = this
    if (!context || loud < 0.002) return
    const now = context.currentTime
    const end = this.exit(how.pan ?? 0)
    for (const [f, seconds, share] of tones) {
      const tone = context.createOscillator()
      tone.frequency.value = f * (how.lower ?? 1) * (1 + (Math.random() - 0.5) * how.detune * 2)
      const gain = context.createGain()
      const long = seconds * (how.stretch ?? 1) * (0.8 + Math.random() * 0.4)
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(loud * share, now + 0.0008)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + long * 5)
      tone.connect(gain).connect(end)
      tone.start(now)
      tone.stop(now + long * 5 + 0.01)
    }
  }

  private thump(frequency: number, seconds: number, loud: number, pan = 0): void {
    const { context } = this
    if (!context) return
    const now = context.currentTime
    const tone = context.createOscillator()
    tone.frequency.setValueAtTime(frequency * 1.9, now)
    tone.frequency.exponentialRampToValueAtTime(frequency, now + 0.025)
    const gain = context.createGain()
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(loud, now + 0.002)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds * 3)
    tone.connect(gain).connect(this.exit(pan))
    tone.start(now)
    tone.stop(now + seconds * 3 + 0.02)
  }

  private hiss(how: {
    from: number; to: number; q: number; attack: number; seconds: number; loud: number; delay?: number; pan?: number
  }): void {
    const { context } = this
    if (!context || how.loud < 0.002) return
    const now = context.currentTime + (how.delay ?? 0)
    const source = context.createBufferSource()
    source.buffer = this.noise
    const filter = context.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = how.q
    filter.frequency.setValueAtTime(how.from, now)
    filter.frequency.exponentialRampToValueAtTime(how.to, now + how.attack + how.seconds * 2)
    const gain = context.createGain()
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(how.loud, now + how.attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + how.attack + how.seconds * 4)
    source.connect(filter).connect(gain).connect(this.exit(how.pan ?? 0))
    source.start(now, Math.random() * 1.5, how.attack + how.seconds * 4 + 0.02)
  }

  private voice(how: {
    type: OscillatorType; from: number; to: number; seconds: number; loud: number; filter: number; q: number
    rasp?: number; delay?: number; pan?: number
  }): void {
    const { context } = this
    if (!context) return
    const now = context.currentTime + (how.delay ?? 0)
    const end = now + how.seconds
    const tone = context.createOscillator()
    tone.type = how.type
    tone.frequency.setValueAtTime(how.from, now)
    tone.frequency.linearRampToValueAtTime(how.to, end)
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = how.filter
    filter.Q.value = how.q
    const gain = context.createGain()
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(how.loud, now + Math.min(0.02, how.seconds * 0.25))
    gain.gain.setValueAtTime(how.loud, now + how.seconds * 0.55)
    gain.gain.exponentialRampToValueAtTime(0.0001, end + 0.04)
    tone.connect(filter).connect(gain)
    if (how.rasp) {
      // a rough throat: the note flutters many times a second
      const flutter = context.createOscillator()
      flutter.type = 'square'
      flutter.frequency.value = how.rasp * (0.9 + Math.random() * 0.2)
      const depth = context.createGain()
      depth.gain.value = 0.42
      const tremble = context.createGain()
      tremble.gain.value = 0.58
      flutter.connect(depth).connect(tremble.gain)
      gain.connect(tremble).connect(this.exit(how.pan ?? 0))
      flutter.start(now)
      flutter.stop(end + 0.06)
    } else gain.connect(this.exit(how.pan ?? 0))
    tone.start(now)
    tone.stop(end + 0.06)
  }

  private exit(pan: number): AudioNode {
    const place = this.context!.createStereoPanner()
    place.pan.value = Math.max(-0.8, Math.min(0.8, pan))
    place.connect(this.out)
    place.connect(this.echo)
    return place
  }

  private roomTone(seconds: number): AudioBuffer {
    const context = this.context!
    const length = Math.floor(context.sampleRate * seconds)
    const buffer = context.createBuffer(2, length, context.sampleRate)
    const random = createRandom(12)
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel)
      let low = 0
      for (let i = 0; i < length; i++) {
        // the longer it bounces around, the more of the treble is gone
        const t = i / length
        low += (random() * 2 - 1 - low) * (0.75 - 0.6 * t)
        data[i] = low * (1 - t) ** 3.2
      }
    }
    return buffer
  }

  /** wind over the ice, and water lapping at the pillars */
  private startWeather(): { gain: GainNode; stop: () => void } {
    const context = this.context!
    const now = context.currentTime
    const gain = context.createGain()
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(1, now + 2.5)
    gain.connect(this.out)
    const running: AudioScheduledSourceNode[] = []
    const layer = (type: BiquadFilterType, frequency: number, q: number, loud: number, sway: number, speed: number): void => {
      const source = context.createBufferSource()
      source.buffer = this.noise
      source.loop = true
      source.playbackRate.value = 0.5 + Math.random() * 0.2
      const filter = context.createBiquadFilter()
      filter.type = type
      filter.frequency.value = frequency
      filter.Q.value = q
      const level = context.createGain()
      level.gain.value = loud
      const gust = context.createOscillator()
      gust.frequency.value = speed
      const depth = context.createGain()
      depth.gain.value = loud * sway
      const bend = context.createGain()
      bend.gain.value = frequency * 0.3
      gust.connect(depth).connect(level.gain)
      gust.connect(bend).connect(filter.frequency)
      source.connect(filter).connect(level).connect(gain)
      source.start(now, Math.random())
      gust.start(now)
      running.push(source, gust)
    }
    layer('bandpass', 420, 1.3, 0.05, 0.6, 0.083)
    layer('bandpass', 880, 4.5, 0.012, 0.8, 0.057)
    layer('bandpass', 1500, 1.6, 0.011, 0.9, 0.37)
    layer('lowpass', 240, 0.6, 0.05, 0.7, 0.21)
    const stop = (): void => {
      gain.gain.setTargetAtTime(0, context.currentTime, 0.3)
      for (const source of running) source.stop(context.currentTime + 1.5)
    }
    return { gain, stop }
  }
}
