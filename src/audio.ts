// Sound: CC0 samples (Kenney) for effects, an announcer voice, jingles, a sampled grand piano for the MIDI keyboard, and
// a band whose instruments are baked by tools/sound/band.mjs and arranged live here: layers come in as `music.intensity`
// rises, so the soundtrack builds with the play. In Chord Duel the band follows the pianist instead of a chord chart:
// every key pressed picks the chord the band plays (src/harmony.ts), so a single note sounds like a song and the band
// never sounds a note a semitone from one being held. Everything is scheduled on the AudioContext clock.
import { chordOf, clashes, harmonise, safeTones, type Chord } from './harmony.ts';

let ctx: AudioContext | undefined, glue: DynamicsCompressorNode, out: GainNode, musicBus: GainNode, harmBus: GainNode, drumBus: GainNode, fxBus: GainNode, voiceBus: GainNode, pianoBus: GainNode;
export function audio() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    // The last stage: a soft clipper. It has no look-ahead, so the piano (which skips the compressor) costs no delay at all.
    const clip = ctx.createWaveShaper(), curve = new Float32Array(1024);
    curve.forEach((_, i, a) => { const x = (i / (a.length - 1)) * 2 - 1, k = Math.abs(x); a[i] = Math.sign(x) * (k < 0.7 ? k : 0.7 + 0.3 * Math.tanh((k - 0.7) / 0.3)); });
    clip.curve = curve;
    clip.connect(ctx.destination);
    (out = ctx.createGain()).connect(clip);
    out.gain.value = 0.63; // about -16 LUFS across a round: loud enough for a TV, room left for the hits
    glue = ctx.createDynamicsCompressor(); // holds the band, effects and announcer together, and stops a pile-up of hits from clipping
    glue.threshold.value = -16; glue.ratio.value = 3; glue.attack.value = 0.004; glue.release.value = 0.2; glue.knee.value = 8;
    glue.connect(out);
    (musicBus = ctx.createGain()).connect(glue);
    (drumBus = ctx.createGain()).connect(musicBus);
    (harmBus = ctx.createGain()).connect(musicBus);
    (fxBus = ctx.createGain()).connect(glue);
    (voiceBus = ctx.createGain()).connect(glue);
    (pianoBus = ctx.createGain()).connect(out);
    musicBus.gain.value = 0.55; fxBus.gain.value = 0.9; pianoBus.gain.value = 1.3;
  }
  return ctx;
}

// ?sim: a log of every pitched note, band and piano, so tools can check timing and clashes from what was really played.
type Entry = { t: number; end: number; who: string; midi: number };
const logging = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sim');
const log: Entry[] = [];
const logNote = (t: number, end: number, who: string, midi: number) => { const e = { t, end, who, midi }; if (logging && log.length < 20000) log.push(e); return e; };
// …and a meter on the piano and the band: level in four bands of the spectrum, ten times a second (for masking).
const meter: { t: number; piano: number[]; band: number[] }[] = [];
function startMeter() {
  const c = audio(), taps = [pianoBus, musicBus].map((bus) => { const a = c.createAnalyser(); a.fftSize = 2048; a.smoothingTimeConstant = 0; bus.connect(a); return a; }), bins = new Float32Array(1024);
  const bands = [[250, 500], [500, 1000], [1000, 2000], [2000, 4000]], hzPerBin = c.sampleRate / 2048;
  setInterval(() => {
    if (c.state !== 'running' || meter.length > 5000) return;
    const [piano, band] = taps.map((a) => { a.getFloatFrequencyData(bins); return bands.map(([lo, hi]) => { let e = 0; for (let i = Math.round(lo / hzPerBin); i < hi / hzPerBin; i++) e += 10 ** (bins[i] / 10); return 10 * Math.log10(e + 1e-12); }); });
    meter.push({ t: c.currentTime, piano, band });
  }, 100);
}
if (logging) Object.assign(window, { __sound: { log, meter, startMeter, ctx: () => ctx, music: () => m } });

const buffers = new Map<string, AudioBuffer[]>();
const fetchBuffer = async (url: string, rate?: number) => {
  const data = await (await fetch(url)).arrayBuffer();
  return rate ? new OfflineAudioContext(1, 1, rate).decodeAudioData(data) : audio().decodeAudioData(data);
};
type Band = { kit: string[]; tones: Record<string, number[]>; loop: Record<string, [number, number]> };
let band: Band | undefined;
const kit = new Map<string, AudioBuffer>(), tones = new Map<string, { root: number; buffer: AudioBuffer }[]>();
export async function loadAudio() {
  const index: Record<string, string[]> = await (await fetch('/assets/audio.json')).json();
  await Promise.all([
    ...Object.entries(index).map(async ([family, files]) => buffers.set(family, await Promise.all(files.map((f) => fetchBuffer(`/assets/${f}`))))),
    (async () => {
      const b: Band = await (await fetch('/assets/band/band.json')).json();
      await Promise.all([
        ...b.kit.map(async (name) => kit.set(name, await fetchBuffer(`/assets/band/${name}.ogg`))),
        ...Object.entries(b.tones).map(async ([kind, roots]) => tones.set(kind, await Promise.all(roots.map(async (root) => ({ root, buffer: await fetchBuffer(`/assets/band/${kind}${root}.ogg`) }))))),
      ]);
      band = b;
    })(),
  ]);
}

// A synth blip: the fallback while samples are still decoding.
export function blip(freq: number, dur = 0.08, type: OscillatorType = 'sine', at = audio().currentTime, vol = 0.15, bus: AudioNode = fxBus) {
  const o = audio().createOscillator(), g = audio().createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  o.connect(g).connect(bus);
  o.start(at);
  o.stop(at + dur);
}

// A swing through the air: filtered noise, swept upward, louder and brighter the harder the swing. Played the instant
// a fast hand is seen — before it has hit anything — so every movement the player makes is answered straight away.
let noise: AudioBuffer | undefined;
function whiteNoise() {
  if (!noise) { noise = audio().createBuffer(1, audio().sampleRate, audio().sampleRate); noise.getChannelData(0).forEach((_, i, a) => (a[i] = Math.random() * 2 - 1)); }
  return noise;
}
export function whoosh(power = 0.5) {
  const c = audio(), at = c.currentTime, dur = 0.16;
  const src = c.createBufferSource(), bandpass = c.createBiquadFilter(), g = c.createGain();
  src.buffer = whiteNoise();
  bandpass.type = 'bandpass'; bandpass.Q.value = 1.2;
  bandpass.frequency.setValueAtTime(500 + 500 * power, at);
  bandpass.frequency.exponentialRampToValueAtTime(1800 + 2200 * power, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.1 + 0.22 * power, at + 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(bandpass).connect(g).connect(fxBus);
  src.start(at); src.stop(at + dur);
}

// Play one of a family's samples at random, slightly re-pitched each time so repeats never sound machine-gunned.
export function sfx(family: string, { vol = 0.8, rate = 1, jitter = 0.08 } = {}) {
  if (family === 'confirmation' && band && m.style) { const at = audio().currentTime; chime(2, vol * 0.2, 'bell', at); chime(4, vol * 0.2, 'bell', at + 0.07); return 0.3; } // "yes!" in the band's key
  const set = buffers.get(family);
  if (!set) return false;
  const src = audio().createBufferSource(), g = audio().createGain();
  src.buffer = set[Math.floor(Math.random() * set.length)];
  src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
  g.gain.value = vol;
  src.connect(g).connect(fxBus);
  src.start();
  return src.buffer.duration / rate;
}

// ---- The piano -----------------------------------------------------------------------------------------------------
// A sampled grand (Salamander, every minor third, a soft and a hard layer blended by how hard the key is struck). A note
// sounds from the instant its key goes down: no fade-in, no silence at the head of the sample, no compressor look-ahead.
// It dies away as the string does while the key is held, and is damped when the key comes up, unless the sustain pedal
// is down. The top keys have no dampers, as on a real piano. Until the samples arrive, a small synth stands in.
type Key = { gain: GainNode; srcs: (AudioBufferSourceNode | OscillatorNode)[]; note: number; down: boolean; at: number; log: Entry };
const keys: Key[] = [];
let grand: { notes: number[]; soft: AudioBuffer[]; hard: AudioBuffer[] } | undefined, grandLoading: Promise<void> | undefined, pedal = false;
export function loadPiano() {
  return (grandLoading ??= (async () => {
    const index: { notes: number[]; rate: Record<number, number> } = await (await fetch('/assets/piano/piano.json')).json();
    const layer = (tag: string) => Promise.all(index.notes.map((n) => fetchBuffer(`/assets/piano/${n}${tag}.ogg`, index.rate[n])));
    const [soft, hard] = await Promise.all([layer('s'), layer('h')]);
    grand = { notes: index.notes, soft, hard };
  })().catch((err) => { console.warn('piano samples unavailable', err); grandLoading = undefined; }));
}
const DAMPERLESS = 89; // F6 and up ring on
function damp(k: Key, at: number, tau?: number) {
  k.down = false;
  const t = tau ?? (k.note >= DAMPERLESS ? 1.5 : 0.05 + 0.1 * Math.max(0, (72 - k.note) / 51));
  if (k.gain.gain.cancelAndHoldAtTime) k.gain.gain.cancelAndHoldAtTime(at); else k.gain.gain.cancelScheduledValues(at); // (Firefox has only the latter)
  k.gain.gain.setTargetAtTime(0, at, t);
  k.srcs.forEach((s) => { try { s.stop(at + t * 8); } catch { /* already stopped */ } });
  k.log.end = at + t * 3;
  keys.splice(keys.indexOf(k), 1);
}
export function pianoDown(note: number, velocity = 0.7) {
  const c = audio();
  for (const k of keys.filter((k) => k.note === note)) damp(k, c.currentTime, 0.04); // struck again: the old sound gives way
  if (c.state !== 'running') return; // paused: silent, and nothing saved up to sound on resume
  if (keys.length >= 40) damp(keys.find((k) => !k.down) ?? keys[0], c.currentTime, 0.03);
  const at = c.currentTime, v = Math.max(0.05, Math.min(1, velocity)), gain = c.createGain(), pan = c.createStereoPanner();
  pan.pan.value = Math.max(-0.5, Math.min(0.5, (note - 64) / 48));
  gain.connect(pan).connect(pianoBus);
  let srcs: Key['srcs'];
  if (grand) {
    const i = Math.max(0, Math.min(grand.notes.length - 1, Math.round((note - grand.notes[0]) / 3))), rate = 2 ** ((note - grand.notes[i]) / 12);
    const hard = Math.min(1, Math.max(0, (v - 0.2) / 0.7)) ** 1.2; // soft layer for gentle touches, hard for a strike, blended between
    srcs = ([[grand.soft[i], Math.cos((hard * Math.PI) / 2)], [grand.hard[i], Math.sin((hard * Math.PI) / 2)]] as const).filter(([, w]) => w > 0.02).map(([buffer, w]) => {
      const s = c.createBufferSource(), g = c.createGain();
      s.buffer = buffer; s.playbackRate.value = rate; g.gain.value = w;
      s.connect(g).connect(gain);
      s.start(at);
      return s;
    });
    gain.gain.setValueAtTime(0.55 + 0.45 * v, at);
  } else { // the stand-in: a triangle with a bright, quickly mellowing attack
    const f = hz(note), tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(Math.min(12000, f * (3 + 5 * v)), at);
    tone.frequency.setTargetAtTime(Math.min(9000, f * 2), at + 0.01, 0.35);
    tone.connect(gain);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.1 + 0.25 * v, at + 0.004);
    gain.gain.setTargetAtTime(0, at + 0.004, 1.6);
    srcs = ([['triangle', 1, 1], ['sine', 2, 0.3]] as const).map(([type, ratio, level]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.value = f * ratio; g.gain.value = level;
      o.connect(g).connect(tone);
      o.start(at);
      return o;
    });
  }
  keys.push({ gain, srcs, note, down: true, at, log: logNote(at, Infinity, 'piano', note) } as Key);
  heard(note);
}
export function pianoUp(note: number) {
  const c = audio();
  for (const k of keys.filter((k) => k.note === note && k.down)) { if (pedal) k.down = false; else damp(k, c.currentTime); }
  heard();
}
export function pianoPedal(down: boolean) {
  pedal = down;
  if (!down) for (const k of keys.filter((k) => !k.down)) damp(k, audio().currentTime);
}

// The announcer. Lines queue instead of talking over each other, and the music ducks under her.
let voiceFree = 0;
export function say(...lines: string[]) {
  for (const line of lines) {
    const set = buffers.get(`say_${line}`);
    if (!set) continue;
    const at = Math.max(audio().currentTime, voiceFree), src = audio().createBufferSource(), g = audio().createGain();
    src.buffer = set[0];
    g.gain.value = 1.1;
    src.connect(g).connect(voiceBus);
    src.start(at);
    voiceFree = at + set[0].duration + 0.05;
    musicBus.gain.setTargetAtTime(0.25, at, 0.05);
    musicBus.gain.setTargetAtTime(0.55, voiceFree, 0.3);
    if (CHEERS.includes(line)) crowd('cheer', 0.45);
    if (line === 'hurry_up') m.finale = true; // the last ten seconds: the whole band, now
    if (line === 'time_over' || line === 'game_over') m.ending = true; // the next stop() is the end of a round: finish on a chord
  }
}
const CHEERS = ['new_highscore', 'congratulations', 'you_win', 'level_up', 'mission_completed'];
// The rise into the end of a round: starts two seconds out, so it peaks as time runs out.
export const riser = () => { if (m.style) drum('riser', audio().currentTime, 0.3); };
export const jingle = (kind: 'win' | 'level') => sfx(`jingle_${kind}`, { vol: 0.9, jitter: 0 });
// The crowd: applause for a good moment, a cheer for a great one.
export const crowd = (kind: 'applause' | 'cheer', vol = 0.5) => { if (kit.has(kind)) drum(kind, audio().currentTime, vol, 1, fxBus); };

// ---- The band ------------------------------------------------------------------------------------------------------
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
type Tone = { src: AudioBufferSourceNode; g: GainNode; midi: number; at: number; end: number; log: Entry; pad: boolean };
const live: Tone[] = [];
function drum(name: string, at: number, vol: number, rate = 1, bus: AudioNode = drumBus) {
  const buffer = kit.get(name);
  if (!buffer) return;
  const src = audio().createBufferSource(), g = audio().createGain();
  src.buffer = buffer; src.playbackRate.value = rate; g.gain.value = vol;
  src.connect(g).connect(bus);
  src.start(at);
}
// One note on a pitched instrument: the nearest recording, replayed at the right speed. Tracked until it ends, so the
// band can take it back the moment it would clash with the piano.
function tone(kind: string, midi: number, at: number, dur: number, vol: number, { attack = 0.003, release = 0.08 } = {}) {
  const set = tones.get(kind);
  if (!set || !band) return;
  const near = set.reduce((a, b) => (Math.abs(b.root - midi) < Math.abs(a.root - midi) ? b : a)), src = audio().createBufferSource(), g = audio().createGain();
  src.buffer = near.buffer; src.playbackRate.value = 2 ** ((midi - near.root) / 12);
  const loop = band.loop[kind];
  if (loop) { src.loop = true; [src.loopStart, src.loopEnd] = loop; }
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + attack);
  g.gain.setTargetAtTime(0, at + dur, release);
  src.connect(g).connect(harmBus);
  src.start(at);
  src.stop(at + dur + release * 6);
  const end = at + dur + release * 3;
  live.push({ src, g, midi, at, end, log: logNote(at, end, kind, midi), pad: !!loop });
}
// Take notes back: those still to start never will, those sounding fade out in a few milliseconds.
function hush(which: (t: Tone) => boolean, tau = 0.012) {
  const now = audio().currentTime;
  for (let i = live.length - 1; i >= 0; i--) {
    const t = live[i];
    if (t.end <= now) { live.splice(i, 1); continue; }
    if (!which(t)) continue;
    live.splice(i, 1);
    if (t.at > now) { t.g.gain.cancelScheduledValues(0); t.g.gain.value = 0; t.log.end = t.log.t; }
    else { if (t.g.gain.cancelAndHoldAtTime) t.g.gain.cancelAndHoldAtTime(now); else t.g.gain.cancelScheduledValues(now); t.g.gain.setTargetAtTime(0, now, tau); t.log.end = now + tau * 3; }
    try { t.src.stop(Math.max(now, t.at) + tau * 8); } catch { /* stopped */ }
  }
}

// Styles. `prog`: one chord a bar, as [root above the tonic, shape]. `follow`: no chart; the pianist chooses.
type Shape = Parameters<typeof chordOf>[1];
type Style = { bpm: number; tonic: number; prog: [number, Shape][]; groove: 'four' | 'break' | 'half' | 'push'; hook?: number[]; follow?: boolean };
const THEMES = {
  run: { bpm: 128, tonic: 9, prog: [[0, 'min'], [8, 'maj'], [3, 'maj'], [10, 'maj']], groove: 'four', hook: [0, -1, 2, -1, 1, -1, 2, 3, 2, -1, 1, -1, 0, -1, -1, -1] },
  beat: { bpm: 104, tonic: 9, prog: [[0, 'min'], [8, 'maj'], [10, 'maj'], [7, 'min']], groove: 'break' },
  dance: { bpm: 122, tonic: 0, prog: [[0, 'maj'], [9, 'min'], [5, 'maj'], [7, 'maj']], groove: 'four', hook: [2, -1, 1, 0, -1, 1, -1, 2, 3, -1, 2, -1, 1, -1, -1, -1] },
  arcade: { bpm: 116, tonic: 7, prog: [[0, 'min'], [3, 'maj'], [10, 'maj'], [8, 'maj']], groove: 'break', hook: [2, -1, 3, -1, 2, 1, -1, 0, -1, -1, 1, -1, 2, -1, -1, -1] },
  calm: { bpm: 92, tonic: 2, prog: [[0, 'maj7'], [9, 'm7'], [5, 'maj7'], [7, 'dom7']], groove: 'half' },
  duel: { bpm: 100, tonic: 0, prog: [[0, 'maj']], groove: 'push', follow: true },
} satisfies Record<string, Style>;
export type Theme = keyof typeof THEMES;

// Patterns, one bar of sixteenths. Tiers: 0 the beat and a pad · 1 bass · 2 the full kit and the keys · 3 mallets and open hats · 4 everything.
const KICK = { four: [0, 4, 8, 12], break: [0, 7, 10], half: [0, 10], push: [0, 7, 8] };
const BASS = { four: [0, 2, 4, 6, 8, 10, 12, 14], break: [0, 3, 7, 10, 12], half: [0, 8, 14], push: [0, 3, 6, 8, 11, 14] };
const COMP = { four: [2, 6, 10, 14], break: [3, 6, 11, 14], half: [0], push: [3, 6, 10, 14] };
const m = {
  style: null as Style | null, start: 0, step: 0, target: 0.3, tier: 1, on: true, timer: 0, tonic: 0, chord: chordOf(0, 'maj') as Chord,
  held: [] as number[], expect: [] as number[], last: 60, keysAt: -Infinity, padChord: null as Chord | null, fill: false, finale: false, ending: false,
};
// Notes of a chord stacked upward from `lo`, each in the octave just above it.
const same = (a: Chord, b: Chord) => a.root === b.root && a.tones.join() === b.tones.join();
const stack = (pcs: number[], lo: number) => pcs.map((p) => lo + ((p - lo) % 12 + 12) % 12).sort((a, b) => a - b);
const tierOf = (v: number) => Math.max(0, Math.min(4, Math.round(v * 4 - 0.2)));

// The pianist pressed or let go: the band hears it. In Chord Duel this picks the chord; anywhere else the band's
// harmony steps aside while the piano plays, so a chord the game asked for never fights the band's chart.
function heard(pressed?: number) {
  if (!ctx) return;
  const now = ctx.currentTime;
  m.held = keys.filter((k) => k.down || pedal).map((k) => k.note);
  if (pressed !== undefined) { m.last = pressed; m.keysAt = now; }
  const style = m.style;
  if (!style) return;
  if (!style.follow) { harmBus.gain.setTargetAtTime(m.held.length ? 0.12 : 1, now + (m.held.length ? 0 : 0.6), m.held.length ? 0.02 : 0.4); return; }
  harmBus.gain.setTargetAtTime(m.held.length ? 0.8 : 1, now, 0.1); // a little room for the piano while it plays
  if (pressed === undefined || !m.on) return;
  const was = m.chord;
  m.chord = harmonise(m.held, m.tonic, pressed, m.chord);
  const ok = new Set(safeTones(m.chord, m.held));
  hush((t) => !ok.has(t.midi % 12) || m.held.some((h) => clashes(h, t.midi)), 0.005); // anything that would rub against the piano goes, now
  if (!same(m.chord, was) || !m.padChord) pad(now, true);
}
function pad(at: number, now = false) {
  const ok = safeTones(m.chord, [...m.held, ...m.expect]);
  hush((t) => t.pad, now ? 0.05 : 0.15);
  m.padChord = m.chord;
  const vol = m.tier >= 4 ? 0.09 : 0.07;
  for (const n of stack(ok, 64)) tone('pad', n, at, 60, vol, { attack: now ? 0.04 : 0.3, release: 0.3 });
}
const chordAt = (bar: number): Chord => { const s = m.style!; if (s.follow) return m.chord; const [r, shape] = s.prog[bar % s.prog.length]; return chordOf(m.tonic + r, shape); };

export const music = {
  get beat() { return m.style ? 60 / m.style.bpm : 0.5; },
  // `at` = the audio-clock moment of beat zero, so a game can lock its own timing to the music.
  start(theme: Theme, at = audio().currentTime + 0.1, intensity = 0.3) {
    m.ending = false; music.stop();
    const style: Style = THEMES[theme];
    Object.assign(m, { style, start: at, step: 0, target: intensity, tier: tierOf(intensity), on: true, tonic: style.tonic, chord: chordOf(style.tonic, style.prog[0][1]), padChord: null, fill: false, finale: false });
    m.timer = window.setInterval(schedule, 25);
    schedule();
  },
  // At the end of a round (after "time over") the band does not just stop: one last hit on the home chord, left to ring.
  stop() {
    clearInterval(m.timer);
    const s = m.style, end = m.ending;
    m.style = null; m.ending = false;
    if (!ctx) return;
    harmBus.gain.cancelScheduledValues(0); harmBus.gain.value = 1;
    const now = ctx.currentTime;
    if (!s) return; // already stopped: leave the last chord ringing
    if (!end || ctx.state !== 'running' || !band || !m.on) { hush(() => true, 0.2); return; }
    hush((t) => t.at > now + 0.005 || t.pad, 0.1);
    const c = s.follow ? m.chord : chordOf(m.tonic, s.prog[0][1]), ok = s.follow ? safeTones(c, m.held) : c.tones;
    drum('crash', now, 0.45); drum('kick', now, 0.95); drum('boom', now, 0.4);
    tone('bass', 31 + (((c.root - 31) % 12) + 12) % 12, now, 1.4, 0.34, { release: 0.5 });
    for (const n of stack(ok, 64)) { tone('ep', n, now, 1.6, 0.07, { release: 0.6 }); tone('pad', n + 12, now, 0.8, 0.06, { attack: 0.01, release: 0.9 }); }
  },
  intensity(v: number) { m.target = Math.max(0, Math.min(1, v)); },
  gate(on: boolean) { m.on = on; if (!on) hush(() => true, 0.03); else m.padChord = null; }, // Freeze: the band stops dead, and comes back in
  // Chord Duel: the notes the pianist is about to be asked for. The band leaves out anything that would rub against them,
  // so the moment they are played they land on a chord that already has room for them.
  expect(notes: number[]) {
    if (notes.length === m.expect.length && notes.every((n, i) => n === m.expect[i])) return;
    m.expect = notes;
    if (m.style?.follow && ctx) { const ok = new Set(safeTones(m.chord, [...m.held, ...notes])); hush((t) => !ok.has(t.midi % 12), 0.04); if (m.padChord) pad(ctx.currentTime + 0.05); }
  },
  // Chord Duel: the key being played (its home note, 0–11). The band moves with it; the pianist's next chord leads.
  key(tonic: number) {
    if (tonic === m.tonic) return;
    m.tonic = tonic;
    if (m.keysAt < m.start && !m.held.length) { m.chord = chordOf(tonic, 'maj'); m.padChord = null; } // not played yet: start at home
  },
};

// A chime on the band's own chord: rewards climb a ladder of chord tones, so a streak of them is a tune, never a clash.
export function chime(step: number, vol = 0.12, kind = 'bell', at = audio().currentTime) {
  if (!band) return blip(440 * 2 ** (Math.min(step, 24) / 12), 0.07, 'triangle', undefined, 0.06);
  const c = m.style ? chordAt(Math.floor(m.step / 16)) : chordOf(0, 'maj'), ok = m.style?.follow ? safeTones(c, [...m.held, ...m.expect]) : c.tones;
  const ladder = stack(ok.length ? ok : c.tones, 72), n = ladder[step % ladder.length] + 12 * Math.floor(step / ladder.length);
  tone(kind, n > 96 ? n - 12 * Math.ceil((n - 96) / 12) : n, at, 0.4, vol, { release: 0.4 }); // past the top, back down an octave: still a chord tone
}
// A pickup or a clear, as a game reports it (`combo`: how many in a row). Coins become a rising tune on the band's chord;
// clears keep their swoosh and add the next chord tone; every tenth in a row (every fifth clear) the crowd joins in.
// Returns false when there is nothing tuned for this sound, and the caller plays its own.
export function reward(family: string, combo: number, vol: number) {
  if (combo >= 10 && combo % 10 === 0) crowd(combo >= 20 ? 'cheer' : 'applause', 0.4);
  else if (family === 'phaseJump' && combo >= 5 && combo % 5 === 0) crowd('applause', 0.35);
  if (!band) return false;
  if (family === 'pepSound') { chime(Math.max(0, combo - 1), Math.min(0.2, vol * 0.3), 'coin'); return true; }
  if (family === 'phaseJump') { sfx(family, { vol, jitter: 0.02 }); chime(Math.min(combo, 12), vol * 0.2); return true; }
  return false;
}

function schedule() {
  const s = m.style;
  if (!s) return;
  const c = audio(), stepLen = 60 / s.bpm / 4;
  for (; m.start + m.step * stepLen < c.currentTime + 0.12; m.step++) {
    const at = m.start + m.step * stepLen, i = m.step % 16, bar = Math.floor(m.step / 16), late = at < c.currentTime;
    // The arrangement moves on bar lines: up a tier after a drum fill, down a tier at once.
    const want = tierOf(m.finale ? 1 : m.target);
    if (i === 0) {
      const was = m.tier;
      m.tier = want > m.tier && m.fill ? m.tier + 1 : Math.min(m.tier, want);
      m.fill = false;
      if (!s.follow) m.chord = chordAt(bar);
      if (m.tier > was && m.on && !late) { drum('crash', at, 0.35); if (m.tier >= 3) drum('boom', at, 0.4); }
      if (m.on && !late && (!s.follow ? true : !m.padChord) && (m.tier <= 1 || m.tier >= 4 || s.groove === 'half' || s.follow)) pad(at);
      else if (!s.follow && m.padChord) hush((t) => t.pad, 0.2);
    }
    if (i === 12 && want > m.tier) m.fill = true;
    if (!m.on || late) continue;
    const T = m.tier, g = s.groove, chord = m.chord, ok = s.follow ? safeTones(chord, m.held) : chord.tones, swing = s.groove === 'push' && i % 2 ? stepLen * 0.12 : 0, t = at + swing;
    const human = () => 0.9 + Math.random() * 0.2;
    // Drums
    if (m.fill && i >= 12) { drum(i % 2 ? 'snare' : 'tom', t, 0.35 + (i - 12) * 0.08, i < 14 ? 1.3 : 1); continue; }
    if ((T >= 2 ? KICK[g] : [0, 8]).includes(i)) drum('kick', t, 0.95);
    if (T >= 2 && (g === 'half' ? i === 8 : i === 4 || i === 12)) { drum('snare', t, 0.55 * human()); if (T >= 3 && g === 'four') drum('clap', t, 0.35); }
    if (T >= 3 && g === 'four' && i % 4 === 2) drum('open', t, 0.16 * human());
    else if (T >= 4 || (i % 2 === 0 && g !== 'half') || (g === 'half' && i % 4 === 2)) drum('hat', t, (i % 4 === 2 ? 0.3 : 0.18) * human() * (T ? 1 : 0.7));
    if (T >= 1 && T < 4 && g !== 'four') drum('shaker', t, (i % 4 === 2 ? 0.14 : 0.08) * human());
    if (!ok.length) continue;
    // Bass: the root, or the lowest safe note of the chord when the root would rub against the piano
    const root = ok.includes(chord.root) ? chord.root : ok[0], fifth = ok.includes((chord.root + 7) % 12) ? (chord.root + 7) % 12 : root;
    if (T >= 1 && BASS[g].includes(i)) {
      const low = 31 + ((root - 31) % 12 + 12) % 12, oct = T >= 4 && g === 'four' && i % 4 === 2 ? 12 : 0, n = g === 'push' && i === 11 ? 31 + ((fifth - 31) % 12 + 12) % 12 : low + oct;
      tone('bass', n, t, stepLen * (g === 'half' ? 6 : 1.6), 0.3 * human());
    }
    // Keys: short stabs high above the pianist's hands
    if (T >= 2 && COMP[g].includes(i)) for (const n of stack(ok, 70).slice(0, 4)) tone('ep', n, t, stepLen * (g === 'half' ? 8 : 1.2), (g === 'half' ? 0.06 : 0.05) * human());
    // Mallets: up the chord in eighths
    if (T >= 3 && i % 2 === 0) { const up = stack(ok, 79); tone('mallet', up[(i / 2 + bar) % up.length] + (i >= 8 && T >= 4 ? 12 : 0), t, stepLen * 2, 0.07 * human()); }
    // The hook, at full tilt
    if (T >= 4 && s.hook && s.hook[i] >= 0) { const up = stack(chord.tones, 69); tone('pluck', up[s.hook[i] % up.length] + 12 * Math.floor(s.hook[i] / up.length), t, stepLen * 1.5, 0.08); }
  }
}
