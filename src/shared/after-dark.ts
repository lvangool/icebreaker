import { LARGE, SMALL_COUNT } from './layout.ts'
import { createRandom } from './random.ts'

// the 18+ mode: cards frozen in the ice. words only, nothing explicit, and every card may be skipped.
// it knows nothing about consent: the session decides which level is in force.

export const NIGHTS = ['off', 'rowdy', 'spicy'] as const
export type Night = (typeof NIGHTS)[number]

export const milder = (a: Night, b: Night): Night => (NIGHTS.indexOf(a) < NIGHTS.indexOf(b) ? a : b)
export const isNight = (value: unknown): value is Night => NIGHTS.includes(value as Night)

export type CardKind = 'drink' | 'dare' | 'confess'

export interface Card {
  kind: CardKind
  text: string
  spicy?: true
}

export interface DealtCard {
  block: number
  card: number
}

const drink = (text: string): Card => ({ kind: 'drink', text })
const dare = (text: string): Card => ({ kind: 'dare', text })
const confess = (text: string): Card => ({ kind: 'confess', text })
const spicy = (card: Card): Card => ({ ...card, spicy: true })

/** cards are sent by their place in this list, so both screens must run the same build */
export const CARDS: readonly Card[] = [
  drink('Take a sip. You know what you did.'),
  drink('Everybody drinks. The penguin insists.'),
  drink('Drink if you have ever been thrown out of a pub.'),
  drink('Drink once for every ex you still stalk online.'),
  drink('Hand out two sips. Be a dick about it.'),
  drink('Drink with your other hand until the penguin falls.'),
  drink('Water round. Drink a whole glass, you absolute lightweight.'),
  drink('Drink if you have lied to the other player today.'),
  drink('Invent a rule. Whoever breaks it drinks.'),
  drink('Whoever swore last drinks. Yes, "shit, was it me?" counts.'),
  dare('Let the other player write your next status update. You may veto one.'),
  dare('Do your best impression of the other player losing an argument.'),
  dare('Swear for ten seconds without repeating yourself.'),
  dare('Give a heartfelt eulogy for the penguin. It is not dead yet, but look at how you play.'),
  dare('Sing your next turn. Yes, all of it.'),
  dare('Play your next turn with your eyes shut. Your mate steers.'),
  dare('Call the penguin a rude name it has not heard before.'),
  dare('Show the last photo you took. No scrolling, no excuses.'),
  dare('Talk like a posh wanker until your next turn.'),
  dare('Let the other player pick your next block.'),
  confess('What is the pettiest thing you have ever done for revenge?'),
  confess('Which friend would you eat first on a desert island?'),
  confess('What is the worst thing you ever did at work and got away with?'),
  confess('What was your drunkest purchase?'),
  confess('Whose birthday party did you fake being ill for?'),
  confess('What is the biggest lie on your CV?'),
  confess('What did you last break and blame on someone else?'),
  confess('Which present did you pretend to love? Name the bastard who gave it.'),
  spicy(drink('Drink if you have ever sent a filthy message to the wrong person.')),
  spicy(drink('Drink if you have had sex in a tent. Twice if the neighbours clapped.')),
  spicy(drink('Drink if you have ever faked it.')),
  spicy(drink('Drink if somebody in this room has seen you naked.')),
  spicy(drink('Drink once for every dating app you have deleted in a huff.')),
  spicy(drink('Never have I ever snuck out before breakfast. Guilty? Drink.')),
  spicy(dare('Read your last text out loud in your best bedroom voice.')),
  spicy(dare('Use your filthiest chat-up line on the penguin.')),
  spicy(dare('Describe your last date as if it were a football match.')),
  spicy(dare('Pay the other player a compliment that would get you fired at work.')),
  spicy(dare('Moan at every hit until your next turn. The neighbours will cope.')),
  spicy(dare('Act out your "come to bed" look. Hold it for five seconds. Nobody laughs.')),
  spicy(confess('What is the strangest place you have ever had sex?')),
  spicy(confess('What is the worst thing anyone has ever said to you in bed?')),
  spicy(confess('What is your most embarrassing walk of shame?')),
  spicy(confess('Which song is on your secret sex playlist?')),
  spicy(confess('What is the biggest turn-off you have ignored because they were fit?')),
  spicy(confess('Who was your most regrettable crush?')),
  spicy(confess('What were you doing the last time you nearly got caught?')),
  spicy(confess('Lights on or off? Defend your answer.')),
]

/** about one block in four holds a card */
const DEALT = 8

/** put cards into some of the small blocks that still stand */
export function dealCards(night: Night, seed: number, present: ArrayLike<number>): DealtCard[] {
  if (night === 'off') return []
  const random = createRandom(seed)
  const blocks = shuffled(Array.from({ length: SMALL_COUNT }, (_, i) => i).filter((i) => i !== LARGE && present[i]), random)
  const deck = shuffled(CARDS.map((_, i) => i).filter((i) => night === 'spicy' || !CARDS[i]!.spicy), random)
  // on a spicy night the spicy cards come first, with a few others among them
  if (night === 'spicy') deck.sort((a, b) => rank(a) - rank(b))
  const count = Math.min(DEALT, Math.ceil(blocks.length / 3))
  return blocks.slice(0, count).map((block, n) => ({ block, card: deck[n]! }))
}

/** every fourth ordinary card is let through among the spicy ones */
const rank = (card: number): number => (CARDS[card]!.spicy || card % 4 === 0 ? 0 : 1)

function shuffled<T>(list: T[], random: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[list[i], list[j]] = [list[j]!, list[i]!]
  }
  return list
}
