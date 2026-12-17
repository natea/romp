// Bakes the band's instruments: drums, bass, electric piano, strings, mallets, a pluck, and the crowd. All synthesised
// here, once, so the game only plays short recordings back (one buffer source per note: cheap on a tablet).
//   node tools/sound/band.mjs   →   public/assets/band/*.ogg + band.json
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
const SR = 44100, out = 'public/assets/band', tmp = join(out, '.tmp.f32'), TAU = Math.PI * 2;
mkdirSync(out, { recursive: true });
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1; // the same band every time it is baked
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const buf = (secs) => new Float32Array(Math.round(secs * SR));

// A biquad (RBJ cookbook), run over a whole buffer, with an optional cutoff that changes per sample.
function biquad(x, type, f0, q = 0.707) {
  const y = new Float32Array(x.length), fAt = typeof f0 === 'function' ? f0 : () => f0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0, b1, b2, a1, a2, last = -1;
  for (let i = 0; i < x.length; i++) {
    const f = Math.min(SR * 0.45, fAt(i / SR));
    if (f !== last) {
      last = f;
      const w = (TAU * f) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q);
      let n0, n1, n2;
      if (type === 'lp') { n0 = (1 - c) / 2; n1 = 1 - c; n2 = (1 - c) / 2; }
      else if (type === 'hp') { n0 = (1 + c) / 2; n1 = -(1 + c); n2 = (1 + c) / 2; }
      else { n0 = al; n1 = 0; n2 = -al; } // band-pass, 0 dB peak
      const a0 = 1 + al; b0 = n0 / a0; b1 = n1 / a0; b2 = n2 / a0; a1 = (-2 * c) / a0; a2 = (1 - al) / a0;
    }
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
const noise = (secs) => buf(secs).map(() => rnd());
const env = (x, fn) => x.map((v, i) => v * fn(i / SR));
const mix = (...parts) => { const y = buf(Math.max(...parts.map(([x]) => x.length)) / SR); for (const [x, g] of parts) x.forEach((v, i) => (y[i] += v * g)); return y; };
const decay = (tau, attack = 0.001) => (t) => Math.min(1, t / attack) * Math.exp(-t / tau);
// A band-limited sawtooth (additive), so high notes never alias.
function saw(f, secs, phase = 0) {
  const y = buf(secs), top = Math.floor((SR * 0.45) / f);
  for (let k = 1; k <= top; k++) { const w = (TAU * f * k) / SR, a = (k % 2 ? 1 : -1) / k; for (let i = 0; i < y.length; i++) y[i] += a * Math.sin(w * i + phase * k); }
  return y.map((v) => v * 0.6);
}
// Metal: the six square waves of an 808's cymbals.
function metal(secs) {
  const y = buf(secs);
  for (const f of [205.3, 304.4, 369.6, 522.7, 540, 800]) for (let i = 0; i < y.length; i++) y[i] += Math.sign(Math.sin((TAU * f * 1.7 * i) / SR)) / 6;
  return y;
}
const fadeOut = (x, secs = 0.02) => { const n = Math.round(secs * SR); for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n; return x; };
const norm = (x, peak) => { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); return x.map((v) => (v / (m || 1)) * peak); };

const kit = {
  kick: () => { const n = buf(0.5); let ph = 0; for (let i = 0; i < n.length; i++) { const t = i / SR, f = 44 + 120 * Math.exp(-t / 0.028); ph += (TAU * f) / SR; n[i] = Math.tanh(1.6 * Math.sin(ph) * Math.exp(-t / 0.3)); } return mix([n, 1], [env(biquad(noise(0.01), 'hp', 3000), decay(0.002)), 0.35]); },
  snare: () => { const body = buf(0.4).map((_, i) => (Math.sin((TAU * 185 * i) / SR) + 0.5 * Math.sin((TAU * 330 * i) / SR)) * Math.exp(-i / SR / 0.05)); return mix([body, 0.55], [env(biquad(biquad(noise(0.4), 'hp', 1500), 'lp', 9000), decay(0.13)), 0.8]); },
  clap: () => env(biquad(noise(0.45), 'bp', 1300, 1.2), (t) => (t < 0.03 ? Math.exp(-((t % 0.01) / 0.003)) : Math.exp(-(t - 0.03) / 0.12))),
  hat: () => env(biquad(mix([metal(0.15), 0.7], [noise(0.15), 0.4]), 'hp', 7500), decay(0.03)),
  open: () => env(biquad(mix([metal(0.7), 0.7], [noise(0.7), 0.4]), 'hp', 6500), decay(0.22, 0.002)),
  shaker: () => env(biquad(noise(0.12), 'hp', 6000), (t) => Math.min(1, t / 0.018) * Math.exp(-Math.max(0, t - 0.018) / 0.03)),
  crash: () => fadeOut(env(biquad(mix([metal(2.6), 0.5], [noise(2.6), 0.6]), 'hp', 3500), decay(0.9, 0.002)), 0.3),
  tom: () => { const n = buf(0.5); let ph = 0; for (let i = 0; i < n.length; i++) { const t = i / SR; ph += (TAU * (100 + 60 * Math.exp(-t / 0.05))) / SR; n[i] = Math.sin(ph) * Math.exp(-t / 0.18); } return n; },
  // Big moments: a riser into a new section, a low boom under it.
  riser: () => { const s = 1.8; return fadeOut(env(biquad(noise(s), 'bp', (t) => 300 * 20 ** (t / s), 2), (t) => (t / s) ** 2), 0.03); },
  boom: () => { const n = buf(1.6); let ph = 0; for (let i = 0; i < n.length; i++) { const t = i / SR; ph += (TAU * (32 + 50 * Math.exp(-t / 0.08))) / SR; n[i] = Math.tanh(2 * Math.sin(ph)) * Math.exp(-t / 0.5); } return mix([n, 0.9], [env(biquad(noise(1.6), 'lp', 900), decay(0.25)), 0.4]); },
};

// Pitched: one recording at `root`, replayed faster or slower for the notes around it.
const tones = {
  bass: [33, 45], ep: [60, 72], pad: [48, 60, 72], mallet: [72, 84], pluck: [69, 81], bell: [84], coin: [84],
};
function voice(kind, m) {
  const f = hz(m);
  if (kind === 'bass') { // a round finger bass: saw and sine, a filter that closes after the pluck
    const s = 1.8, body = biquad(saw(f, s), 'lp', (t) => 250 + 1500 * Math.exp(-t / 0.09), 1.1), sub = buf(s).map((_, i) => Math.sin((TAU * f * i) / SR));
    return fadeOut(env(mix([body, 0.8], [sub, 0.6]), (t) => Math.min(1, t / 0.003) * (0.55 + 0.45 * Math.exp(-t / 0.25)) * Math.exp(-t / 2.5)), 0.05);
  }
  if (kind === 'ep') { // electric piano: a sine bell with a tine on top (two-operator FM)
    const s = 3, y = buf(s);
    for (let i = 0; i < y.length; i++) { const t = i / SR, idx = 0.3 + 1.6 * Math.exp(-t / 0.5); y[i] = Math.sin(TAU * f * t + idx * Math.sin(TAU * f * t)) * Math.exp(-t / 1.4) + 0.12 * Math.sin(TAU * f * 14 * t) * Math.exp(-t / 0.04); }
    return fadeOut(env(y, (t) => Math.min(1, t / 0.002)), 0.1);
  }
  if (kind === 'pad') { // warm strings: detuned saws, softened, looped from 0.5 s to 3.5 s (the loop is crossfaded in)
    const s = 4, parts = [-11, -5, 0, 4, 9, 13].map((c, k) => saw(f * 2 ** (c / 1200), s, k * 1.3));
    const y = biquad(mix(...parts.map((p) => [p, 0.3])), 'lp', 1400, 0.6), L = 3 * SR, X = 0.4 * SR, a = 0.5 * SR;
    for (let i = 0; i < X; i++) { const k = i / X; y[a + L - X + i] = y[a + L - X + i] * (1 - k) + y[a - X + i] * k; } // the end of the loop flows into its start
    return y.slice(0, a + L);
  }
  if (kind === 'mallet') { // marimba-ish: three partials, the high ones gone almost at once
    const s = 1.4; return env(mix(...[[1, 0.5, 1], [3.93, 0.06, 0.35], [9.2, 0.015, 0.2]].map(([r, tau, g]) => [buf(s).map((_, i) => Math.sin((TAU * f * r * i) / SR) * Math.exp(-i / SR / tau)), g])), (t) => Math.min(1, t / 0.001));
  }
  if (kind === 'coin') { // a coin: a bright square-ish ping that flicks up a fourth, the way coins have always sounded
    const s = 0.45, y = buf(s); let ph = 0;
    for (let i = 0; i < y.length; i++) { const t = i / SR; ph += (TAU * f * (t < 0.055 ? 1 : 4 / 3)) / SR; const sq = Math.sin(ph) + Math.sin(3 * ph) / 3 + Math.sin(5 * ph) / 6; y[i] = sq * Math.min(1, t / 0.001) * Math.exp(-Math.max(0, t - 0.055) / 0.12); }
    return fadeOut(biquad(y, 'lp', 7000), 0.02);
  }
  if (kind === 'bell') { const s = 2.2; return env(mix(...[[1, 1.2, 1], [2.76, 0.4, 0.4], [5.4, 0.15, 0.25], [8.9, 0.05, 0.15]].map(([r, tau, g]) => [buf(s).map((_, i) => Math.sin((TAU * f * r * i) / SR) * Math.exp(-i / SR / tau)), g])), (t) => Math.min(1, t / 0.001)); }
  // pluck: a bright saw lead that closes quickly, for hooks
  const s = 1.2; return fadeOut(env(biquad(mix([saw(f, s), 0.6], [saw(f * 1.004, s, 1), 0.5]), 'lp', (t) => 900 + 5000 * Math.exp(-t / 0.08), 1.4), decay(0.5, 0.002)), 0.05);
}

// The crowd: a few hundred hands clapping at their own pace, and a roar of voices that swells and settles.
function crowd(secs, cheer) {
  const y = buf(secs);
  for (let p = 0; p < 160; p++) {
    let t = (rnd() + 1) / 2 * 0.25; const rate = 3.5 + (rnd() + 1) / 2 * 3, tone = 900 + (rnd() + 1) / 2 * 2500, clap = env(biquad(noise(0.03), 'bp', tone, 1.5), decay(0.006, 0.0005)), g = 0.3 + (rnd() + 1) / 2 * 0.7;
    while (t < secs - 0.05) { const at = Math.round(t * SR), fall = Math.min(1, (secs - t) / (secs * 0.6)); for (let i = 0; i < clap.length && at + i < y.length; i++) y[at + i] += clap[i] * g * fall; t += (1 / rate) * (0.85 + (rnd() + 1) / 2 * 0.3); }
  }
  if (!cheer) return fadeOut(norm(y, 0.7), 0.2);
  const roar = env(biquad(biquad(noise(secs), 'bp', 700, 0.7), 'lp', 2500), (t) => Math.min(1, t / 0.25) * Math.exp(-Math.max(0, t - 0.5) / 1.2) * (0.8 + 0.2 * Math.sin(t * 9)));
  const whoo = buf(secs); // a handful of voices: "whoo!", each sliding up then down
  for (let v = 0; v < 14; v++) {
    const start = (rnd() + 1) / 2 * 0.4, len = 0.7 + (rnd() + 1) / 2 * 0.8, f0 = 260 + (rnd() + 1) / 2 * 300; let ph = 0;
    for (let i = Math.round(start * SR); i < Math.min(whoo.length, (start + len) * SR); i++) { const k = (i / SR - start) / len, f = f0 * (1 + 0.5 * Math.sin(k * Math.PI)) * (1 + 0.01 * Math.sin(i / SR * 30)); ph += (TAU * f) / SR; whoo[i] += (Math.sin(ph) + 0.3 * Math.sin(2 * ph) + 0.15 * Math.sin(3 * ph)) * Math.sin(k * Math.PI) ** 2 * 0.12; }
  }
  return fadeOut(norm(mix([norm(y, 1), 0.6], [norm(roar, 1), 0.45], [biquad(whoo, 'lp', 2200), 0.6]), 0.8), 0.3);
}

const index = { kit: [], tones: {} };
const save = (name, x, peak = 0.9) => {
  writeFileSync(tmp, Buffer.from(norm(x, peak).buffer));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', tmp, '-c:a', 'libvorbis', '-q:a', '4', '-serial_offset', '1', '-fflags', '+bitexact', join(out, `${name}.ogg`)]);
};
for (const [name, make] of Object.entries(kit)) { save(name, make()); index.kit.push(name); }
save('applause', crowd(3.5, false)); save('cheer', crowd(3.2, true)); index.kit.push('applause', 'cheer');
for (const [kind, roots] of Object.entries(tones)) { for (const m of roots) save(`${kind}${m}`, voice(kind, m), 0.8); index.tones[kind] = roots; }
index.loop = { pad: [0.5, 3.5] };
rmSync(tmp);
writeFileSync(join(out, 'band.json'), JSON.stringify(index));
console.log(index);
