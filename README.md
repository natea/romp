# Romp Demo

> Original game by **[@yem.cube on Instagram](https://www.instagram.com/yem.cube)**. This is an unofficial fork of
> [harsha20599/romp](https://github.com/harsha20599/romp) that adds MIDI piano play: **[Chord Duel](#new-chord-duel-two-players-one-midi-piano)**,
> a two-player game, and a [chord bonus](#chord-bonus-midi-piano) in Run and Slice.

**Your body is the controller.** The free public Romp demo includes two camera-controlled games:

- **Run** — lean, jump, and duck through a three-lane endless runner.
- **Slice** — swipe through fruit and dodge bombs, with Arcade, Classic, and Zen modes.

Play solo, together, take turns, or duel. Stars, stages, activity points, daily quests, and profiles are saved on your device.

This repository is the basic demo edition. It uses standard browser-managed camera capture and smoothed body tracking,
without predictive hand positioning, automatic camera exposure tuning, or screen-delay calibration. Tracking quality
and responsiveness depend on your camera, lighting, browser, and display. Development of the full commercial Romp
product is separate from this repository.

## New: Chord Duel (two players, one MIDI piano)

[![Chord Duel: two robots run side by side, changing lanes, jumping barrels and ducking a beam, with the chords to play shown on screen](docs/chord-duel.webp)](docs/chord-duel.mp4)

**[▶ Watch with sound](docs/chord-duel.mp4)** (38 seconds, both players simulated)

**One of you runs. The other plays the piano. Same course, side by side.** The person in front of the camera leans, jumps and
ducks to move one runner; the pianist moves the other by playing notes or chords. After two minutes you swap seats, and the
highest total wins.

To play:

1. Plug in a MIDI keyboard and open the game in Chrome or Edge, on HTTPS or `localhost`. Allow the camera and MIDI.
2. Choose **🎹 Duel** on the home screen, then **Chord Duel**.
3. Each player picks what to practise, a key, and how fast the track is when they run. Beginners can start with single notes
   in C.
4. Press **Play**. The pianist's road becomes a note highway with a piano at the front: cubes with the notes to play come
   down it, out of the gap to run through, and land on the keys at the moment to play them.

What moves the runner, in the key of C:

| | Left | Middle | Right | Jump | Duck |
| --- | --- | --- | --- | --- | --- |
| Single notes | B | C | D | D♯ | B♭ |
| Note pairs, one after the other (steps, thirds, fourths, fifths) | B C | C D | D E | D♯ E | B♭ C |
| 2-note chords | B D | C E | D F | D F♯ | B♭ D |
| 3-note chords | Bm(♭5) | C | Dm | D | B♭ |
| 4-note chords | Bm7(♭5) | Cmaj7 | Dm7 | D7 | B♭maj7 |
| Both hands | the root in the left hand, the 3-note chord in the right | | | | |

The runner moves the moment something is played. A lane holds until the next one; a jump is a hop, so it has to be timed; a
duck lasts while the keys are down. The chosen key stays, so its own note is always the middle lane. **All keys** moves on
through C, G, F, D, B♭, A, E♭, E and A♭ instead. Each drill goes one lane at a time, then two lanes, then adds a jump and a
duck; with no more than two misses the next is a little faster for both. Every clear pays 10, and every fifth in a row 20.

## Play it

Romp is a static website. Open it in Chrome on an Android tablet, allow the camera, and optionally connect the tablet
to your TV over USB-C → HDMI. The camera requires **HTTPS** or `localhost`.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fnatea%2Fromp&project-name=romp-demo&repository-name=romp-demo)

Deploy the repository, open the resulting HTTPS link on your tablet, and use Chrome's **Add to Home screen** option.
Stand back until your whole body is visible. Point at a button and close your fist to press; holding still is also
available under **Tracking → Press with**. Touch, mouse, and keyboard controls remain available.
Using a mouse or a MIDI piano puts the hand pointer to sleep, so resting hands never press anything; raise a hand above
your shoulders to wake it.

Use landscape orientation with the camera facing the room. On a TV, enable Game mode and turn motion smoothing off.
Use a well-lit room so the camera can follow your hands.

## Chord bonus (MIDI piano)

Plug in a MIDI keyboard and allow MIDI access when the browser asks (Chrome or Edge, on HTTPS or `localhost`). During a
round a piano along the top shows the keys you hold, and a chord symbol appears every few seconds. Play it before its bar
runs out for bonus points: 50 in Run, 5 in Slice. Any octave or inversion counts, but extra notes do not. You get 14
seconds per chord on stage 1 and 10 on stage 5, where the chords are harder. Two rivals share one piano, so the bonus
goes to both. With no keyboard connected, the games play as before.

## Build and develop

Requires Node.js 22+ and Git.

```bash
git clone https://github.com/natea/romp.git
cd romp
npm install
npm run dev       # http://localhost:5180; add ?sim for mouse/keyboard play without a camera
npm run check     # input, progression, and demo checks, then TypeScript
npm run build     # creates dist/
npm run play      # serves dist/ on your network, port 4173
```

Any static host with HTTPS can serve `dist/`, including Vercel, Netlify, Cloudflare Pages, or GitHub Pages at a domain
root. A plain HTTP LAN address will not have camera access unless the browser explicitly trusts that origin;
prefer HTTPS for playing on another device.

In `?sim` mode, move the mouse to control a hand, use the arrow keys to lean/jump/duck, A/D to raise hands, and F to
close a fist. Click or tap during a round to pause; Escape also pauses.

## Code map

- `src/main.tsx` — menus, the two-game catalog, profiles, and results.
- `src/games/run.ts`, `src/games/slice.ts` — the demo games.
- `src/pose.ts`, `src/pose.worker.ts` — camera input and MediaPipe tracking, including two-player support.
- `src/engine.ts` — the persistent PlayCanvas renderer and shared scene tools.
- `src/kit.ts`, `src/stage.tsx` — round timing, hands, hit testing, and the game shell.
- `src/meta.ts`, `src/stats.ts` — progression and local saved sessions. Existing saves are preserved.
- `src/midi.ts`, `src/chords.ts`, `src/piano.tsx` — MIDI input (WEBMIDI.js), the chord bonus, and the on-screen piano.
- `src/duel.ts` — the Chord Duel rules: keys, chords, course and timing.
- `src/audio.ts` — sound effects and procedural background music.

React draws the menus and HUD; PlayCanvas draws the games on one persistent WebGL canvas. Each game's code loads on
demand. Camera processing stays on the device, and this demo does not upload tracking recordings or measurements.

## Assets

Third-party assets retain their own licenses. See `CREDITS.md` and `public/assets/CREDITS.md` for attribution.
`tools/models.mjs` can search and import CC0/CC-BY models with source and license records.

## License

**Free for personal use.** Play it, change it, build on it, and tinker however you like.
**Sharing publicly** (a fork, a hosted copy, a video, or a post) needs a visible credit to **@yem.cube on Instagram**.
**Commercial use** needs written approval first. Ask [@yem.cube on Instagram](https://www.instagram.com/yem.cube).
This covers every version, including older Romp releases. Third-party parts keep their own licenses.
Full terms: [LICENSE](LICENSE).
