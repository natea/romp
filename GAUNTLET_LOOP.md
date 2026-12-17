# Romp: what the gauntlet loop added

From the git history of branch `codex/romp-gauntlet`: start `53e85da` (Dec 14, 6:39pm ET) to `66f549b` (Dec 14, 11:24pm ET).

**In numbers:** 73 commits in about 4 hours 45 minutes, 127 files changed, about 4,100 lines added. 7 lanes of agents (duel, menus, runner, slice, sound, tracking, world).

Before and after, side by side: https://youtu.be/KoNA1IaAiBQ

## How the loop works

The method comes from Matt Shumer's [Claude of Duty](https://github.com/mshumer/Claude-of-Duty/blob/main/prompt.md) prompt. Each part of the game gets its own AI agent (Claude Opus). Every round, the agent plays the real game, fixes the biggest gap and ships the change. Then a separate, harsh judge compares our footage with a famous game in the same genre, without being told which clip is ours. A part counts as won when two fresh judges in a row pick ours. The rules are in [tools/gauntlet/LOOP.md](tools/gauntlet/LOOP.md).

## Chord Duel (two players: runner and pianist)

- The pianist's lane became a **note highway** with a solid piano set into the road. Note cubes come down it and land on the keys at the moment to play.
- The keyboard shows only the keys in play, with thick keys and gaps, kept clear of the runner.
- **A real grand piano sound** (Salamander Grand, credited) instead of a synth.
- **A band that follows the pianist**: drums, bass, keys, strings and mallets, in the key the pianist is playing. Every obstacle and every note now lands on the beat (measured within about 4 ms).
- A right note **lands hard**: light shoots from the key up the road, the runner squashes, glows and rings, notes shatter, a wave of light rolls up the street, and beaten carts and barriers get knocked flying.
- **A race between the two players**: a tug-of-war bar under the clock, a crown on the leader, and a shout when the lead changes.
- One big, clear cue over each runner's head, and signs that turn into the grade (Perfect, Great).
- **Night setting**: street lamps that swell on the beat, keys and lanes that throw coloured light, lit windows, and carts that break into planks and fruit.

## Run (the running game, also used by the duel)

- **A whole new world**: a painted village with shops and striped awnings, varied house fronts (balconies, trim, signs), and three woods (summer green, autumn, spring blossom) with leaves, petals and confetti in the air.
- A road that **curves and rolls**, with gateways between areas.
- Real sun shadows, warm light and cool shade.
- **Obstacles that say what to do**: a striped hurdle to jump, a barrier with lamps to duck under, and roadblocks and market carts (car-sized, with canopies and fruit) to dodge.
- **The robots became two kids** in their own colours, with proper proportions, faces, bright clothes and shoes that flash, a scarf, arm pumps, a lean into the sprint, somersaults over big jumps, dust, a dizzy crash and a duck that turns into a slide.
- Every dodge lands like a punch: a shockwave in your colour, speed lines on the road's edges, cheers as the combo grows.
- A **three-quarter chase camera** that keeps the road ahead open and never lets houses, trees or arches block the view.
- Beaten obstacles burst or drop flat as you pass.
- Coins, clears and cheers ring in the band's key, and rounds end on a chord.

## Slice (the fruit game)

- **Fruit made in code**, smooth and glossy, with real cut faces: rind, pith, flesh and seeds for each fruit (citrus segments, kiwi rays, melon seeds and so on).
- Cut halves are solid pieces that open and keep tumbling. Juice splashes, soaks into the wall and runs down it.
- A dark, grained **dojo wall** behind the fruit.
- **A blade you can see**: a bright tapered slash that follows fast swings, with a flash where it goes through.
- **A bomb you know not to touch**: black iron, a glowing red X, a fizzing fuse, smoke and a real blast.
- Hits with weight: big words that slam in, shake and flash on multi-fruit swings, a freeze-frame and huge gold count every ten hits.
- A score and clock you can read across the room, painted on the wood in gold.
- **The board is never empty**: waves that build to set pieces (a row, a staircase, a column, crossfire), and a last-ten-seconds rush that ends in a fruit geyser.

## Menus and title screens

- Menus now stand **inside the game's own world**, with live runners, fruit and a giant piano behind every screen.
- **Golden-hour title scene**: violet-to-pink sky, bloom, bunting, confetti, and the two kids sprinting and leaping barrels.
- Game cards framed in each game's colour, with a glass sheen and a warm glow on the one you pick.
- The kids' own faces on the player badges.
- Results that fit on a TV screen, with rewards side by side.
- The @yem.cube credit is always readable on the title.

## Tracking (camera and body)

- Tracking is ready the moment you press Start.
- Standing height is learned from how you usually stand, not the first frame the game saw.
- With two players, each one steers from where they stand, from the first second.
- Leaning to steer no longer makes the runner jump or duck by mistake.

## Fixes

- A crash where the game froze mid-round when the last cart of a colour left the road (shared meshes were freed too early). Fixed twice: `702064a`, then fully in `36b960a`.

## Tools added for the loop itself

- `tools/gauntlet/play.mjs`: plays the real game with scripted hands, body and MIDI piano, and records video, sound and frame times.
- `tools/gauntlet/judge.mjs`: a blind judge that compares our footage with a real game, run outside the repo so it cannot tell which clip is ours.
- `tools/gauntlet/people.mjs`: measures tracking with real people's footage played in as the webcam.
- `tools/sound/band.mjs` and `piano.mjs`: build the band's instruments and the piano samples.

## How it scored against the real games

Blind judges compared each part with footage of a famous game in the same genre. Ours won 6 times and lost 43 times. The duel beat Synthesia and PianoVision, and won 1 of 7 against Beat Saber. Run lost every round to Subway Surfers but the gap kept shrinking. Slice won 1 of 13 against Fruit Ninja.

Original game by [@yem.cube on Instagram](https://www.instagram.com/yem.cube/).
