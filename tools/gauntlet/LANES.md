# Lanes

| Lane | Part of the game, in order | Scene | Judged against (`refs/`) | Home files |
| --- | --- | --- | --- | --- |
| `world` | The places you run through: light, sky, road, buildings and trees, depth and colour, variety along the route; then the obstacles and coins as objects | `run`, `duel` | `subway-surfers`, `river-rush` | `src/engine.ts`, the scenery and `build` parts of `src/games/run.ts`, `public/assets` |
| `runner` | The characters and how running feels: design and charm, run/jump/duck/land/crash animation, camera, speed, impacts, near misses, coin pick-ups, the last ten seconds | `run`, `run2` | `subway-surfers`, `river-rush` | the runner, camera and effects parts of `src/games/run.ts` (move them to their own file) |
| `duel` | Chord Duel for both players: knowing at a glance which keys to press and exactly when, the link between a chord and the move it makes, hits and misses, the rivalry between the two sides, the finish | `duel` (try every `--skill`) | `synthesia`, `pianovision`, `beat-saber` | `src/duel.ts`, `src/piano.tsx`, the duel parts of `src/stage.tsx` and `src/games/run.ts` |
| `slice` | Slice: fruit that looks good enough to eat, the blade, the cut, juice, combos, bombs, power-ups, the backdrop, the finale | `slice`, `slice2` | `fruit-ninja`, `nex-fruit-ninja` | `src/games/slice.ts` |
| `menus` | Everything around the games: title, home, choosing a game and players, the duel set-up, how-to-play, countdown, pause, results and celebration | `menus` | `just-dance-menu`, `just-dance-song` | `src/main.tsx`, `src/ui.css` |
| `sound` | Music that follows the play, a duel where the pianist's chords belong to the backing, hits, landings, crowd and announcer, mix and loudness | all | measurements, see below | `src/audio.ts` |
| `tracking` | The camera and the speed of it all: how quickly and surely a real moving person is seen, hitches, loading time, the first ten seconds in front of the camera | real footage as a webcam | measurements, see below | `src/pose.ts`, `src/pose.worker.ts`, loading in `src/stage.tsx` |

**Sound** has no blind picture test. Work from `sound.png`, loudness, event timing against the beat, key and chord analysis and masking of the piano by the backing. Show before and after numbers, and keep a list of things the owner should listen to.

**Tracking** has no blind picture test either. Find footage of people filmed full-body from the front doing jumps, squats, side steps, leans and arm swings (one and two people, good and poor light), turn it into `.y4m` or `.mjpeg`, and feed it to the real game with `play.mjs --webcam`. Label by eye when each move starts, then measure: moves caught, false moves, delay from the body moving to the game moving, frame times while tracking, time from opening the page to playing. Every round must beat the last on those numbers without losing on another.
