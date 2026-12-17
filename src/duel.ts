// Chord Duel: the runner and the musician run the same course side by side, one with their body and one with chords.
// In every key the same five chords are the same five moves: the key's own chord is the middle lane, its neighbours are the
// lanes either side, and the two chords from outside the key leave the lane: up a tone (it adds sharps) to jump, down a tone
// (it adds flats) to duck. Single notes work the same way, with the black keys outside them, D♯ and B♭ in C, to jump and duck.
// What the musician practises, from one note to both hands, is theirs to choose. Pure logic: no MIDI, scene or DOM.
import { chordEar, chordNotes, isBothHands, noteEar, pitch, spellChord } from './chords.ts';

export type Action = 'left' | 'home' | 'right' | 'jump' | 'duck';
export const ACTIONS: Action[] = ['left', 'home', 'right', 'jump', 'duck'];
export const LANE_OF: Partial<Record<Action, number>> = { left: -1, home: 0, right: 1 };
// One more sharp, then one more flat, out from C.
export const KEYS: Record<Action, string>[] = [
  ['Bm(♭5)', 'C', 'Dm', 'D', 'B♭'],
  ['F♯m(♭5)', 'G', 'Am', 'A', 'F'],
  ['Em(♭5)', 'F', 'Gm', 'G', 'E♭'],
  ['C♯m(♭5)', 'D', 'Em', 'E', 'C'],
  ['Am(♭5)', 'B♭', 'Cm', 'C', 'A♭'],
  ['G♯m(♭5)', 'A', 'Bm', 'B', 'G'],
  ['Dm(♭5)', 'E♭', 'Fm', 'F', 'D♭'],
  ['D♯m(♭5)', 'E', 'F♯m', 'F♯', 'D'],
  ['Gm(♭5)', 'A♭', 'B♭m', 'B♭', 'G♭'],
].map(([left, home, right, jump, duck]) => ({ left, home, right, jump, duck }));

// What every key is practised with: one lane out and back on each side, both two-lane moves, a jump and a duck, and home.
export const drill = (a: Action, b: Action): Action[] => ['home', a, 'home', b, a, 'jump', b, 'duck', 'home'];

export const SKILLS = ['Single notes', 'Note pairs', '2-note chords', '3-note chords', '4-note chords', 'Both hands'];
const NOTE = 0, PAIR = 1, TWO = 2, FOUR = 4, BOTH = 5; // …and 3: the triads, as they are in KEYS
// Note pairs are two notes one after the other, and grow wider before the key changes.
export const SIZES = ['Steps', 'Thirds', 'Fourths', 'Fifths'];
const PAIRS: Record<Action, number>[] = [
  { left: 1, home: 2, right: 2, jump: 1, duck: 2 }, { left: 3, home: 4, right: 3, jump: 3, duck: 4 },
  { left: 5, home: 5, right: 5, jump: 5, duck: 5 }, { left: 7, home: 7, right: 7, jump: 7, duck: 7 },
];
const UP = ['D♯', 'A♯', 'G♯', 'F', 'C♯', 'C', 'F♯', 'G', 'B']; // the note a half step beyond the right lane's: a single note's jump
const SEVENTH: Record<Action, string> = { left: 'm7(♭5)', home: 'maj7', right: 'm7', jump: '7', duck: 'maj7' };
const STEP: Record<Action, number> = { left: -1, home: 0, right: 2, jump: 2, duck: -2 };

// The note `up` half steps above `from`, `letters` along the alphabet; the plain white key where that would read E♯ or C♭.
function above(from: string, letters: number, up: number) {
  const white = 'CDEFGAB', at = (pitch(from) + up) % 12, letter = white[(white.indexOf(from[0]) + letters) % 7];
  const name = [letter, `${letter}♯`, `${letter}♭`].find((n) => pitch(n) === at);
  return name && !['E♯', 'B♯', 'C♭', 'F♭'].includes(name) ? name : [...white].find((n) => pitch(n) === at) ?? name!;
}

// What to play for a move. `hand`: the keys, near middle C, whatever the key. `want`: what the ear listens for.
export type Cue = { name: string; say: string; notes: string; hand: number[]; want: number[] };
export function cueOf(skill: number, key: number, size: number, action: Action): Cue {
  const chord = KEYS[key][action], root = /^[A-G][♯♭]?/.exec(chord)![0], tonic = 55 + ((pitch(KEYS[key].home) + 5) % 12); // G3 to F♯4
  if (skill <= PAIR) {
    const note = action === 'jump' ? UP[key] : root, at = tonic + (action === 'jump' ? 3 : STEP[action]);
    if (skill === NOTE) return { name: note, say: note, notes: '', hand: [at], want: [at] };
    const up = PAIRS[size][action], next = above(note, size + 1, up), hand = [at, at + up];
    return { name: `${note} ${next}`, say: `${note} then ${next}`, notes: '', hand, want: hand };
  }
  const name = skill === TWO ? chord.replace('(♭5)', '') : skill === FOUR ? root + SEVENTH[action] : chord, count = skill === TWO ? 2 : 4;
  const want = chordNotes(name).slice(0, count), notes = spellChord(name).slice(0, count).join(' ');
  let at = tonic + STEP[action];
  const hand = want.map((note, i) => (at += i ? (note - (at % 12) + 12) % 12 : 0));
  return skill === BOTH ? { name, say: `${name}, both hands`, notes: `${root} + ${notes}`, hand: [hand[0] - 12, ...hand], want } : { name, say: name, notes, hand, want };
}
export const earOf = (skill: number) => (skill <= PAIR ? noteEar() : chordEar(skill === BOTH ? isBothHands : undefined, true));

export const DUEL_ROUND = 120;
// Seconds between obstacles, by pace and by how much there is to press. Every drill the musician does well tightens it, and speeds the track up, for both.
export const gapOf = (pace: number, steps: number, skill: number) => Math.max(2, [5, 3.8, 2.8][pace - 1] * [0.8, 1, 1, 1.1, 1.25, 1.25][skill] * 0.95 ** steps);
export const speedOf = (steps: number) => 13 * Math.min(1.35, 1 + 0.05 * steps);
// Everything arrives on the band's beat. `beatsOf`: a gap in whole beats, never so few that two moves run into each other.
export const beatsOf = (gap: number, beat: number) => Math.max(Math.ceil(2 / beat), Math.round(gap / beat));
// The duel's clock: seconds since the band's first beat. It moves with the frames, so nothing on the road ever jerks, and leans
// toward what the speakers are playing: up to a quarter faster or slower, and by the nearest beat, until the two agree again.
export function beatClock(beat: number) {
  const c = { at: 0, off: 0, started: false };
  // `heard`: seconds since the first beat by the sound card, or null while there is no sound. Returns how far time moved.
  const tick = (dt: number, heard: number | null) => {
    if (!c.started && heard !== null) { c.started = true; c.at = heard - dt; }
    const want = heard === null ? 0 : heard - (c.at + dt);
    c.off = want - Math.round(want / beat) * beat;
    const step = dt + Math.max(-dt / 4, Math.min(dt / 4, c.off * Math.min(1, dt * 8)));
    c.at += step;
    return step;
  };
  return { c, tick };
}
const MISSES_ALLOWED = 2; // in one drill; more, and the drill is done again
export const points = (row: number) => (row % 5 ? 10 : 20); // every fifth clear in a row pays double

export type Row = { action: Action; key: number; size: number; steps: number; passed: boolean };
// The key chosen is the key played, so its own note is always the middle lane. `roam` moves on to the next key instead.
export function course(start: number, skill: number, roam = false, random = Math.random) {
  const c = { key: start, size: 0, steps: 0, rows: [] as Row[], sent: 0, right: 0, asked: 0, slips: 0 };
  const add = (home: boolean) => {
    const moves = random() < 0.5 ? drill('left', 'right') : drill('right', 'left');
    c.slips = 0;
    c.rows.push(...(home ? moves : moves.slice(1)).map((action): Row => ({ action, key: c.key, size: c.size, steps: c.steps, passed: false })));
  };
  add(true);
  // The next obstacle for both tracks. The drill after it is chosen while the last two rows are still on their way.
  const send = () => {
    const row = c.rows[c.sent++], was = `${c.key} ${c.size}`;
    if (c.sent + 1 >= c.rows.length) {
      if (c.slips <= MISSES_ALLOWED) {
        c.steps++;
        c.size = skill === PAIR ? (c.size + 1) % SIZES.length : 0;
        if (!c.size && roam) c.key = (c.key + 1) % KEYS.length;
      }
      add(was !== `${c.key} ${c.size}`); // a new key or a wider pair starts from the middle; otherwise the runner is already there
    }
    return row;
  };
  const upcoming = () => c.rows.filter((r) => !r.passed).slice(0, 2); // the obstacle to play for now, and the one after it
  const pass = (row: Row, clear: boolean) => { row.passed = true; c.asked++; if (clear) c.right++; else c.slips++; };
  return { c, send, upcoming, pass };
}

// The runner at the piano: every move is made the moment it is played. Lanes hold; a jump is a hop; a duck lasts while the keys are down.
export const JUMP_TIME = 1.1, DUCK_TIME = 0.9, READY = 1.1; // READY: seconds before an obstacle when a jump or a duck is called for
export function puppet() {
  const b = { lane: 0, jumped: -Infinity, ducked: -Infinity, low: false };
  const act = (action: Action, t: number) => {
    b.low = action === 'duck';
    if (b.low) { b.ducked = t; b.jumped = -Infinity; }
    else if (action === 'jump') { if (t - b.jumped > JUMP_TIME * 0.8) b.jumped = t; }
    else b.lane = LANE_OF[action]!;
  };
  // 0..1 up, 0..-1 down
  const height = (t: number, held: boolean) => {
    if (b.low && !held && t - b.ducked > DUCK_TIME) b.low = false;
    if (b.low) return -Math.min(1, (t - b.ducked) / 0.06);
    const k = (t - b.jumped) / JUMP_TIME;
    return k > 0 && k < 1 ? Math.sin(k * Math.PI) : 0;
  };
  return { b, act, height };
}
