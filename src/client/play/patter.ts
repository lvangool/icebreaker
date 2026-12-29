import type { Night } from '../../shared/after-dark.ts'

// what the penguin has to say on an 18+ night. it never repeats itself until it has said everything, it
// leaves room between remarks, and it gets ruder as the ice under it disappears.

type Occasion = 'hello' | 'hard' | 'soft' | 'drop' | 'thin' | 'doom' | 'idle' | 'card' | 'fall' | 'landed'

const LINES: Record<Occasion, { rowdy: string[]; spicy: string[] }> = {
  hello: {
    rowdy: ['Oh good. Drunk people with hammers.', 'Right, you pair of muppets. Mind the bloody penguin.', 'Not so loud. My head is killing me.'],
    spicy: ['Evening. I do not do this on a first date.', 'Be gentle. Or do not. I am a penguin, not a cop.'],
  },
  hard: {
    rowdy: ['Oi! Watch it, dickhead!', 'Fuck me, did the ice insult your mother?', 'Subtle. Like a fart in a lift.', 'Who gave this maniac a mallet?', 'Jesus. I felt that in my arse.', 'That is ice, you animal, not your ex.'],
    spicy: ['Harder is not always better. Ask anyone you have slept with.', 'At least buy me dinner first.', 'Steady! We have not even agreed a safe word.'],
  },
  soft: {
    rowdy: ['Was that a hit or a sneeze?', 'My nan hits harder, and she is a bloody egg-layer.', 'Are you tickling it?', 'Put your back into it, you big wet lettuce.'],
    spicy: ['Is it in yet?', 'All that build-up, for that?', 'I have had more excitement from a warm chair.'],
  },
  drop: {
    rowdy: ['There goes a perfectly good bit of floor. Cheers, arsehole.', 'I was going to stand there one day.', 'Oh, well done. Have a fucking medal.', 'One less block. One more reason to hate you.', 'Lovely. Now piss off to the other side.'],
    spicy: ['Went down faster than your last date.', 'And that is how you make something drop on the first night.'],
  },
  thin: {
    rowdy: ['Shit. Shit shit shit.', 'I can see the bloody table through this.', 'I swear, if I go down, I am haunting you.', 'Can we all just calm the fuck down?', 'I have a family! Well. An egg. Somewhere.'],
    spicy: ['My arse is clenched so tight it is making diamonds.', 'I have been in shaky relationships, but bloody hell.'],
  },
  doom: {
    rowdy: ['It moved! It fucking moved!', 'No no no no no!', 'Oh, you absolute bastard!'],
    spicy: ['Not like this! I am not even wearing clean feathers!'],
  },
  idle: {
    rowdy: ['Take your time. It is not as if I am freezing my tits off.', 'Any day now, Einstein.', 'Are you thinking, or are you just pissed?', 'I have seen glaciers move faster.'],
    spicy: ['Is this how long you take at everything? Lucky them.', 'Stop fondling it and hit something.'],
  },
  card: {
    rowdy: ['Ooh, a card. This should be shit.', 'Read it out loud. I want to watch you suffer.', 'Oh, I love this bit.'],
    spicy: ['Go on, embarrass yourself. I will be judging.', 'Oh, that is filthy. Do it.'],
  },
  fall: {
    rowdy: ['You utter baaaastard!', 'Oh fuuuuuck!', 'I hate you aaaaall!'],
    spicy: ['Tell your mother I loved heeeer!'],
  },
  landed: {
    rowdy: ['Ow. My entire arse.', 'You had one job. One fucking job.', 'I need a drink. And a lawyer.', 'Same time tomorrow, you sadists?'],
    spicy: ['Not the worst way I have ended up on my back.', 'I have been dropped before, but usually they text first.'],
  },
}

/** seconds without a remark after each one, and before it complains about waiting */
const PAUSE = 3.4
const PATIENCE = 13
const HARD = 0.62
const SOFT = 0.34
/** with this many blocks left it starts to sweat */
const THIN = 13

export class Patter {
  onSay: (text: string, seconds: number) => void = () => {}
  /** set while a fall is shown again: it has said all this before */
  silent = false
  private night: Night = 'off'
  private readonly unsaid = new Map<Occasion, string[]>()
  private pause = 0
  private waited = 0
  private wasDoomed = false
  private readonly random: () => number

  constructor(random: () => number = Math.random) {
    this.random = random
  }

  setNight(night: Night): void {
    if (night === this.night) return
    const wasOff = this.night === 'off'
    this.night = night
    this.unsaid.clear()
    if (wasOff) this.say('hello')
  }

  hit(strength: number): void {
    this.waited = 0
    if (strength > HARD && this.random() < 0.4) this.say('hard')
    else if (strength < SOFT && this.random() < 0.16) this.say('soft')
  }

  drop(standing: number): void {
    this.waited = 0
    if (this.random() < 0.7) this.say(standing <= THIN ? 'thin' : 'drop')
  }

  card(): void {
    this.say('card', true)
  }

  fall(): void {
    this.say('fall', true)
  }

  landed(): void {
    this.say('landed', true)
  }

  /** `playing` while somebody has a move to make, `doomed` while the block under it is going */
  update(dt: number, playing: boolean, doomed: boolean): void {
    this.pause = Math.max(0, this.pause - dt)
    this.waited = playing ? this.waited + dt : 0
    if (doomed && !this.wasDoomed) this.say('doom')
    this.wasDoomed = doomed
    if (this.waited > PATIENCE) {
      this.waited = 0
      this.say('idle')
    }
  }

  private say(occasion: Occasion, urgent = false): void {
    if (this.silent || this.night === 'off' || (this.pause > 0 && !urgent)) return
    const text = this.pick(occasion)
    const seconds = 1.3 + text.length * 0.045
    this.pause = seconds + PAUSE
    this.onSay(text, seconds)
  }

  private pick(occasion: Occasion): string {
    let left = this.unsaid.get(occasion)
    if (!left || left.length === 0) {
      const { rowdy, spicy } = LINES[occasion]
      left = this.night === 'spicy' ? [...rowdy, ...spicy] : [...rowdy]
      this.unsaid.set(occasion, left)
    }
    return left.splice(Math.floor(this.random() * left.length), 1)[0]!
  }
}
