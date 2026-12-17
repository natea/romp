// Measures a recording made by play.mjs (its sound.json: every pitched note the band and the piano played, and a meter).
//   node tools/gauntlet/sound.mjs <out folder> [...more]
// Prints: notes per instrument; clashes (a band note a semitone or a major seventh from a piano note sounding at the
// same moment, the piano not playing that note itself); how much of the piano's time sits inside the band's chord;
// how far the piano stands above the band in four bands of the spectrum while it plays (masking); and the output latency.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
for (const dir of process.argv.slice(2)) {
  const { log, meter, now, latency } = JSON.parse(readFileSync(join(dir, 'sound.json'))), end = (e) => Math.min(e.end, now);
  const piano = log.filter((e) => e.who === 'piano'), band = log.filter((e) => e.who !== 'piano' && end(e) > e.t + 0.02);
  const per = {}; for (const e of band) per[e.who] = (per[e.who] ?? 0) + 1;
  // Clashes: every overlap of a band note with a piano note a semitone apart, weighted by how long it lasts.
  let clashN = 0, clashSecs = 0; const worst = [];
  for (const b of band) for (const p of piano) {
    const from = Math.max(b.t, p.t), to = Math.min(end(b), end(p)), d = Math.abs((b.midi % 12) - (p.midi % 12));
    if (to - from < 0.03 || (d !== 1 && d !== 11)) continue;
    if (piano.some((q) => q.midi % 12 === b.midi % 12 && q.t <= from && end(q) >= to)) continue; // the pianist plays it too
    clashN++; clashSecs += to - from; if (worst.length < 5) worst.push(`${b.who} ${b.midi} vs piano ${p.midi} at ${from.toFixed(2)}s for ${(to - from).toFixed(2)}s`);
  }
  // Belonging: sample every 50 ms while the piano sounds; does the band's sounding pitch set contain every piano pitch class?
  let inside = 0, samples = 0;
  for (let t = 0; t < now; t += 0.05) {
    const ps = new Set(piano.filter((e) => e.t <= t && end(e) > t).map((e) => e.midi % 12)); if (!ps.size) continue;
    const bs = new Set(band.filter((e) => e.t <= t && end(e) > t).map((e) => e.midi % 12)); samples++; if ([...ps].every((x) => bs.has(x))) inside++;
  }
  // Masking: while the piano is clearly playing, its level minus the band's, per band of the spectrum (dB).
  const playing = meter.filter((f) => Math.max(...f.piano) > -60), med = (a) => { const s = [...a].sort((x, y) => x - y); return +(s[Math.floor(s.length / 2)] ?? NaN).toFixed(1); };
  const margin = [0, 1, 2, 3].map((k) => med(playing.map((f) => f.piano[k] - f.band[k])));
  console.log(JSON.stringify({ dir, pianoNotes: piano.length, bandNotes: per, clashes: clashN, clashSecs: +clashSecs.toFixed(2), worst, pianoInsideBandChord: samples ? +(inside / samples).toFixed(2) : null, pianoOverBandDb: { '250-500': margin[0], '500-1k': margin[1], '1k-2k': margin[2], '2k-4k': margin[3] }, meterFrames: playing.length, latencyMs: latency.map((x) => (x == null ? null : +(x * 1000).toFixed(1))) }));
}
