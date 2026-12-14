// The chord quest: which chord to ask for, how long to leave it up, and whether the right one is being held.
// Pure logic, no MIDI, sound or DOM, so `npm run check` can run all of it.
const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const pitch = (name: string) => (LETTERS[name[0]] + (name[1] === '♯' ? 1 : name[1] === '♭' ? 11 : 0)) % 12;
const SHAPES: Record<string, number[]> = { '': [0, 4, 7], m: [0, 3, 7], 'm(♭5)': [0, 3, 6], 'm7(♭5)': [0, 3, 6, 10], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11] };

// One row per stage: white-key triads first, then one black key, flats and minors, and sevenths.
export const CHORDS = [
  ['C', 'F', 'G', 'Am', 'Dm', 'Em'],
  ['C', 'G', 'Am', 'D', 'A', 'E', 'Gm'],
  ['D', 'E', 'Gm', 'Cm', 'Fm', 'B♭', 'E♭', 'A♭'],
  ['C7', 'D7', 'E7', 'G7', 'A7', 'Am7', 'Dm7', 'Em7'],
  ['Cmaj7', 'Fmaj7', 'Gmaj7', 'Dmaj7', 'B♭maj7', 'Cm7', 'Fm7', 'Gm7', 'B7', 'F♯m7'],
];
// Seconds a chord stays up: long enough to read it across the room, find it and press it.
export const CHORD_TIME = [14, 13, 12, 11, 10];
const FIRST = 3, REST = 5, SHOWN = 1.6; // seconds before the first chord, between chords, and that the outcome stays up

export function chordNotes(symbol: string) {
  const [, root, shape] = /^([A-G][♯♭]?)(.*)$/.exec(symbol)!;
  return SHAPES[shape].map((step) => (pitch(root) + step) % 12);
}
// The same notes as written on a page, one letter per third: E is E G♯ B, never E A♭ B.
export function spellChord(symbol: string) {
  const [, root] = /^([A-G][♯♭]?)/.exec(symbol)!, letters = 'CDEFGAB';
  return chordNotes(symbol).map((note, i) => {
    const letter = letters[(letters.indexOf(root[0]) + i * 2) % 7], off = (note - LETTERS[letter] + 18) % 12 - 6;
    return letter + (off < 0 ? '♭' : '♯').repeat(Math.abs(off));
  });
}
// Any octave, any inversion, notes doubled or not, but nothing that is not in the chord: mashing the keys never counts.
export function isNotes(want: number[], held: Iterable<number>) {
  const have = new Set([...held].map((note) => note % 12));
  return have.size === want.length && want.every((note) => have.has(note));
}
export const isChord = (symbol: string, held: Iterable<number>) => isNotes(chordNotes(symbol), held);

// Was that the chord? Judged as the keys move, not once a frame, so a quick stab counts. Keys arrive one at a time, so a
// handful of wrong ones can pass through the right chord on the way: it only counts once it has stood for SETTLE. Letting go
// straight after playing it is fine; but a chord reached by letting go (sliding from one to the next) has to be held.
// A chord found while paused is stale by the next frame, and does not count.
const SETTLE = 70, STALE = 400; // ms
// `match`: what counts as having played it. `quick`: no waiting for what was struck; a chord reached by letting go still has to hold.
export function chordEar(match = isNotes, quick = false) {
  let keys = 0, at = -Infinity, which = -1, struck = false;
  return {
    keys(targets: number[][], held: Set<number>, now: number) {
      const added = held.size > keys, found = targets.findIndex((want) => match(want, held));
      keys = held.size;
      if (found >= 0) { at = now; which = found; struck = added; }
      else if ((added || !struck) && now - at < SETTLE) at = -Infinity;
    },
    heard(now: number) { // which target was played, once, or -1
      if (now - at < (quick && struck ? 0 : SETTLE) || now - at >= STALE) return -1;
      at = -Infinity;
      return which;
    },
    forget() { at = -Infinity; },
  };
}

// Both hands: the root alone in the left, well below the whole chord in the right.
export function isBothHands(want: number[], held: Iterable<number>) {
  const [low, ...rest] = [...held].sort((a, b) => a - b);
  return rest.length >= want.length && low % 12 === want[0] && rest[0] - low >= 7 && isNotes(want, rest);
}
// The same ear for single notes, and for two notes one after the other: it goes by what was pressed last, so the note before
// may still be down. Targets are real keys, and count in any octave. Heard at once: the last key pressed wins.
const APART = 4000; // ms: the longest a pair may take
export function noteEar() {
  let was = new Set<number>(), hits: { note: number; at: number }[] = [], at = -Infinity, which = -1;
  return {
    keys(targets: number[][], held: Set<number>, now: number) {
      const fresh = [...held].filter((note) => !was.has(note));
      was = new Set(held);
      if (!fresh.length) return;
      hits = [...hits, ...fresh.map((note) => ({ note, at: now }))].slice(-3);
      const size = targets[0].length, last = hits.slice(-size), before = hits[hits.length - size - 1];
      const same = (want: number[], got: number[]) => (got[0] - want[0]) % 12 === 0 && got.every((note, i) => note - got[0] === want[i] - want[0]);
      const gap = last[last.length - 1].at - last[0].at, notes = last.map((h) => h.note);
      const clean = last.length === size && gap < APART && !(before && size > 1 && last[0].at - before.at < SETTLE); // three keys at once are no pair
      // Pressed together, either may arrive first.
      which = clean ? targets.findIndex((want) => same(want, notes) || (size === 2 && gap < SETTLE && same(want, [notes[1], notes[0]]))) : -1;
      at = which >= 0 ? now : -Infinity;
    },
    heard(now: number) {
      if (now - at >= STALE) return -1;
      at = -Infinity;
      return which;
    },
    forget() { at = -Infinity; hits = []; },
  };
}

export type ChordState = 'off' | 'ask' | 'hit' | 'miss';
// `step` once a frame with the round clock. `right`: the chord asked for has just been played.
export function chordPrompts(stage: number, length: number, random = Math.random) {
  const level = Math.max(0, Math.min(CHORDS.length, stage) - 1), time = CHORD_TIME[level];
  const q = { state: 'off' as ChordState, symbol: '', left: 0, wait: FIRST, asked: 0, hits: 0, time };
  const step = (dt: number, t: number, right: boolean): ChordState | null => { // returns the state just entered, if it changed
    if (t < 0) return null;
    if (q.state === 'ask') {
      q.left -= dt;
      if (!right && q.left > 0) return null;
      if (right) q.hits++;
      q.wait = REST;
      return (q.state = right ? 'hit' : 'miss');
    }
    q.wait -= dt;
    if (q.wait <= 0 && length - t >= time) { // never one there is no time left to play
      const pool = CHORDS[level].filter((c) => c !== q.symbol);
      q.symbol = pool[Math.floor(random() * pool.length)]; q.left = time; q.asked++;
      return (q.state = 'ask');
    }
    if (q.state !== 'off' && q.wait <= REST - SHOWN) return (q.state = 'off');
    return null;
  };
  // The piano was unplugged: take the question back, and start again a moment after it returns.
  const drop = () => { if (q.state === 'ask') q.asked--; q.state = 'off'; q.wait = FIRST; };
  return { q, step, drop };
}
