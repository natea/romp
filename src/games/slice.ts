// Slice — fruit-slicer with real fruit. A cut is a real cut: the model is split along the line of your swipe
// (two clipped copies of the same mesh), the halves tumble apart and the flesh-coloured cut faces turn to the camera.
//
// Three modes. Arcade: 60 seconds that build — singles, then fans and stacks, then a twist, a frenzy, and a giant melon
// to hammer when the clock hits zero; glowing bananas are power-ups. Classic: three lives, a dropped fruit or a bomb
// costs one, and it only gets faster. Zen: 90 slow seconds with nothing to fear — a cool-down.
// Two players are a team by default (one score, a multiplier as strong as the weaker streak, a bonus for cutting in
// sync) or rivals. Either way each player is quietly helped when fruit keeps getting past them: never shown, never said.
import { Quat, Vec3, type Entity } from 'playcanvas';
import { hardness } from '../meta.ts';
import { probe } from '../pose.ts';
import { backdrop, fitted, flat, node, setClip, shapes, show, tint } from '../engine.ts';
import { BOMB_TIP, cuttable, makeBomb, makeFruit } from '../fruit.ts';
import { blades, faceOf, fleshLook, juice as makeJuice, type Inside } from '../juice.ts';
import { H, PLAYER_COLORS, bestLine, bursts as makeBursts, chordQuest, comboText, divider, hands as makeHands, hitSound, hitStop, music, round, say, scoreHud, segDist, sfx, swept, zoneHalf, zoneX, type Game, type StageHand } from '../kit.ts';

const R = 0.75, GRAVITY = -9, FRENZY = 10, FINALE = 4.5, DEG = 180 / Math.PI;
const SLICE_SPEED = 5, CRIT_SPEED = 12.5; // stage units/s a hand must move to cut, and to cut hard — tune on device
// Each fruit's inside: flesh, rind, pith and pips, and the colour of its juice (see src/juice.ts).
const FRUIT: ({ url: string; size: number } & Inside)[] = [
  { url: 'apple', size: 2, flesh: '#fff1c2', rind: '#c81e2c', pith: '#fff1c2', seed: '#3b1d0c', juice: '#ffd21f', style: 1, rindW: 0.035, pithW: 0 },
  { url: 'orange', size: 2, flesh: '#ff9418', rind: '#f26b00', pith: '#fff0d4', seed: '#fff0d4', juice: '#ff8a00', style: 2, rindW: 0.04, pithW: 0.05 },
  { url: 'watermelon', size: 2.6, flesh: '#ff2d55', rind: '#16602a', pith: '#e9f7c9', seed: '#1a0d0a', juice: '#ff1f4b', style: 3, rindW: 0.05, pithW: 0.07 },
  { url: 'pear', size: 2.2, flesh: '#fbf1bf', rind: '#9ac23c', pith: '#fbf1bf', seed: '#3b1d0c', juice: '#d9e85a', style: 1, rindW: 0.035, pithW: 0 },
  { url: 'lemon', size: 1.8, flesh: '#ffe23a', rind: '#ffcf00', pith: '#fffbe2', seed: '#fffbe2', juice: '#ffe600', style: 2, rindW: 0.04, pithW: 0.05 },
  { url: 'kiwi', size: 1.9, flesh: '#7cc832', rind: '#6b4a26', pith: '#f4f1c8', seed: '#140d06', juice: '#8fd43a', style: 6, rindW: 0.03, pithW: 0 },
  { url: 'pineapple', size: 2.8, flesh: '#f2cf55', rind: '#9a6a14', pith: '#fff2b8', seed: '#000000', juice: '#ffc400', style: 4, rindW: 0.05, pithW: 0 },
  { url: 'strawberry', size: 1.7, flesh: '#ff3d5e', rind: '#d80f2e', pith: '#ffd0da', seed: '#ffe066', juice: '#ff1744', style: 5, rindW: 0.03, pithW: 0 },
];
const RULES = {
  '': { length: 60, lives: 0, bombs: true, powers: true, finale: true, gravity: 1, music: 'arcade' },
  classic: { length: Infinity, lives: 3, bombs: true, powers: false, finale: false, gravity: 1, music: 'arcade' },
  zen: { length: 90, lives: 0, bombs: false, powers: false, finale: false, gravity: 0.55, music: 'calm' },
} as const;
// Power-ups are bananas with a coloured halo. Each changes what the next few seconds feel like.
const POWERS = { frenzy: { hex: '#f472b6', name: 'Frenzy!', time: 5 }, double: { hex: '#fde047', name: 'Double points!', time: 8 }, freeze: { hex: '#7dd3fc', name: 'Freeze!', time: 5 } } as const;
type Power = keyof typeof POWERS;
// The dice for what is thrown, and when. tools/gauntlet/steady.mjs loads them, so two builds can be shown the same round.
const chance = (): number => (window as unknown as { __chance?: () => number }).__chance?.() ?? Math.random();
const v = new Vec3(), ax = new Vec3(), q = new Quat(), turn = new Quat(), spin = new Quat(), rot = new Quat();

type Kind = 'fruit' | 'star' | 'bomb' | 'power';
type Half = { obj: Entity; face: ReturnType<typeof faceOf>; nx: number; ny: number; x: number; y: number; vx: number; vy: number };
type Piece = {
  state: 'off' | 'wait' | 'whole' | 'cut'; kind: Kind; flesh: string; power: Power; zone: number; wait: number; x: number; y: number; vx: number; vy: number; spin: number; age: number; rx: number; ry: number;
  whole: Entity; halo: Entity | null; halves: Half[]; along: Vec3; base: Quat;
};
// A launch: where across the zone (-1..1), how long after the phrase starts, how hard (1 = normal), what, how fast it
// drifts across (in half-zones a second; left out, it leans gently inward), and whether it flies exactly (a shape in the
// air has to hold its shape).
type Shot = { at: number; delay: number; lift?: number; kind?: Kind; drift?: number; exact?: boolean };
const side = () => (chance() < 0.5 ? 1 : -1), somewhere = (reach: number) => (chance() * 2 - 1) * reach;
// Phrases are the vocabulary of a round: written by hand so that each one invites a particular swing.
const PHRASES: Record<string, () => Shot[]> = {
  single: () => [{ at: somewhere(0.8), delay: 0 }],
  pair: () => { const x = 0.3 + chance() * 0.4; return [{ at: -x, delay: 0 }, { at: x, delay: 0.08 }]; }, // one for each hand
  trio: () => { const d = side(); return [-0.5, 0, 0.5].map((x, k) => ({ at: x * d, delay: k * 0.22 })); }, // one, two, three
  dare: () => { const x = somewhere(0.4); return [{ at: x - 0.35, delay: 0 }, { at: x, delay: 0.05, kind: 'bomb' }, { at: x + 0.35, delay: 0.1 }]; }, // fruit either side of a bomb
  bomb: () => { const x = side() * (0.3 + chance() * 0.4); return [{ at: x, delay: 0, kind: 'bomb' }, { at: -x, delay: 0.15 }]; }, // a bomb, and somewhere better to swing
  star: () => { const x = somewhere(0.5); return [{ at: x, delay: 0, kind: 'star', lift: 1.15 }, { at: x > 0 ? x - 0.7 : x + 0.7, delay: 0.2 }]; },
  // Set pieces: a shape hangs in the air for a moment, and one good swing takes all of it.
  fan: () => { const d = side(); return [-0.8, -0.4, 0, 0.4, 0.8].map((x, k) => ({ at: x * d, delay: k * 0.13 })); }, // one long sweep across
  row: () => [-0.72, -0.36, 0, 0.36, 0.72].map((x) => ({ at: x, delay: 0, drift: 0, exact: true, lift: 1.02 })), // a level line: straight through it
  slope: () => { const d = side(); return [0, 1, 2, 3].map((k) => ({ at: (k * 0.32 - 0.48) * d, delay: 0, drift: 0, exact: true, lift: 0.86 + k * 0.09 })); }, // a staircase: one diagonal slash
  stack: () => { const x = somewhere(0.55); return [1.14, 1.04, 0.93, 0.81].map((lift) => ({ at: x, delay: 0, lift, drift: 0, exact: true })); }, // a column: one slash down
  fountain: () => [-0.4, -0.2, 0, 0.2, 0.4].map((x, k) => ({ at: x * 0.5, delay: 0, drift: x * 0.5, exact: true, lift: k % 2 ? 1.1 : 0.95 })), // out of one spot, opening like a hand
  cross: () => [0, 1, 2].flatMap((k) => [-1, 1].map((d) => ({ at: d * 1.02, delay: k * 0.16, drift: -d * (0.68 - k * 0.09), exact: true, lift: 1.04 }))), // from both sides, meeting in the middle
  geyser: () => [...[-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75].map((x) => ({ at: x, delay: Math.abs(x) * 0.3, drift: 0, exact: true, lift: 1.12 - Math.abs(x) * 0.22 })), ...[-0.4, 0, 0.4].map((x) => ({ at: x, delay: 0.45, drift: 0, exact: true, lift: 0.95 }))], // all of it, at once
};
// What a round is made of, by act: teach, develop, twist, frenzy. Each act runs in waves: a few small phrases that build,
// then a set piece, then a breath. `floor`: how many fruit to keep in the air. The moment a quick player clears the
// board below it the next phrase comes, so nobody waits; a slower one is not buried, as nothing hurries while plenty is up.
// `gap`: seconds to the next phrase if nobody cuts. `build`: small phrases before each set piece. Weights, never a script.
type Act = { until: number; floor: number; gap: number; build: number; mix: [string, number][]; crest: [string, number][] };
const ACTS: Act[] = [
  { until: 0.15, floor: 1, gap: 1.25, build: 3, mix: [['single', 3], ['pair', 4]], crest: [['trio', 1], ['row', 1]] },
  { until: 0.55, floor: 2, gap: 1.3, build: 3, mix: [['single', 3], ['pair', 4], ['trio', 2], ['bomb', 2], ['star', 1]], crest: [['row', 2], ['slope', 2], ['stack', 2], ['fan', 1], ['fountain', 2]] },
  { until: 0.83, floor: 3, gap: 1.15, build: 3, mix: [['single', 2], ['pair', 4], ['trio', 3], ['dare', 2], ['bomb', 1], ['star', 1]], crest: [['cross', 3], ['row', 1], ['slope', 2], ['stack', 2], ['fountain', 2]] },
  { until: 1, floor: 6, gap: 0.5, build: 1, mix: [['pair', 3], ['trio', 3], ['star', 1]], crest: [['cross', 3], ['fountain', 3], ['row', 2], ['slope', 1], ['stack', 1]] },
];
const pick = <T,>(mix: [T, number][]) => { let r = chance() * mix.reduce((a, [, w]) => a + w, 0); return mix.find(([, w]) => (r -= w) < 0)![0]; };

export default async function slice({ n, stage, mode, team, best, onEnd, hud, scene, cleanup }: Game) {
  const hard = hardness(stage), rules = RULES[mode as keyof typeof RULES] ?? RULES[''], length = rules.length;
  const [fruit, bomb, star, banana] = await Promise.all([
    FRUIT.map((f) => makeFruit(f.url, R * f.size)), makeBomb(R * 1.8), fitted('/assets/kit/star.glb', R * 1.8), fitted('/assets/food/banana.glb', R * 2.4),
  ]);
  backdrop(scene, 'dojo');
  document.querySelector('.stage')?.classList.add('slice', ...(rules.lives ? ['lives'] : [])); // the HUD's Slice look (ui.css)
  const juice = makeJuice(scene.root), insides = FRUIT.map((f) => fleshLook(f));
  const haloMesh = shapes.ring(1.05, 1.3, 40), haloLook = flat('#ffffff', { opacity: 0.85 });
  const add = (e: Entity) => { scene.root.addChild(e); e.enabled = false; return e; };

  const pieces: Piece[] = Array.from({ length: n === 2 ? 63 : 49 }, (_, i) => { // enough fruit for the geyser while the last set piece is still falling
    const kind: Kind = i % 7 === 4 ? 'bomb' : i % 7 === 5 ? 'star' : i % 7 === 6 ? 'power' : 'fruit', type = i % FRUIT.length;
    const whole = add((kind === 'bomb' ? bomb : kind === 'star' ? star : kind === 'power' ? banana : fruit[type]).clone() as Entity);
    const halo = kind === 'power' ? node(scene.root, haloMesh, haloLook) : null;
    if (halo) halo.enabled = false;
    // Each half is the whole model again, with its own material clipped by its own plane.
    const halves = kind !== 'fruit' ? [] : [0, 1].map(() => {
      const obj = add(fruit[type].clone() as Entity);
      cuttable(obj, insides[type]);
      return { obj, face: faceOf(obj, R * FRUIT[type].size * 0.42), nx: 0, ny: 0, x: 0, y: 0, vx: 0, vy: 0 };
    });
    return { state: 'off', kind, flesh: FRUIT[type].juice, power: 'frenzy', zone: 0, wait: 0, x: 0, y: 0, vx: 0, vy: 0, spin: 0, age: 0, rx: 0, ry: 0, whole, halo, halves, along: new Vec3(), base: new Quat() };
  });
  // The finale: one giant melon per zone (one between you, as a team) that takes every hit you can land before it bursts.
  const melons = (rules.finale ? (team ? [0] : Array.from({ length: n }, (_, p) => zoneX(n, p))) : []).map((x) => {
    const e = add(fruit[2].clone() as Entity);
    return { e, x, y: -H, hits: 0, wobble: 0 };
  });
  if (!team) divider(scene, n);

  const g = {
    wave: [0, 1].map((z) => ({ next: z * 0.3, since: 9, rest: 0, beat: 0 })), geyser: [false, false], scores: [0, 0], combo: [0, 0], bestCombo: [0, 0], crits: [0, 0], bestSlash: [0, 0], cut: [0, 0], lives: rules.lives * (team ? 2 : 1) - (team && rules.lives ? 1 : 0),
    assist: [0, 0], // 0..1, how much each player is quietly being helped
    power: { frenzy: [0, 0], double: [0, 0], freeze: [0, 0] } as Record<Power, number[]>, powersLeft: 3, twist: '', lastCut: [-9, -9], lastCrit: [-9, -9], over: false, finale: false, rush: false,
    chain: [0, 1, 2, 3].map(() => ({ n: 0, until: 0, x: 0, y: 0 })), // per hand: fruit cut in one continuous swing
    inside: [0, 1, 2, 3].map(() => false), burst: -1,
  };
  // One big word at a time near a spot: a bigger moment replaces a smaller one, and a word never lands on another.
  let said = { t: -9, rank: 0, x: 0, y: 0 };
  const word = (rank: number, x: number, y: number, text: string, color: string, size: number, t: number) => {
    if (t - said.t < 0.7 && rank <= said.rank) return;
    hud.pop(x, y, text, color, 0, size); said = { t, rank, x, y };
  };
  // A streak that lands is an event: the clock catches its breath, the camera leans in, and the count slams into the middle.
  const cam = scene.camera.camera!, fov = cam.fov;
  let punch = 0;
  const event = (text: string, color: string, size: number, t: number) => {
    if (mode !== 'zen') { hitStop(150, 0.1); punch = 1; hud.shake(0.8); } // Zen stays calm
    word(5, 0, 1.2, text, color, size, t); bursts.burst(0, 1.2, 0.6, color, 46, 11);
  };
  cleanup(() => { cam.fov = fov; });
  const blade = blades(scene.root, Array.from({ length: n * 2 }, (_, i) => PLAYER_COLORS[i >> 1]));
  const hands = makeHands(scene, n, undefined, undefined, undefined, 0.45), bursts = makeBursts(scene.root), passed = bestLine(hud, best), chords = chordQuest({ hud, stage, cleanup }, length, 5);
  if (probe) Object.assign(window, { __slice: { pieces } }); // test hook: a headless probe watches every piece, every frame
  const total = () => (team ? g.scores[0] : Math.max(g.scores[0], g.scores[1]));
  const notes = () => Array.from({ length: n }, (_, p) => [g.bestSlash[p] >= 3 ? `Best slash: ${g.bestSlash[p]} fruit` : '', g.bestCombo[p] >= 5 ? `Longest combo ×${g.bestCombo[p]}` : '', g.crits[p] ? `${g.crits[p]} critical${g.crits[p] > 1 ? 's' : ''}` : '', chords.note()].filter(Boolean));
  const finish = () => { g.over = true; music.stop(); onEnd(team ? [g.scores[0], g.scores[0]] : g.scores.slice(0, n), notes()); };
  const tick = round(hud, length, finish, rules.finale ? FINALE : 0);
  music.start(rules.music, undefined, mode === 'zen' ? 0.5 : 0.3);
  // In a team the score is shared and multiplied by the weaker of the two streaks: you are as strong as your partner.
  const teamBoost = () => 1 + Math.min(10, Math.min(g.combo[0], g.combo[1])) / 10;
  const award = (p: number, points: number) => { g.scores[team ? 0 : p] += points * (g.power.double[team ? 0 : p] > 0 ? 2 : 1) * (team ? teamBoost() : 1); };
  const lose = (x: number) => { // Classic: a life gone
    if (!rules.lives || g.over) return;
    g.lives--; hud.flash('#ef4444'); hud.shake(1); sfx('error', { vol: 0.8 }); hud.pop(x, -H / 2 + 0.8, '−♥', '#ef4444');
    if (g.lives <= 0) { say('game_over'); finish(); }
  };

  // Low gravity: throws are gentler to match, so fruit hangs in view instead of sailing off the top.
  const MOON = 0.45; let moonNow = false; const moonlit = () => moonNow;
  // A fruit still worth swinging at: rising, hanging, or on its way. (One already falling past the hips is as good as gone.)
  const playable = (p: Piece, z: number) => p.zone === z && p.kind !== 'bomb' && (p.state === 'wait' || (p.state === 'whole' && (p.vy > 0 || p.y > -1)));
  const launch = (piece: Piece, z: number, shot: Shot) => {
    const at = shot.at, half = (team ? H * 0.8 : zoneHalf(n)) * 0.78, floaty = rules.gravity * (moonlit() ? MOON : 1), help = 1 - 0.18 * g.assist[z]; // helped players get slower, higher-hanging fruit
    Object.assign(piece, {
      state: 'wait', wait: shot.delay, zone: z, spin: chance() * 4 - 2, x: (team ? 0 : zoneX(n, z)) + at * half, y: -H / 2 - R,
      vx: (shot.drift !== undefined ? shot.drift * half * Math.sqrt(floaty) : -at * (0.4 + chance() * 0.8)) * help, vy: ((piece.kind === 'star' ? 11.5 : 10) + (shot.exact ? 0.8 : chance() * 1.6)) * (shot.lift ?? 1) * Math.sqrt(floaty) * (0.96 + 0.04 * help), rx: chance() * 360, ry: chance() * 360,
    });
    if (piece.kind === 'power') piece.power = (['frenzy', 'double', 'freeze'] as Power[])[Math.floor(chance() * 3)];
  };
  const take = (kind: Kind, bombsOk: boolean) => {
    const free = pieces.filter((p) => p.state === 'off' && p.kind === kind);
    return kind === 'bomb' && !bombsOk ? undefined : free[Math.floor(chance() * free.length)];
  };

  return (rawDt: number) => {
    const real = Math.min(rawDt, 0.05), t = tick(rawDt);
    if (t === null || g.over) return;
    const bonus = chords.tick(real, t); // one piano: a team banks it once, rivals both get it
    for (let z = 0; z < (team ? 1 : n); z++) g.scores[z] += bonus;
    const ending = t >= length, progress = isFinite(length) ? Math.min(1, Math.max(0, t) / length) : Math.min(0.82, 0.17 + t / 140);
    const act = ACTS.find((a) => progress <= a.until) ?? ACTS[3], frenzy = mode === '' && t > length - FRENZY && !ending;

    if (frenzy && !g.rush) { g.rush = true; hud.banner('Final rush!', 1300); }
    // The twist: two-thirds through an Arcade round the rules bend for a while, and the stage says how.
    if (mode === '' && !g.twist && progress > 0.58) {
      g.twist = chance() < 0.5 ? 'moon' : 'storm';
      hud.banner(g.twist === 'moon' ? 'Low gravity!' : 'Bomb storm · double points!', 1800); sfx('zapThreeToneUp', { vol: 0.7 });
    }
    const twisting = g.twist && progress > 0.58 && progress < 0.83, moon = twisting && g.twist === 'moon', storm = twisting && g.twist === 'storm';
    moonNow = !!moon;

    for (let z = 0; z < n; z++) {
      const own = team ? 0 : z;
      for (const k of Object.keys(g.power) as Power[]) g.power[k][own] = Math.max(0, g.power[k][own] - real / (team ? n : 1));
      if (t < -0.3 || ending) continue; // the first fruit is already in the air on "Go!"
      const slow = real * (g.power.freeze[own] > 0 ? 0.4 : 1), w = g.wave[z], rush = g.power.frenzy[own] > 0, left = length - t;
      w.next -= slow; w.since += slow; w.rest -= slow;
      const up = pieces.reduce((k, p) => k + +playable(p, z), 0), help = g.assist[z];
      // Fewer at once for somebody who is struggling, one more for somebody on a roll; just one while the round catches its breath.
      const floor = mode === 'zen' ? 2 : w.rest > 0 ? 1 : rush ? 6 : Math.max(1, act.floor - (help > 0.5 ? 1 : 0) + (g.combo[z] >= 20 && act.floor > 1 ? 1 : 0)), cap = floor * 2 + (rush || frenzy ? 4 : 3) - Math.round(help * 2);
      const geyser = frenzy && left < 2.1 && !g.geyser[z]; // the last throw of the round: everything
      if (!geyser && !(up < floor && w.since > (w.rest > 0 || up ? 0.3 : 0.1)) && (w.next > 0 || up >= cap)) continue;
      const crest = !rush && w.beat >= act.build && !geyser;
      if (crest && up > 2 && w.since < 0.9) continue; // a set piece waits for a little room, so its shape can be read
      const pace = (mode === 'zen' ? 1.4 : 1) * (rules.lives ? Math.max(0.5, 1.1 - t / 200) : 1) / hard; // Classic only ever gets faster
      w.since = 0; w.next = (rush ? 0.45 : act.gap + chance() * 0.3) * pace;
      const name = geyser ? 'geyser' : rush ? pick([['fountain', 2], ['fan', 1], ['cross', 1], ['row', 1]]) : crest ? pick(act.crest) : storm && chance() < 0.45 ? (chance() < 0.6 ? 'dare' : 'bomb') : pick(act.mix);
      if (geyser) g.geyser[z] = true;
      if (crest) { w.beat = 0; w.rest = frenzy ? 0 : 1.1 * pace; w.next = (frenzy ? 0.8 : 1.5) * pace; } else w.beat++;
      // Now and then a power-up rides along instead (Arcade only, three a round, never in the last act).
      const power = rules.powers && g.powersLeft > 0 && progress > 0.2 && progress < 0.8 && !crest && !rush && chance() < 0.1;
      for (const shot of power ? [{ at: 0.35, delay: 0, kind: 'power' as Kind, lift: 1.1 }, { at: -0.35, delay: 0.1 }] : PHRASES[name]()) {
        const piece = take(shot.kind ?? 'fruit', rules.bombs && !rush && !frenzy && t > 6 && pieces.filter((p) => p.zone === z && p.kind === 'bomb' && (p.state === 'wait' || p.state === 'whole')).length < (storm ? 2 : 1));
        if (!piece) continue;
        if (piece.kind === 'power') g.powersLeft--;
        launch(piece, z, shot);
      }
    }

    const at = hands.update(real);
    blade.update(real, at);
    // ---- the finale: hammer the melon ------------------------------------------------------------------------------
    if (ending && rules.finale) {
      const into = t - length;
      if (!g.finale) { g.finale = true; hud.banner('Smash the melon!', 1500); say('final_round'); for (const pc of pieces) if (pc.state === 'wait') pc.state = 'off'; } // what is in the air falls away behind the melon
      melons.forEach((m, k) => {
        const rise = Math.min(1, into / 0.5), size = 2.6 + m.hits * 0.035;
        m.y = -H / 2 - 3 + rise * (H / 2 + 3 + 0.2);
        m.wobble = Math.max(0, m.wobble - real * 6);
        if (show(m.e, g.burst < 0)) { m.e.setLocalPosition(m.x, m.y, 0); m.e.setLocalScale(size * (1 + m.wobble * 0.12), size * (1 - m.wobble * 0.1), size); m.e.setLocalEulerAngles(20, into * 40, Math.sin(into * 9) * 4); }
        at.forEach((h, i) => {
          if (team ? false : h.p !== k) return;
          const near = h.on && Math.hypot(h.x - m.x, h.y - m.y) < R * 3.4;
          // One hit per pass: the hand has to leave the melon (or stop) before it can score again. Flailing in place earns nothing.
          if (near && !g.inside[i] && h.speed > SLICE_SPEED && g.burst < 0 && rise === 1) {
            m.hits++; m.wobble = 1; award(h.p, 1);
            hitSound('impactSoft_heavy', Math.min(24, m.hits), 0.8); bursts.burst(h.x, h.y, 1, '#fb7185', 10, 9); hud.pop(h.x, h.y + 0.6, `+${m.hits}`, PLAYER_COLORS[h.p]);
            if (m.hits % 5 === 0) hud.shake(0.5);
          }
          g.inside[i] = near && h.speed > SLICE_SPEED * 0.5;
        });
      });
      if (g.burst < 0 && into > FINALE - 0.9) { // it goes off: everything it soaked up, at once, in slow motion
        g.burst = t; hitStop(420, 0.12); hud.flash('#fb7185'); hud.shake(2); sfx('impactPlate_heavy'); sfx('powerUp', { vol: 0.9 });
        for (const m of melons) { bursts.burst(m.x, m.y, 1, '#fb7185', 70, 14); bursts.burst(m.x, m.y, 1, '#166534', 30, 11); hud.pop(m.x, m.y + 1.4, `${m.hits} hits!`, '#fde047'); }
      }
    }

    // ---- cutting ---------------------------------------------------------------------------------------------------
    const cutBy = (h: StageHand, i: number, pc: Piece, t: number) => {
      const p = h.p, own = team ? 0 : p, crit = h.speed > CRIT_SPEED && mode !== 'zen'; // Zen has no jolts: no criticals, no hit-stop
      if (pc.kind === 'bomb') {
        hitStop(130);
        pc.state = 'off'; g.combo[p] = 0; g.assist[p] = Math.min(1, g.assist[p] + 0.15);
        if (rules.lives) lose(pc.x); else g.scores[own] = Math.max(0, g.scores[own] - 5);
        sfx('impactPlate_heavy'); sfx('lowDown', { vol: 0.6 }); hud.flash('#ef4444'); hud.shake(1.5); juice.blast(pc.x, pc.y, R * 0.9);
        if (!rules.lives) word(4, pc.x, pc.y, '−5', '#ef4444', 1.6, t);
        return;
      }
      if (pc.kind === 'power') {
        const power = POWERS[pc.power];
        pc.state = 'off'; g.power[pc.power][own] = power.time;
        hud.banner(power.name, 1300); hud.flash(power.hex); sfx('powerUp', { vol: 0.9 }); say('power_up'); hitStop(90);
        bursts.burst(pc.x, pc.y, 0.5, power.hex, 40, 10);
        return;
      }
      const points = (pc.kind === 'star' ? 5 : 1) * (storm ? 2 : 1) + (crit ? 1 : 0) + Math.floor(++g.combo[p] / 5);
      award(p, points);
      if (g.combo[p] % 10 === 0) event(`${g.combo[p]} HITS!`, '#ffd23f', 3.4, t);
      g.cut[p]++; g.bestCombo[p] = Math.max(g.bestCombo[p], g.combo[p]); g.assist[p] = Math.max(0, g.assist[p] - 0.04);
      hitSound(pc.kind === 'star' ? 'powerUp' : crit ? 'impactPunch_heavy' : 'impactSoft_heavy', g.combo[p], crit ? 0.9 : 0.7);
      // (No hit-stop on ordinary cuts or criticals: a fast player lands several a second, and the game stuttered.
      // The clock only catches its breath for the rare things — a star, a power-up, a bomb, the melon going off.)
      if (crit) { g.crits[p]++; if (t - g.lastCrit[p] > 2.5) word(1, pc.x, pc.y + 0.6, 'Critical!', '#ffb020', 1.5, t); g.lastCrit[p] = t; } // one word per swing, not a pile of them
      if (pc.kind === 'star') hitStop(70);
      // One swing, several fruit: the chain stays open for a moment after each cut and pays when it closes.
      const chain = g.chain[i];
      chain.n = t < chain.until ? chain.n + 1 : 1; chain.until = t + 0.28; chain.x = pc.x; chain.y = pc.y;
      // Cutting within a breath of your partner: a team thing.
      if (team && t - g.lastCut[1 - p] < 0.35 && t - g.lastCut[p] > 0.35) { award(p, 2); hud.pop(0, pc.y, 'Sync! +2', '#fde047'); sfx('select', { vol: 0.5 }); }
      g.lastCut[p] = t;
      if (pc.kind === 'star') { pc.state = 'off'; bursts.burst(pc.x, pc.y, 0.5, '#fde047', 36, 9); hud.pop(pc.x, pc.y, '+5', '#fde047'); return; }
      // The cut: `along` is the swipe direction; each half keeps one side of the plane through the fruit's centre.
      const len = Math.hypot(h.x - h.px, h.y - h.py) || 1;
      pc.along.set((h.x - h.px) / len, (h.y - h.py) / len, 0);
      pc.base.copy(pc.whole.getLocalRotation());
      pc.state = 'cut'; pc.age = 0;
      pc.halves.forEach((half, k) => {
        const s = k ? -1 : 1, fling = crit ? 5 : 3.6;
        half.nx = -pc.along.y * s; half.ny = pc.along.x * s;
        // Apart from the first frame (a gap you can see), thrown clear of each other, and gone only when they have fallen out of sight.
        Object.assign(half, { x: pc.x + half.nx * 0.16, y: pc.y + half.ny * 0.16, vx: pc.vx + half.nx * fling, vy: Math.max(pc.vy * 0.4, 0) + half.ny * fling + 2.5 });
      });
      juice.cut(pc.x, pc.y, pc.along.x, pc.along.y, pc.flesh, crit, R * FRUIT[0].size * 0.5);
    };
    at.forEach((h, i) => {
      const chain = g.chain[i];
      if (chain.n && t >= chain.until) { // the swing is over: pay the chain
        if (chain.n >= 3) { award(h.p, chain.n); g.bestSlash[h.p] = Math.max(g.bestSlash[h.p], chain.n); if (chain.n >= 4) event(`${chain.n} FRUIT COMBO +${chain.n}`, '#ff4fd8', 2.8, t); else { word(2, chain.x, chain.y + 0.9, `${chain.n} Fruit Combo +${chain.n}`, '#ffe14d', 1.8, t); hud.shake(0.35); } sfx('confirmation', { vol: 0.6 }); }
        chain.n = 0;
      }
      if (t < 0 || ending || !h.on || h.speed < SLICE_SPEED) return;
      const reach = R * (1.25 + 0.4 * g.assist[h.p]);
      for (const pc of pieces) {
        // Fruit is judged kindly (anywhere along the last ~100ms of the swing); a bomb only if this very step went through its core.
        if (pc.state !== 'whole' || (!team && pc.zone !== h.p) || !(pc.kind === 'bomb' ? segDist(pc.x, pc.y, h.px, h.py, h.x, h.y) < R * 0.9 : swept(h, pc.x, pc.y, reach))) continue;
        cutBy(h, i, pc, t);
        if (g.over) return;
      }
    });

    // ---- everything in the air ---------------------------------------------------------------------------------------
    for (const pc of pieces) {
      const own = team ? 0 : pc.zone, dt = real * (g.power.freeze[own] > 0 ? 0.4 : 1), grav = GRAVITY * rules.gravity * (moon ? MOON : 1);
      if (pc.state === 'wait' && (pc.wait -= dt) <= 0) pc.state = 'whole';
      if (show(pc.whole, pc.state === 'whole')) {
        pc.vy += grav * dt; pc.x += pc.vx * dt; pc.y += pc.vy * dt;
        pc.rx += pc.spin * dt * DEG; pc.ry += pc.spin * dt * 0.7 * DEG;
        pc.whole.setLocalPosition(pc.x, pc.y, 0);
        if (pc.kind === 'bomb') { // a bomb only rocks, so its X faces you and its fuse stays up, fizzing
          const a = pc.rx * 0.3 * (Math.PI / 180), tip = R * 1.8 * BOMB_TIP;
          pc.whole.setLocalEulerAngles(0, 0, pc.rx * 0.3);
          juice.bomb(pc.x, pc.y, R * 0.9, pc.x - Math.sin(a) * tip, pc.y + Math.cos(a) * tip, dt);
        } else pc.whole.setLocalEulerAngles(pc.rx, pc.ry, 0);
        if (pc.y < -H / 2 - 2 * R && pc.vy < 0) { // dropped
          pc.state = 'off';
          if (pc.kind === 'fruit' && !ending) { g.combo[pc.zone] = 0; g.assist[pc.zone] = Math.min(1, g.assist[pc.zone] + 0.12); lose(pc.x); }
        }
      }
      if (pc.halo && show(pc.halo, pc.state === 'whole')) {
        const k = R * (1.15 + 0.12 * Math.sin(t * 9));
        pc.halo.setLocalPosition(pc.x, pc.y, -0.2); pc.halo.setLocalScale(k, k, 1); tint(pc.halo, POWERS[pc.power].hex);
      }
      if (pc.state === 'cut' && (pc.age += dt) > 0.4 && pc.halves.every((h) => h.y < -H / 2 - 2 * R || Math.abs(h.x) > 10)) pc.state = 'off';
      // Each half swings open about the line of the cut, so its cut face rolls round towards the camera at three-quarters
      // (face and dome of skin both showing), then keeps tumbling and spinning as it falls, so it reads as a solid piece.
      const open = Math.min(0.8, pc.age * 3.2) + Math.max(0, pc.age - 0.25) * 1.1;
      pc.halves.forEach((half, k) => {
        const on = pc.state === 'cut';
        show(half.obj, on);
        if (!on) return;
        half.vy += GRAVITY * rules.gravity * 1.3 * dt; half.x += half.vx * dt; half.y += half.vy * dt;
        half.obj.setLocalPosition(half.x, half.y, 0);
        spin.setFromEulerAngles(0, 0, pc.age * (k ? 1 : -1) * (70 + 50 * Math.abs(pc.spin)));
        q.copy(spin).mul(turn.setFromAxisAngle(pc.along, (k ? open : -open) * DEG));
        half.obj.setLocalRotation(rot.copy(q).mul(pc.base));
        q.transformVector(v.set(half.nx, half.ny, 0), v); // the plane's normal, turned with the half
        setClip(half.obj, v.x, v.y, v.z, -(v.x * half.x + v.y * half.y));
        q.transformVector(ax.set(pc.along.x, pc.along.y, 0), ax);
        half.face.set(half.x, half.y, ax.x, ax.y);
      });
    }
    punch = Math.max(0, punch - real * 2.2); cam.fov = fov * (1 - 0.09 * Math.sin(Math.min(1, punch) * Math.PI / 2));
    juice.update(real);
    bursts.update(real);
    passed(total());
    music.intensity(mode === 'zen' ? 0.35 : frenzy || ending ? 1 : 0.3 + Math.max(g.combo[0], g.combo[1]) / 16);
    if (rules.lives) hud('clock', '♥'.repeat(Math.max(0, g.lives)) || '0');
    scoreHud(hud, team ? 1 : n, g.scores);
    for (let p = 0; p < n; p++) {
      const own = team ? 0 : p, power = (Object.keys(POWERS) as Power[]).find((k) => g.power[k][own] > 0);
      hud.p('h', p, ending ? 'Hit it! Hit it!' : power ? `${POWERS[power].name.replace('!', '')} ${Math.ceil(g.power[power][own])}s` : frenzy && g.combo[p] < 5 ? 'Frenzy!' : team && teamBoost() > 1 ? `Team ×${teamBoost().toFixed(1)}` : comboText(g.combo[p]));
    }
  };
}
