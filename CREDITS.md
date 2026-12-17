# Credits

Everything under `public/assets/` is **CC0 (public domain)**, except the piano samples (CC-BY 3.0, credited below).

| What | From | Licence |
| --- | --- | --- |
| `food/` fruit models | [Kenney — Food Kit](https://kenney.nl/assets/food-kit) | CC0 |
| `kit/` coins, crates, barrels, bomb, trees, star, heart… | [Kenney — Platformer Kit](https://kenney.nl/assets/platformer-kit) | CC0 |
| `city/` buildings | [Kenney — City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | CC0 |
| `sfx/` impacts, interface, digital | Kenney — Impact Sounds, Interface Sounds, Digital Audio | CC0 |
| `voice/` announcer | [Kenney — Voiceover Pack](https://kenney.nl/assets/voiceover-pack) (Female) | CC0 |
| `jingles/` | [Kenney — Music Jingles](https://kenney.nl/assets/music-jingles) | CC0 |
| `people/` the runners (sprint, jump, fall, crouch) | [Kenney — Mini Characters](https://kenney.nl/assets/mini-characters) | CC0 |
| `piano/` the grand piano | [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3) by Alexander Holm (via [sfzinstruments](https://github.com/sfzinstruments/SalamanderGrandPiano)), trimmed and re-encoded by `tools/sound/piano.mjs` | CC-BY 3.0 |
| `band/` drums, bass, keys, strings, mallets, crowd | Made in code by `tools/sound/band.mjs` | CC0 |
| `robot.glb` (RobotExpressive) | Tomás Laulhé, modified by Don McCurdy — via the three.js examples | CC0 |

| `public/fonts/fredoka.woff2` | [Fredoka](https://fonts.google.com/specimen/Fredoka) — Milena Brandão, Hafontia | SIL Open Font Licence 1.1 |

The music is not a recording: it is arranged live by `src/audio.ts` from the band's instruments, and in Chord Duel it follows the pianist (`src/harmony.ts`).

Models: MediaPipe pose_landmarker (lite, full) and hand_landmarker — Google, Apache 2.0.

Libraries: three.js, React Three Fiber, drei, @react-three/rapier (Rapier physics), @react-three/postprocessing, MediaPipe Tasks Vision, WEBMIDI.js (Apache 2.0).

To add more assets: drop files in `public/assets/…`; for sounds, re-run the index one-liner in `README.md`.
