# How icebreaker works

## One truth, two places it can run

`Session` (`src/shared/session.ts`) runs one game: the rules in `Game`, the physics in `Sheet`. It sends
**snapshots** (where every block is, up to 60 times a second while something moves), **events** (swing,
hit, gone) and the **state** (whose turn, who lost).

- **One screen:** the session runs in a web worker, so the physics cannot slow the picture down.
- **Two devices:** it runs on the server, in a `Room` with a four letter code. Each player holds a secret
  token, so somebody whose phone locked comes back to their own seat. Others with the link watch.

The page cannot tell the two apart (`src/client/play/link.ts`). It shows everything slightly late on one
steady clock (`playback.ts`), so an uneven connection does not show as uneven movement.

## The sheet

General physics engines do not hold a sheet that hangs on side friction alone: it creeps, and then it
falls. `src/shared/sheet.ts` is a small solver made for this one job. Each joint between two blocks is a
set of small contacts, and each contact is a spring across the joint plus one along it that **remembers**
how far it was stretched. It slips when it carries more than friction allows. The frame's fingers are
springs too, and their squeeze is what keeps the sheet up. Some blocks always sit looser than others.

No two hits are quite the same: `hitSpread` and `aimSpread` vary the speed and the spot of each hit a
little. The chance sits there and not in the grip of the blocks on purpose. With much more variety in the
grip (`frictionSpread`), thin strips of ice that should hold the penguin start to drop it.

Blocks sink with each hit, tilt beside gaps and take others with them because of these forces. There is no
rule for it. The tests take out each of the 496 pairs of blocks and check that the same others fall as in the
paper model from the research (`src/shared/support.ts`, which only the tests use).

The real weight, friction and squeeze of the toy are not published, so `DEFAULT_TUNING` is chosen to make
play feel right (several taps per block, about ten safe turns) and is not a measurement.

The turn passes only when the sheet has come to rest, so a penguin that falls a moment later still counts
for the player whose hit caused it. At rest means that no block has gone further than 0.1 mm in 200 ms. Speed
is no measure: a wedged block can tremble in its place at 100 mm/s and get nowhere. A few times in a hundred
turns a block keeps sliding slowly, so the wait ends after two seconds in any case. In 206 falls measured
after the chosen block was out, the last came 0.3 seconds later.

## What only the page knows

- **Chipping** (`render/damage.ts`, `render/ice.ts`): a hit cuts small hollows out of the block. The ice
  shader follows each sight line through the block and around these hollows, so chipped corners are really
  gone. The cuts are worked out from the hit event, so both players see the same damage. Plastic only
  gets scuffed.
- **Fallen pieces** (`debris.ts`): once a block has left the sheet it no longer matters to the rules, so
  Rapier lets it tumble, pile up or float.
- **The penguin** (`render/penguin.ts`): springs on a skeleton of twelve bones. What it stands on moves
  it, the mallets draw its eye, and between turns it has habits of its own.
- **The mallets** (`play/hand.ts`): the one in your own hand stays right under the pointer, without a spring in
  between, because anything that trails makes aiming hard. It hangs low and a little towards the camera: seen
  at an angle, a mallet straight above its spot seems to hang over the block behind. `Input.follow` keeps a
  mouse that lies still on the same place of the screen while the camera moves.
- **The replay** (`play/replay.ts`): `Playback` keeps the snapshots and events since the last swing. Once the
  penguin is down, `Theatre.rewind` puts the ice, the chips in it and the fallen pieces back to how they were
  before that swing, and the same events run again in slow motion. The live game waits meanwhile. Anybody who
  missed part of the hit, or asked their device for less movement, goes straight to the result.
- **Sound** (`sound.ts`): made on the spot, no recordings. Worn ice sounds duller than fresh ice.

Each player picks their own look. Only the dive bar changes anything in the game: it brings cards.

## The dive bar

The fourth look is more than a look: the penguin swears, and there are cards in the ice.

- **Who gets it**: whoever picks that look, and nobody else. The penguin swears on every screen that is in the
  bar, but the game only deals cards while both players are there (`Game.visitBar`).
- **Cards** (`src/shared/dive-bar.ts`): the game deals them to small blocks and plays at most one per turn.
  The ice shader draws them inside the block, so the ice bends and clouds them.
- **The penguin's lines** (`play/patter.ts`) are chosen by each page for itself, so two screens show different
  ones.
- It is words only. Nothing in it is drawn, and it should stay that way.

## Picture quality

`render/quality.ts` watches the time between frames and steps down through three qualities and then the
resolution. A phone starts at the best quality it can get, and computers start by their number of cores.

- **Slow frames are not enough to step down.** A phone that saves its battery shows 30 frames a second however
  light the picture is. So the keeper has a few pictures weighed first (`Stage.weigh`): it steps down only when
  making them takes long, and up only when there is time to spare.
- **No step may need another shader.** Building one takes a phone seconds. Steps change numbers, sizes and passes.
  What would need other shaders, such as the varnish on wood, is decided once, when the page starts.
- **A change of size wipes the picture.** So it waits until right before the next one is drawn (`fit` in `main.ts`).
  Done after drawing, the screen is black until the next picture is ready.

## Loading

The first look is loaded, built and drawn a few times while the page is still covered (`warmUp`). After that the
files of the other looks come in, and their shaders are built one by one until that causes a stutter (`rehearse`).
A look that was picked is made ready while the one before it stays on the screen (`Stage.prepare`).

A browser may take the graphics chip away, for example when a phone switches to another app. `Stage.recover` makes
everything again that was only on there: the captured light, the pictures behind the canvas and the shaders.

## Known limits

- Somebody who reconnects in the middle of a round sees the right blocks missing, but not the earlier
  chipping, nor the pieces that already lay below.
- Games live in memory. A restart of the server ends them.
- A full server drops the game that everybody left the longest ago. Games with somebody in them are never
  dropped, so a visitor who keeps enough connections open can still fill it.
