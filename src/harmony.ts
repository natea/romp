// The band's ear: given the keys the pianist is holding, which chord should the band play under them? Pure maths, no
// sound, so `bun run check` can prove the band never clashes with the piano.
// Pitch classes are 0–11, counted up from C; `tonic` is the key's home note.
export type Chord = { root: number; tones: number[] }; // root and tones are pitch classes; tones[0] is the root

const SHAPES = { maj: [0, 4, 7], min: [0, 3, 7], dim: [0, 3, 6], dom7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], m7b5: [0, 3, 6, 10], dom9: [0, 4, 7, 10, 14] } as const;
type Shape = keyof typeof SHAPES;
// The chords a pop band reaches for in a major key, by root above the tonic: I ii iii IV V vi, the V7 and V9, the ii7,
// the secondary dominant V/V, and the borrowed ♭VI and ♭VII that make a "jump" or a "duck" sound like a big moment.
const FAMILY: [number, Shape][] = [[0, 'maj'], [2, 'min'], [4, 'min'], [5, 'maj'], [7, 'maj'], [9, 'min'], [7, 'dom7'], [7, 'dom9'], [2, 'm7'], [2, 'dom7'], [8, 'maj'], [10, 'maj'], [0, 'maj7'], [5, 'maj7'], [9, 'm7']];
// One note alone: the chord that note sounds best in, by its place in the key. B in C is the third of G7; D♯ is the fifth of A♭.
const LONE: [number, Shape][] = [[0, 'maj'], [1, 'maj'], [2, 'min'], [8, 'maj'], [0, 'maj'], [5, 'maj'], [2, 'dom7'], [0, 'maj'], [8, 'maj'], [5, 'maj'], [10, 'maj'], [7, 'dom7']];

const pc = (n: number) => ((n % 12) + 12) % 12;
const make = (root: number, shape: Shape): Chord => ({ root: pc(root), tones: SHAPES[shape].map((s) => pc(root + s)) });
const same = (a: Chord, b: Chord) => a.root === b.root && a.tones.length === b.tones.length && a.tones.every((t, i) => t === b.tones[i]);

// `held`: the keys down (MIDI numbers). `last`: the key pressed most recently. With nothing held, the chord stays as it was.
export function harmonise(held: number[], tonic: number, last = held[held.length - 1], was: Chord = make(tonic, 'maj')): Chord {
  if (!held.length) return was;
  const pcs = [...new Set(held.map(pc))], low = pc(Math.min(...held)), lone = LONE[pc(last - tonic)], wanted = make(tonic + lone[0], lone[1]);
  let best = was, top = -Infinity;
  for (let root = 0; root < 12; root++) for (const shape of Object.keys(SHAPES) as Shape[]) {
    const c = make(root, shape), inside = pcs.filter((p) => c.tones.includes(p)).length, family = FAMILY.some(([r, s]) => pc(tonic + r) === root && s === shape);
    let score = inside * 10 - (pcs.length - inside) * 8 + (c.tones.includes(pc(last)) ? 6 : 0) + (family ? 3 : 0) + (c.tones.length === 3 ? 1 : 0);
    if (same(c, wanted)) score += pcs.length === 1 ? 8 : 2;
    if (root === low) score += 2;
    if (root === pc(tonic + 7) && family) score += 1; // between equals, the dominant: it wants to go home
    if (same(c, was)) score += 2;
    if (score > top) { top = score; best = c; }
  }
  return best;
}

// The notes of `chord` the band may sound while `held` is down: never a semitone (or a major seventh) away from a key
// the pianist is holding, unless the pianist is playing that very note too.
export function safeTones(chord: Chord, held: number[]) {
  const pcs = held.map(pc);
  return chord.tones.filter((t) => pcs.includes(t) || !pcs.some((h) => Math.abs(t - h) === 1 || Math.abs(t - h) === 11));
}
export const clashes = (a: number, b: number) => { const d = Math.abs(pc(a) - pc(b)); return d === 1 || d === 11; };
export { make as chordOf };
