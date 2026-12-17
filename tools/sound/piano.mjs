// Bakes the piano the game plays from the Salamander Grand Piano V3 (Alexander Holm, CC-BY 3.0): every minor third from
// A0 to C8, a soft and a hard layer, mono, trimmed to start on the hammer (no silence before the sound), cut to a
// length that suits the note, faded, and encoded small. Lower notes keep less treble, so they are stored at a lower rate.
//   node tools/sound/piano.mjs <folder of Salamander flac files>   →   public/assets/piano/*.ogg + piano.json
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
const src = process.argv[2], out = 'public/assets/piano', tmp = join(out, '.tmp.f32');
mkdirSync(out, { recursive: true });
const NAMES = { A: 9, C: 0, 'D#': 3, 'F#': 6 }, LAYERS = { 4: 's', 14: 'h' };
const notes = [];
for (let midi = 21; midi <= 108; midi += 3) {
  const pc = midi % 12, oct = Math.floor(midi / 12) - 1, name = Object.keys(NAMES).find((k) => NAMES[k] === pc) + oct;
  notes.push({ midi, name });
}
// One gain for every file, so a soft note stays softer than a hard one exactly as the piano played them.
const GAIN = 1;
const index = { notes: [], rate: {} };
for (const { midi, name } of notes) {
  const rate = midi < 48 ? 24000 : midi < 72 ? 32000 : 44100, secs = Math.max(2.2, Math.min(8, 8 - (midi - 33) * 0.09));
  for (const [v, tag] of Object.entries(LAYERS)) {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(src, `${name}v${v}.flac`), '-ac', '1', '-ar', String(rate), '-f', 'f32le', tmp]);
    const buf = readFileSync(tmp), x = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
    let peak = 0; for (const s of x) peak = Math.max(peak, Math.abs(s));
    let on = x.findIndex((s) => Math.abs(s) > peak * 0.004); // the hammer reaches the string
    on = Math.max(0, on - Math.round(rate * 0.0005));
    const n = Math.min(x.length - on, Math.round(secs * rate)), y = new Float32Array(n), fade = Math.round(n * 0.35);
    for (let i = 0; i < n; i++) {
      const head = Math.min(1, i / (rate * 0.0004)), tail = i > n - fade ? Math.cos(((i - (n - fade)) / fade) * Math.PI / 2) ** 2 : 1;
      y[i] = x[on + i] * GAIN * head * tail;
    }
    writeFileSync(tmp, Buffer.from(y.buffer));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', tmp, '-c:a', 'libvorbis', '-q:a', '3', join(out, `${midi}${tag}.ogg`)]);
  }
  index.notes.push(midi); index.rate[midi] = rate;
}
rmSync(tmp);
writeFileSync(join(out, 'piano.json'), JSON.stringify(index));
console.log(notes.length, 'notes');
