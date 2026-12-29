# The brief

Icebreaker was built by a coding agent (Claude Code) in one day. This page shows what the owner told it to do,
what it asked back, and how the brief changed along the way.

Lines marked with `>` are the owner's exact words, typos included. Names of machines, networks and accounts are
replaced by `<placeholders>`. `[…]` marks a part that was left out on purpose. A few whole messages are left out
too, such as a plain "yes".

## The first request

> OK, now I want you to build a one-shot 3d real physics versions of this game as a web application. Use three.js (or whatever 3d library is most appropriate). Don't do a 5 minute job. I want to be able to play against one other player. Have an animated penguin in the centre. The game should be 3d and each player should have a floating mallet. Use realistic shading to make it look as real as possible (not cartoony). Ask me now in advance if you have any questions before starting!

"This game" is a family game from the 1960s that the agent had already researched. Its notes are in
[research/](research/00-summary.md).

After answering the questions below, the owner added:

> hold for a second, lets move this whole session to `<host>` where we can host the game too.

## What the agent asked before it started

It asked these four questions, and said that it would then build the whole game without more of them.

| Question | Answer | What that means |
|---|---|---|
| How do two players play? | Both ways | Share one screen, or play on two devices with a link. The second needs a small server program. |
| Which look? | "I'd like to be able to switch between one, two, and three." | All three looks below, with a switch. |
| Which penguin? | Lifelike penguin | Small, natural colours and feathers. It breathes, looks around, watches the mallets, wobbles when the ice shakes, and panics when it falls. Not the glossy plastic figure. |
| Which devices? | Computers and phones | Mouse or touch. Picture quality drops by itself on slower devices, so it stays smooth. |

The three looks, as the owner chose them:

1. **Real ice in the toy frame:** blocks look like real clear and frosted ice, held in the game's blue frame on
   a table. Shape and rules stay true to the original.
2. **Exact plastic toy:** white plastic blocks, blue plastic frame and plastic mallets on a wooden table, like a
   photo of the real game.
3. **Arctic scene:** real ice blocks over dark, cold water, with snow and sky around. No toy frame, so the walls
   are ice too.

## What the agent was told about the game

These facts came from the research. [research/00-summary.md](research/00-summary.md) has the sources.

**Parts**

- A 6 x 6 grid: 32 small blocks, and 1 large block that covers 2 x 2 squares in the centre. The penguin stands
  on the large one.
- A small block is about 30 x 30 x 28 mm: a hollow box with a closed top, an open bottom and smooth sides.
- The frame is about 230 mm square and 114 mm tall. Each inner wall has 6 hanging fingers, one per block.
  Nothing is under the blocks.
- The mallets are roughly 200 to 220 mm long, with a T-shaped head and a round flat disc at each end.

**Rules**

- On your turn, choose one block. The first hit commits you to it. Hit it until it falls, with no limit on hits.
- Other blocks may fall too, with no penalty, if the penguin stays up.
- If the penguin falls on your turn, you lose.
- The rule sheets do not say whose turn a late fall counts for. *Decided while building:* it counts for the
  player whose hit caused it.

**Why blocks stand and fall**

- The frame squeezes the blocks sideways, and friction on their sides holds the weight.
- A simple model: a block stands if it is braced on two opposite sides, along its row or its column, by a wall or
  by another standing block. Remove every block that fails, and repeat until nothing changes.
- That model says: with any 1 block out, nothing else falls. With any 2 out, others fall in 36 of 496 pairs. The
  large block needs at least 4 small blocks, one strip from wall to wall.
- Real weight, friction and squeeze force are not published, so they had to be chosen to play well.

**What players of other versions asked for**

- Harder hits that go straight through, blocks that visibly fall and pile up, no blocks that hang by a corner
  without support, and a visible mark where a hit landed.

**Advice that came with it**

- Stacks held only by side friction tend to be unstable in general physics engines. Test the wedged sheet early,
  before the graphics. The numbers of the model make good automatic tests.
- For play on two devices, let one side own the physics and send the state to the other, so the two screens
  cannot disagree.
- Make your own models, textures and sounds.
- Whether the game may be open to the public internet is not decided. Ask first.

## What changed along the way

### While it was being built

> call it icebreaker and it will eventually be public on my tailnet at icebreaker.`<tailnet>`... etc

> is should be in a new private git repo `<owner>`/icebreaker

> Make sure it has great animations, sound effects, et cetera. It'd be great to see us chipping away in the realistic view.

*Result:* every hit breaks real pieces out of the block, craters and cracks build up, and all sounds are made
live in the browser.

### Putting it online

The agent asked for three things that only the owner could do: ① create an empty repository → ② save a read-only
token, so the server can fetch the code → ③ save a key, so the game can join the private network.

> 1. created `<link to the repository>`
> 2. tell me how to do this (with links and clear instructions)
> 3. tell me how to do this (with links and clear instructions)

> github done - check?

> tailscale done too

The agent had kept the game off the public internet until it was told otherwise.

> make it public

### More life

> This is looking really good. What can we do to make it even better? I'm thinking maybe we need to introduce an element of randomness in the physics—a small, small, small amount of randomness, so it's not so deterministic. […]

*Result:* each hit varies a little in strength (up to 15%) and in aim (under 1 mm). Varying the blocks themselves
was tried first, but then thin strips of ice that should hold the penguin started to drop it.

The agent also offered a numbered list of ideas. The third was a replay of the fall in slow motion. The fourth was
to let a new game on a full server take the place of the one that was left the longest ago.

> do 3 and 4, then commit and push to main

> Tell me when it's live

### Looks and controls

> One small change is that you shouldn't show a green border on hover to indicate which cube you're going to go over...

*Result:* only the mallet shows where you aim.

> […] just have choices: `real ice`, `plastic`, `artic`, `dive bar` […]

*Result:* a fourth look, a pub at night with a brass frame, next to the first three.

> The one thing I want to change is that the hammer controls are a bit janky. I can't seem to move the hammer to exactly the right place I want it to go. Can you look at making that better?

*Result:* the mallet used to hang about 60 pixels away from the pointer and trail behind it. Now it stays within
about 4.

### Phones

> hang on, playing on my iphone is janky and slow (with black screens every now and again). can we preload textures etc to improve it?

*Result:* the black screens lasted up to 3.4 seconds in tests. They came from resizing the canvas after a picture
was drawn, and from building shaders in the middle of a game. Neither happens any more.

### Turns that did not end

> sometimes when a block is hit down into the bottom the turn doesn't end (or it ends very slowly)

*Result:* a wedged block can tremble in its place, too little to see, and the game waited up to six seconds for it.
It now looks at whether anything really moves. A turn passes after about a quarter of a second, and after two
seconds at most.

### Making it public

> is there anything in the repo that is sensitive? (any secrets or PPI or details I wouldn't want public?) I want to make the repo public

> 1. make 100% sure AGAIN that there are no secrets or private info leaked in the files we will commit
> 2. add a permissive licence (Anyone can use and change this however they want. However, I am not liable or involved). Which license fits best?
> 3. add a README - I want to include basic info about it, and how to run it
>
> solve these before pushing

> can you include the BRIEF.md (Updated for amendments that have happened throughout the release). Keep the details agnostic and private, but I do want to share exactly what I told the agent to do. And what it asked me about. […]

## What the agent kept asking

After the four questions at the start, it asked one thing again and again: whether a finished change could be
committed and pushed, because every push updates the live game and ends the games being played on two devices.
