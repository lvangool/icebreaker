# Don't Break the Ice: how it works mechanically, and the patent search

> **Correction:** One maths paper on the game was found. See note 05, section 4. Details are in `00-summary.md`.

Researched 2026-12-29. Every claim carries one of these labels:

- **[Documented]** a source says it, or I saw it in a primary document. The link is next to it.
- **[Simulation]** it comes from someone's computer model of the game, not from a measurement of the toy.
- **[My reasoning]** ordinary statics that I worked out. No source confirms it for this toy.
- **[My model]** the output of a small program I wrote (described in section 3).

## Short version

1. **Patent: none found.** That does not show that none exists. See section 1 for what was and was not searched.
2. **Why the blocks stay up:** the frame squeezes the packed blocks sideways, and friction on their side faces carries their weight. Nothing is underneath.
3. **What a gap does:** each row and each column acts as a squeezed line between opposite walls. A gap breaks one row and one column. A block is in danger once both its row and its column are broken next to it.
4. **The large block** needs one unbroken strip from wall to wall, which takes 4 small blocks. So at most 28 of the 32 small blocks can go before it falls. Two filmed games reportedly ended at exactly 28.
5. **Published analysis:** no academic paper, lesson plan or measured force was found. There is one 2006 newsgroup thread that treats it as an abstract game, and two 2026 hobby simulations.

---

## 1. Patents

### Result

**I could not find a patent for this game, and I am not naming one.**

### What I searched

- About a dozen web searches on the game's name, Schaper, Marvin Glass, the mechanism (blocks, frame, friction, compression, mallet, falling figure), "patent pending" markings and later patents that might cite the game.
- 92 patent pages on Google Patents that I downloaded and scanned by program for the mechanism, following citation links from known Schaper and Marvin Glass game patents. None describes blocks held by side pressure in an open frame and knocked out. None mentions "Break the Ice".
- The BoardGameGeek entry reportedly credits no designer (from a search excerpt; the site returns 403).

### Limits of this search

- Google Patents began answering my program with an "unusual traffic" page after those 92 pages. I stopped there and did not go around it. **The search is therefore partial.**
- The site's own search page needs a browser, FreePatentsOnline forbids automated access, HathiTrust returned 403, and the Internet Archive was offline.
- US patents from before 1976 are poorly covered by free text search anyway.

### Schaper patents that do exist (both opened; neither is this game)

| Patent | Title | Inventor | Assignee | Filed | Issued | What it is |
|---|---|---|---|---|---|---|
| [US 2,998,973](https://patents.google.com/patent/US2998973A/en) | Game apparatus | William H. Schaper | Schaper Manufacturing Co., Inc. | 1959-07-06 | 1961-09-05 | Skill game: steering a piece along a concealed surface past obstacles |
| [US 3,193,293](https://patents.google.com/patent/US3193293A/en) | Game using gear playing pieces of varying pitch radii | William Hubert Schaper | Schaper Manufacturing Company, Inc. | 1962-08-22 | 1965-07-06 | Gear game |

They show that Schaper did patent some games before 1968. A search excerpt also listed US 3,048,402 as Schaper's; I could not open it.

### Opened and ruled out

- [US 3,565,426](https://patents.google.com/patent/US3565426A/en) (Marvin Glass): a motorised skeleton that carries pieces to remove.
- [US 3,402,929](https://patents.google.com/patent/US3402929A/en) (Marvin Glass): a figure balanced on a flexible pole.
- [US 3,471,147](https://patents.google.com/patent/US3471147A/en) (Marvin Glass): platforms on posts that players take apart. Similar in spirit only.
- [US 3,617,057](https://patents.google.com/patent/US3617057A/en) (Goldfarb and Soriano): removable stick game.
- [US 3,649,018](https://patents.google.com/patent/US3649018A/en) (Beam): block-building race.

### Who invented it

Unknown from my sources. Wikipedia's [Marvin Glass product list](https://en.wikipedia.org/wiki/Marvin_Glass_and_Associates) includes several Schaper games (King of the Hill, Thing Ding, Clean Sweep, Big Mouth, Ants in the Pants, Don't Blow Your Top) but **not** Don't Break the Ice. **[Documented]**

### How to settle it

Look for a patent number or "pat. pend." on an original Schaper box, tray or rule sheet. Or search by hand in Google Patents: assignee Schaper or Kusan, 1966 to 1974, US class 273.

---

## 2. Why the blocks stay up

### Documented

- **Side pressure.** Wikipedia: the blocks are placed "so that the shared uniform compression of the blocks pressed against each other will cause them to stay in place when the stand is turned upright" ([article](https://en.wikipedia.org/wiki/Don't_Break_the_Ice)). Toy Tales: "The frame provided enough structure and compression to hold all the blocks once pressed in place" ([page](https://toytales.ca/dont-break-the-ice-from-schaper-1969/)). A reviewer calls it "tension on all four sides of the tray" ([Father Geek](https://fathergeek.com/dont-break-the-ice/)); the word should be compression.
- **Tight fit.** Hasbro's C2093 rule sheet: "The last row of blocks may need to be squeezed in" ([PDF](https://myturn-prod-attachments.s3-us-west-2.amazonaws.com/9/1869/item/---/file_attachment/Hasbro%20-%20Dont%20Break%20the%20Ice%20Game%20-%20PDF%20Instructions-84D19150-774E-19C2-61C6-CFF97AB30334.pdf)).
- **Loaded upside down.** The same sheet has the frame upside down on a flat surface while the blocks go in, then the whole tray is turned over.
- **Block shape.** The blocks are hollow, with one open side. The open side faces up during loading, so it faces down in play. The drawings show straight-sided cubes with no interlocking parts (same sheet).
- **Layout.** 32 small blocks and 1 large block. The drawings show a 6 by 6 grid with the large block filling 2 by 2 cells. "The large ice block may be placed anywhere in the tray" (same sheet).
- **The frame wall is divided.** In drawing 1 of the sheet, the inner wall nearest the viewer has 5 notches, which cut it into 6 segments, one per row of blocks. I looked at this enlarged. **The sheet does not say what the notches are for.**

### Springy walls: the shape is documented, the springing is inferred

- The components researcher found photos and official drawings of the 1997 and 2016 trays in which each of the four inner walls is slit into 6 separate fingers, one per row, free at the bottom (see `02-components.md`, section 4). I saw one such wall myself, in drawing 1. **[Documented shape]**
- The author of one simulation, working from play videos of 1969 sets, also describes "the frame's springy tabs" that pinch the blocks ([aQuigs PR #418](https://github.com/aQuigs/local-game-platform/pull/418)).
- **[My reasoning]** A finger free at one end bends a little when a slightly oversized row pushes it, and pushes back. Six separate fingers would press each row on its own and forgive small size differences between blocks.
- No manufacturer text or patent says this is their purpose. Pushing one finger on a real tray would settle it.

### How sensitive the fit is

A 3D-printed copy (Penguin Peril) reportedly asks for blocks of 26.0 to 26.3 mm, and advises thickening the print if they are loose. That is a window of about 1%. This comes from a search excerpt of the [listing](https://www.thingiverse.com/thing:5171512); the page refused my request. It is a copy, not the Hasbro toy.

### The mechanism **[My reasoning]**

- Squeezing force N presses two faces together. Friction can then hold up to (friction coefficient) x N against sliding down.
- No single block needs support from below. Each passes its weight sideways through friction, block to block, to the frame walls.
- It is the same problem as lifting a row of books by pressing on the two end books. That is a standard textbook case, for example [Cambridge STEP 1988 Paper II, question 13](https://step.maths.org/sites/default/files/stepdbquestions/88/88-S2.pdf). In such a row the end contacts carry the most weight, half of the total each.
- Every inner block is gripped on four faces and is very light, so a full sheet has a large reserve. That is why nothing falls when you turn the tray over, and why a block in a full sheet takes several taps.

### Rough size of the forces **[My reasoning, on assumed numbers]**

The masses are the simulation author's guesses (small block 4 g, large block with figure 14 g), not weighed. With them, the last strip of 4 small blocks and the large one weighs about 0.29 N. It needs a squeeze of roughly 0.3 to 0.5 N to grip at the walls, and about 0.25 N to avoid folding in the middle. That is a very light push, about the weight of 30 to 50 g.

---

## 3. What happens when a block is removed

### Do rows and columns act as compressed lines between opposite walls?

**Yes, as far as the evidence goes.** Three descriptions agree:

- **2006 newsgroup thread.** Arthur O'Dwyer treats blocks as standing only while "supported by an 'arch' of connected blocks" ([thread](https://groups.google.com/g/rec.games.abstract/c/bIf__o5t5q0/m/tfjM3l1z_CwJ)). This is an abstract version, not the toy. **[Documented as his rule]**
- **The revised hobby simulation.** Its source says "A block with a gap on two sides that meet is squeezed by nothing, and falls" ([aQuigs PR #430](https://github.com/aQuigs/local-game-platform/pull/430)). **[Simulation]**
- **Statics.** A side push needs an equal push from the opposite side. A gap removes one of them. **[My reasoning]**

### How the load path changes **[My reasoning]**

- Removing one block breaks its row and its column at that point.
- The broken pieces of that row are no longer squeezed along the row. They are still held along their own columns.
- They can also still act as short braces between a wall and a neighbour that is firmly held the other way.
- So one gap weakens a whole row and column, but on a full sheet it drops nothing else.

### The danger rule **[My model]**

I wrote a small program with one rule: a piece stands if it is braced on both left and right, or on both near and far sides, by a wall or by pieces that are themselves braced. It ignores weight, tilt and vibration. It reproduces both worked positions in the 2006 thread. For the 6 by 6 sheet with the large block in the centre it gives:

- Any one block out: nothing else falls (32 of 32 cases).
- Any two blocks out: something else falls in 36 of 496 cases. **All 36 are pairs of gaps that touch corner to corner.** No other pair does it.

The reason: the block tucked between two diagonal gaps has a gap in its row and a gap in its column, so nothing presses it from both sides either way.

### Why some blocks fall at one tap and others resist

- **[Simulation, tuned to films]** The PR #418 author reports 4 to 16 taps per block in films, and about 10 for a block held on all four sides in his model. Blocks beside a gap take fewer. Blocks already hanging take one or two.
- **[My reasoning]** Three causes: how many faces still grip the block, how hard its own row and column happen to be squeezed (blocks and tabs are not identical), and how far it has already sunk, since less face is left in contact.

### Why several fall together

- **[My reasoning]** The struck block was the last brace for its neighbours. When it leaves, each neighbour that has lost both directions goes too, and that can remove the brace from the next one.
- **[My reasoning]** A neighbour can also be dragged down. In a full sheet its other three faces hold it better than the one shared face pulls it, so the struck block slips alone. Beside a gap that margin is gone.
- **[Simulation, tuned to films]** "Mostly one block falls at a time" (PR #418). In my model, one block falls in about 60% of turns under random play.

### Hanging blocks

The strict rule is too harsh for the real toy. Films reportedly show blocks with one or two neighbours left hanging tilted, up to about 45 degrees (PR #418; PR #430 says few hang steeper than about 35). The author first explained this by corners catching across a gap, then removed that in PR #430. **So hanging is reported, and its cause is not settled.**

---

## 4. What makes the large block fall

- **What it touches.** In the centre it spans 2 rows and 2 columns, so it has 8 small neighbours, 2 on each side. **[Documented layout]**
- **What it depends on.** One unbroken strip from one wall, through the large block, to the opposite wall. In a 6-wide tray that is 4 small blocks. **[My model]**
- **The maximum.** 32 - 4 = 28 small blocks can go first. My program confirms that no set of 1, 2 or 3 small blocks holds it. **[My model]**
- **Agreement with play.** "In both games counted in films, 28 of the 32 small blocks were out before the figure fell" (PR #418 test code). The two results are independent: I did not tune my rule. The films are not named, so I could not check the count.
- **How it hangs on.** Because it is two cells wide, the strip may be stepped: the small blocks on one side can be in the other row or column from those on the far side. That gives 8 possible strips when it is in the centre. PR #418 says films show both straight and stepped strips. The big block needs only one of them.
- **The end.** Films reportedly show it sagging 30 degrees or more over the last taps before it drops (PR #430). Every block in the last strip is then critical: losing any one drops the whole strip.
- **Where it is placed matters.** Hasbro allows any position. Strips that can hold it: 8 in the centre, 6 at the middle of an edge, 4 in a corner. Under random play the average number of safe turns is about 11, 10 and 9.5. **[My model]**

---

## 5. Who has analysed the game

| Source | What it is | How far to trust it |
|---|---|---|
| [rec.games.abstract, Aug 2006](https://groups.google.com/g/rec.games.abstract/c/bIf__o5t5q0/m/tfjM3l1z_CwJ) (O'Dwyer, Rusin, Quinn, Uppal, Allen, Thorpe) | Combinatorial analysis of a version without luck or dexterity | Real discussion, read in full except the last message or so. His results are for boards without a large block: 2x2 is a second-player win, 3x3 a first-player win, 4x4 "I think" second-player. The real 6x6 was not solved. His program's download link returned an error (503) |
| [aQuigs PR #418](https://github.com/aQuigs/local-game-platform/pull/418) and [#430](https://github.com/aQuigs/local-game-platform/pull/430), Dec 2026 | Phone game with a full friction simulation, tuned to unnamed play videos | Careful and well explained, but AI-assisted, and its masses, friction and squeeze (1.2 to 2 N per joint) are chosen, not measured |
| [robocurve PR #3608](https://github.com/robocurve/benchmark-tasks/pull/3608), closed Nov 2026 | Robot task: tap out six marked blocks | Its 4 N grip per block and speed limits are set by the author. The task was rejected |
| [Thin Ice](https://arcade.pirillo.com/thin-ice.html) | Browser game | Prose only, no method |

**Not found:** any academic paper, STEM lesson plan, measured force or friction value, or any published comparison with percolation or jamming. The closest theory is bootstrap or k-core percolation (remove sites, then remove whatever lost its support, repeat). That link is **mine**, not from a source about this game. I could not watch the videos.

**Unreliable:** [icebreakerclub.com](https://icebreakerclub.com/guides/dont-break-the-ice-rules) and similar guide sites. That one lists 38 blocks and tells players to tap from underneath, both contrary to Hasbro's sheet.

---

## 6. Strategy that follows

All of this is **[My reasoning / My model]** unless marked. With the large block in the centre:

**Safest**
- The 16 blocks in the four corner groups (2 by 2 each). Their rows and columns never pass through the large block. In my model all 16 can go and the remaining cross still stands.
- Blocks whose removal leaves no other block with a gap in both its row and its column.

**Dangerous**
- A block diagonal to an existing gap. That is what drops neighbours.
- Any block in the last unbroken strip through the large block. Count these strips before you choose.
- Common advice to "start at the edges" is only half right. An edge block in line with the large block is part of a strip that holds it.

**Dropping extra blocks is not a fault in itself.** The rules allow it, provided the figure stays up: "It's okay if more than one ice block falls" ([C2093](https://myturn-prod-attachments.s3-us-west-2.amazonaws.com/9/1869/item/---/file_attachment/Hasbro%20-%20Dont%20Break%20the%20Ice%20Game%20-%20PDF%20Instructions-84D19150-774E-19C2-61C6-CFF97AB30334.pdf)). **[Documented]**

**Endgame**
- When one strip is left, count the separate groups still hanging off it. Each is one safe turn. If the count is even when your turn begins, in a two-player game you will be the one who must break the strip.
- You can change that by choosing a block that takes a second group with it. O'Dwyer describes the same counting argument in the 2006 thread. **[Documented for the abstract game]**

**Tapping**
- Hit the centre of the block. An off-centre hit tilts it and can land on the neighbour.
- Use several light, sharp taps, not one hard blow or a slow push. A light tap sinks the block a little, so you can stop and look. You must keep to the same block until it falls **[Documented, C2093]**.
- The robot simulation supports quick over slow: strokes of 0.12 m/s freed all six blocks cleanly, and a slow steady press brought down the sheet. **[Simulation; that outcome follows from rules its author set]**

---

## 7. Open gaps

1. Whether a patent exists, and who invented the game.
2. How far the frame fingers bend, and how hard they press. No source measures it.
3. Real block mass, friction and squeeze. A kitchen scale and a coin stack on one block would answer most of it.
4. Whether the blocks taper slightly from top to bottom, which moulded hollow parts often do. That would affect how they wedge.
5. Which films the simulation author used, and so whether "28 of 32" holds.
