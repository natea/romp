// The one runnable check: `npm run check`. Fails if the input maths or the streak logic breaks.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { assignSlots, frameClock, standingY, handInZone, isAir, isLow, palm, leanOf, limbAngles, OneEuro, poseMatch, tuning } from './pose.ts';
import { ACTIONS, KEYS, SIZES, SKILLS, beatClock, beatsOf, course, cueOf, earOf, gapOf, puppet } from './duel.ts';
import { CHORDS, CHORD_TIME, chordEar, chordNotes, chordPrompts, isChord, spellChord } from './chords.ts';
import { CLEAR, audit, lensOf, nearest, overheadAt, roomAt } from './clear.ts';
import { summary, DAY_GOAL } from './stats.ts';
import { chordOf, clashes, harmonise, safeTones } from './harmony.ts';
import { STARS, STAGES, BADGES, badgesOf, bestStars, dailyChallenges, levelOf, sessionXp, starGoals, starsFor, unlockedStage, variantOf, xpOf } from './meta.ts';

// A body: shoulders 0.1 apart (camera frame, aspect 1) centred at cx, wrists wherever we put them.
const body = (cx: number, sw = 0.1, wrist = { x: cx, y: 0.5 }) => {
  const lm = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, z: 0, visibility: 1 }));
  lm[11] = { ...lm[11], x: cx + sw / 2 };
  lm[12] = { ...lm[12], x: cx - sw / 2 };
  for (const k of [15, 17, 19]) lm[k] = { ...lm[k], ...wrist }; // the whole hand: wrist and both knuckles
  return lm;
};

// Body-relative: the same reach reads the same wherever the player stands, however far back.
const reach = (cx: number, sw: number) => handInZone(body(cx, sw, { x: cx - sw, y: 0.5 }), 15, 1, 2).x;
assert.ok(Math.abs(reach(0.3, 0.1) - reach(0.7, 0.05)) < 1e-9);
assert.ok(Math.abs(reach(0.3, 0.1) - 1 / tuning.reachX[1]) < 1e-9); // camera-left = screen-right (mirror)
assert.equal(handInZone(body(0.5, 0.1, { x: 0, y: 0.5 }), 15, 1, 1).x, 1); // clamped to the zone

// Slots: biggest bodies play, screen-left is P1. Camera x is mirrored, so camera-right = screen-left.
const [p1, p2] = assignSlots([body(0.2), body(0.8), body(0.5, 0.02)], 1, 2);
assert.equal(p1[0].x, 0.8);
assert.equal(p2[0].x, 0.2);
assert.equal(assignSlots([body(0.2), body(0.8, 0.2)], 1, 1)[0][0].x, 0.8); // solo: the nearer person

// Lean: shoulders shifted toward camera-left = screen-right = positive. Standing straight = 0.
const leaning = body(0.5);
leaning[23] = { ...leaning[23], x: 0.55 };
leaning[24] = { ...leaning[24], x: 0.55 };
assert.ok(leanOf(leaning, 1) > 0.4 && leanOf(body(0.5), 1) === 0);

// Limb angles are screen-space, y up: an arm raised straight overhead reads +90°.
const armUp = body(0.5);
armUp[13] = { ...armUp[13], x: armUp[11].x, y: 0.3 };
assert.ok(Math.abs(limbAngles(armUp, 1)[0] - Math.PI / 2) < 1e-9);

// Pose match: identical = 100, wraps around ±180°, arms flung the wrong way = 0.
const tPose = [Math.PI, Math.PI, 0, 0, -1.6, -1.6, -1.5, -1.5];
assert.equal(poseMatch(tPose, tPose), 100);
assert.equal(poseMatch(tPose, tPose.map((a, i) => (i < 2 ? -Math.PI + 0.01 : a))), 100);
assert.equal(poseMatch(tPose, tPose.map((a, i) => (i < 4 ? a + Math.PI / 2 : a))), 0);

// One-Euro: a jittering still hand is calmed at least 3x; a fast move is followed with little lag.
const still = new OneEuro(() => 1.2, () => 3), fast = new OneEuro(() => 1.2, () => 3);
let spread = 0, out = 0;
for (let k = 0; k < 120; k++) { out = still.next(0.5 + (k % 2 ? 0.02 : -0.02), 1 / 30); if (k > 30) spread = Math.max(spread, Math.abs(out - 0.5)); }
assert.ok(spread < 0.02 / 3, `jitter only reduced to ${spread}`);
for (let k = 0; k < 30; k++) out = fast.next(k / 10, 1 / 30); // 3 zone-units per second
assert.ok(2.9 - out < 0.25, `lagging ${2.9 - out} behind a fast hand`);

// The palm: a blend of wrist and knuckles, so one noisy point moves it by only its share; hidden points drop out.
const hand = body(0.5);
hand[19] = { ...hand[19], x: 0.6 };
assert.ok(Math.abs(palm(hand, 15).x - 0.53) < 1e-9);
hand[19] = { ...hand[19], visibility: 0 };
assert.ok(Math.abs(palm(hand, 15).x - 0.5) < 1e-9);

// Streak: consecutive goal-days, still alive if today hasn't been played yet.
const at = (daysAgo: number, points: number) =>
  ({ t: Date.now() - daysAgo * 864e5, game: 'slice', who: 'A', score: points, points });
assert.equal(summary([at(1, DAY_GOAL), at(2, DAY_GOAL), at(4, DAY_GOAL)], 'A').streak, 2);
assert.equal(summary([at(0, DAY_GOAL - 1), at(2, DAY_GOAL)], 'A').streak, 0);
assert.equal(summary([at(0, 30), at(0, 30)], 'A').today, 60);
assert.equal(summary([at(0, 30)], 'B').total, 0);
assert.equal(summary([at(0, 30), at(6, 30), at(8, 30)], 'A').week, 60);

// Progression: stars come from score vs stage goals; two stars open the next stage; XP and levels follow.
assert.deepEqual(starGoals('slice', 1), [40, 80, 130]);
assert.equal(starsFor('slice', 1, 100), 2);
assert.ok(starGoals('slice', 3)[0] > 40);
// Variants: a mode has its own goals, a team is asked for 1.8x, and neither opens the standard mode's stages.
assert.deepEqual(starGoals('slice', 1, 'classic'), [30, 70, 120]);
assert.deepEqual(starGoals('slice', 1, 'team'), starGoals('slice', 1).map((v) => Math.round(v * 1.8)));
assert.deepEqual(starGoals('slice', 1, 'classic+team'), [54, 126, 216]);
assert.equal(variantOf('classic', true), 'classic+team');
assert.equal(variantOf('', false), '');
const played = (game: string, stage: number, score: number, points = 40, daysAgo = 0) => {
  const stars = starsFor(game, stage, score);
  return { t: Date.now() - daysAgo * 864e5, game, who: 'A', score, points, stage, stars, xp: sessionXp({ points, stars, stage, newBest: false }) };
};
const log = [played('slice', 1, 100), played('slice', 2, 10), played('run', 1, 5)];
assert.equal(bestStars(log, 'A', 'slice', 1), 2);
assert.equal(unlockedStage(log, 'A', 'slice'), 2); // 2 stars on stage 1 opens stage 2, but stage 2 has none yet
assert.equal(unlockedStage(log, 'A', 'run'), 1);
assert.equal(unlockedStage([...log, { ...played('run', 1, 1000), variant: 'team' }], 'A', 'run'), 1); // a team round's stars are the team variant's
assert.equal(unlockedStage([...log, { ...played('run', 1, 1000), variant: 'team' }], 'A', 'run', 'team'), 2);
assert.equal(summary([{ ...played('run', 1, 1000), variant: 'team' }], 'A').best.run, undefined); // and its score is not your solo best
assert.equal(xpOf(log, 'A'), 40 + 40 + 40 + 40 + 10); // three sessions' points, two stars, one stage-2 bonus
assert.deepEqual([levelOf(0).level, levelOf(59).level, levelOf(60).level, levelOf(240).level], [1, 1, 2, 3]);
assert.ok(badgesOf(log, 'A').includes('first') && badgesOf(log, 'A').includes('century') && badgesOf(log, 'A').includes('explorer'));
assert.ok(!badgesOf([played('slice', 1, 100, 99)], 'A').includes('century'));
assert.ok(badgesOf([played('slice', 1, 100, 100)], 'A').includes('century'));
assert.ok(!badgesOf(log.filter((s) => s.game === 'slice'), 'A').includes('explorer'));
const daily = dailyChallenges(log, 'A', {});
assert.equal(daily.length, 3);
assert.deepEqual(daily.map((c) => c.id), dailyChallenges([], 'B', {}).map((c) => c.id)); // same three for everyone, all day
assert.ok(daily[0].have === Math.min(daily[0].goal, 120));

// Streamed frames are stamped on the capture pipeline's clock. frameClock must recover each frame's capture time on
// the page clock: roughly from arrivals alone, exactly once the page's video callback has named a frame.
{
  const OFFSET = 1_559_908_897.8, clock = frameClock(), cap = (k: number) => 1000 + k * 33.3;
  // Frames 0–4: no callback yet. Delivery takes 3–8ms; frame 2 sat behind a 40ms model run.
  const rough = [5, 3, 48, 8, 4].map((delay, k) => clock.time(cap(k) + OFFSET, cap(k) + delay));
  rough.forEach((t, k) => assert.ok(k === 0 || (t >= cap(k) && t - cap(k) <= 3.01), `arrival-only estimate is late by at most the quickest delivery (${t - cap(k)})`));
  // The callback reports frames 5 and 6 (and an older one): from then on the answer is exact, even for a frame it never saw.
  [3, 5, 6].forEach((k) => clock.saw(cap(k)));
  assert.ok(Math.abs(clock.time(cap(6) + OFFSET, cap(6) + 30) - cap(6)) < 1e-6);
  assert.ok(Math.abs(clock.time(cap(9) + OFFSET, cap(9) + 6) - cap(9)) < 1e-6);
  assert.equal(frameClock().time(0, 5000), 5000); // first frame: no history, so its age reads zero
  const odd = frameClock(); odd.time(1e6, 100);
  assert.equal(odd.time(1e6 - 900, 200), 200); // a timestamp that implies a 1s-old frame is nonsense: fall back to arrival
}

// Intent: a squat that is clearly under way already counts; a slow sag, or standing up fast out of one, does not.
{
  const at = (lift: number, liftV: number) => ({ lift, liftV }) as Parameters<typeof isLow>[0];
  assert.ok(isLow(at(-0.3, -2.5)) && !isLow(at(-0.3, -0.3)) && !isLow(at(-0.1, -2.5)) && isLow(at(-0.7, 0)));
  assert.ok(isAir(at(0.15, 3)) && !isAir(at(0.15, 0.4)) && !isAir(at(0.05, 3)) && isAir(at(0.4, -1)));
  assert.ok(!isAir(at(-0.4, 3))); // driving up out of a squat is not a jump
  assert.ok(!isLow(at(-0.27, -1.5)) && !isAir(at(0.15, 2))); // a quick quarter-width dip or rise (a lean, a wider stance) is neither
}

// Standing height: a player who squats half the time (shoulders at y 0.5 standing, 0.6 squatting), with a jump now and
// then (0.45), still stands at 0.5; and the last 5 s is all that counts.
{
  const seen: number[][] = [];
  for (let t = 0; t < 6000; t += 33) seen.push([t, Math.floor(t / 750) % 2 ? 0.6 : t % 3000 < 300 ? 0.45 : 0.5]);
  assert.equal(standingY(seen, 6000), 0.5);
  assert.ok(seen[0][0] >= 1000);
}

// Chords: any octave, inversion or doubling counts; a missing or extra note does not.
assert.ok(isChord('C', [60, 64, 67]) && isChord('C', [40, 55, 60, 72]) && isChord('B♭', [58, 62, 65]) && isChord('F♯m7', [54, 57, 61, 64]));
assert.ok(!isChord('C', [60, 64]) && !isChord('C', [60, 63, 67]) && !isChord('C', [60, 64, 67, 69]) && !isChord('C', []));
assert.deepEqual(['E', 'Cm', 'B♭7', 'F♯m', 'A♭'].map((c) => spellChord(c).join(' ')), ['E G♯ B', 'C E♭ G', 'B♭ D F A♭', 'F♯ A C♯', 'A♭ C E♭']);
assert.equal(CHORDS.length, STAGES); assert.equal(CHORD_TIME.length, STAGES);
for (const symbol of CHORDS.flat()) assert.ok(isChord(symbol, chordNotes(symbol).map((note) => 60 + note)), symbol);
{
  const run = (right: (left: number) => boolean) => {
    const { q, step } = chordPrompts(1, 60), asked: string[] = [];
    for (let t = -3; t < 60; t += 1 / 60) if (step(1 / 60, t, q.state === 'ask' && right(q.left)) === 'ask') { assert.ok(t >= 0 && 60 - t >= CHORD_TIME[0]); asked.push(q.symbol); }
    assert.equal(q.asked, asked.length);
    asked.forEach((symbol, k) => assert.notEqual(symbol, asked[k - 1])); // never the same chord twice running
    return q;
  };
  const never = run(() => false), quick = run((left) => left < 11);
  assert.ok(never.asked >= 3 && never.hits === 0 && quick.hits === quick.asked && quick.asked > never.asked);
}

// The ear: a stab counts, a wrong note straight after does not, and sliding from chord to chord does.
{
  const C = [0, 4, 7], Am = [9, 0, 4], listen = (...events: [number, number[]][]) => { const ear = chordEar(); events.forEach(([at, held]) => ear.keys([C, Am], new Set(held), at)); return ear; };
  assert.equal(listen([0, [60]], [5, [60, 64]], [10, [60, 64, 67]], [40, [60]], [45, []]).heard(100), 0);
  assert.equal(listen([0, [60, 64, 67]], [20, [60, 64, 67, 69]]).heard(200), -1);
  assert.equal(listen([0, [60, 64, 67, 69]], [30, [60, 64, 69]]).heard(120), 1); // A pressed before G was let go
  assert.equal(listen([0, [60, 64, 67, 69]], [30, [60, 64, 69]], [50, [60]]).heard(120), -1); // rolling off a fistful of keys
  const once = listen([0, [60, 64, 67]]);
  assert.deepEqual([once.heard(30), once.heard(100), once.heard(120)], [-1, 0, -1]);
  assert.equal(listen([0, [60, 64, 67]]).heard(5000), -1); // found while paused
}
// Chord Duel: the five moves of C are the ones asked for, and every other key is C moved along, spelled in its own letters.
assert.deepEqual(KEYS[0], { left: 'Bm(♭5)', home: 'C', right: 'Dm', jump: 'D', duck: 'B♭' });
const names = (skill: number, size = 0, key = 0) => ACTIONS.map((a) => cueOf(skill, key, size, a).name).join(', ');
assert.equal(names(0), 'B, C, D, D♯, B♭'); assert.deepEqual(ACTIONS.map((a) => cueOf(0, 0, 0, a).hand[0]), [59, 60, 62, 63, 58]);
assert.equal(names(1), 'B C, C D, D E, D♯ E, B♭ C'); assert.equal(names(1, 3), 'B F♯, C G, D A, D♯ A♯, B♭ F');
assert.equal(names(4), 'Bm7(♭5), Cmaj7, Dm7, D7, B♭maj7'); assert.equal(cueOf(2, 0, 0, 'jump').notes, 'D F♯');
assert.deepEqual(cueOf(3, 0, 0, 'left').hand, [59, 62, 65]); assert.deepEqual(cueOf(5, 0, 0, 'home').hand, [48, 60, 64, 67]);
SKILLS.forEach((_, skill) => KEYS.forEach((key, k) => SIZES.forEach((_, size) => {
  const by = cueOf(0, k, 0, 'home').hand[0] - 60, cues = ACTIONS.map((a) => cueOf(skill, k, size, a));
  cues.forEach((cue, i) => {
    const what = `${SKILLS[skill]} in ${key.home}: ${cue.name}`, ear = earOf(skill), held = new Set<number>();
    assert.deepEqual(cue.hand, cueOf(skill, 0, size, ACTIONS[i]).hand.map((note) => note + by), what);
    for (const note of `${cue.name} ${cue.notes}`.split(/[ +]+/).filter(Boolean)) assert.ok(!/♯♯|♭♭/.test(note), what);
    // Pressed as shown, the ear hears that move and no other; an octave away too.
    for (const shift of [0, 12]) {
      ear.forget(); held.clear();
      cue.hand.forEach((note, n) => { held.add(note + shift); ear.keys(cues.map((c) => c.want), held, 1000 + shift * 100 + n * 10); });
      assert.equal(ear.heard(1200 + shift * 100), i, what);
      held.clear(); ear.keys(cues.map((c) => c.want), held, 1300 + shift * 100);
    }
  });
  if (skill === 1) cues.forEach((cue) => { const [a, b] = cue.name.split(' ').map((n) => chordNotes(n)[0]); assert.deepEqual([a, b], cue.hand.map((n) => n % 12), cue.name); }); // named as played
})));
{
  const C = [[59], [60], [62]], pairs = [[59, 60], [60, 62]], on = (ear: ReturnType<typeof earOf>, want: number[][], ...events: [number, number[]][]) => { events.forEach(([at, held]) => ear.keys(want, new Set(held), at)); return ear; };
  assert.equal(on(earOf(0), C, [0, [59]], [500, [59, 60]]).heard(600), 1); // the note before may still be down
  assert.equal(on(earOf(0), C, [0, [62]]).heard(0), 2); // at once
  assert.equal(on(earOf(3), [[0, 4, 7]], [0, [60]], [10, [60, 64]], [20, [60, 64, 67]]).heard(20), 0); // a chord, as its last key goes down
  assert.equal(on(earOf(1), pairs, [0, [59]], [10, [59, 60]], [20, [59, 60, 62]]).heard(100), -1); // three at once are no pair
  assert.equal(on(earOf(1), pairs, [0, [60]], [300, []], [900, [62]]).heard(1000), 1); // one after the other
  assert.equal(on(earOf(1), pairs, [0, [62]], [900, [60]]).heard(1000), -1); // …in order
  assert.equal(on(earOf(1), pairs, [0, [62]], [10, [60, 62]]).heard(100), 1); // …unless pressed together
  const both = cueOf(5, 0, 0, 'home').want;
  assert.equal(on(earOf(5), [both], [0, [60, 64, 67]]).heard(100), -1); assert.equal(on(earOf(5), [both], [0, [60, 64, 67, 72]]).heard(100), -1); // one hand is not two
  assert.equal(on(earOf(5), [both], [0, [36, 60, 64, 67]]).heard(100), 0);
  // A clean drill is a step: pairs widen, and only `roam` ever leaves the key that was chosen.
  const starts = (skill: number, roam: boolean, right = true) => {
    const { c, send, upcoming, pass } = course(0, skill, roam), seen: string[] = [];
    let was = -1;
    for (let k = 0; k < 40; k++) { const row = send(); assert.equal(upcoming()[0], row); pass(row, right); if (row.steps !== was) seen.push(`${SIZES[row.size]} ${KEYS[row.key].home} ${row.action}`); was = row.steps; }
    return { c, seen, names: c.rows.map((r) => `${r.key} ${r.size} ${r.action}`) };
  };
  assert.deepEqual(starts(1, true).seen, ['Steps C home', 'Thirds C home', 'Fourths C home', 'Fifths C home', 'Steps G home']);
  const stay = starts(0, false), roam = starts(0, true), idle = starts(3, true, false);
  assert.ok(stay.c.steps >= 4 && stay.c.rows.every((r) => r.key === 0)); assert.equal(roam.c.rows[9].key, 1); assert.equal(idle.c.steps, 0);
  for (const run of [stay, roam, idle]) assert.ok(run.names.every((name, k) => name !== run.names[k - 1])); // never the same thing twice running
  const lanes = stay.c.rows.slice(0, 5).map((r) => ({ left: -1, home: 0, right: 1 } as Record<string, number>)[r.action]);
  assert.deepEqual(lanes.slice(1).map((l, k) => Math.abs(l - lanes[k])), [1, 1, 1, 2]); // one lane at a time first, then two
}
{ // The runner at the piano does as it is told, when it is told.
  const { b, act, height } = puppet();
  act('left', 1); assert.equal(b.lane, -1); act('right', 1.1); assert.equal(b.lane, 1);
  act('jump', 2); assert.ok(height(2.1, false) > 0.25 && height(2.55, false) > 0.99 && height(3.2, true) === 0); assert.equal(b.lane, 1);
  act('duck', 4); assert.equal(height(4.1, false), -1); assert.equal(height(7, true), -1); assert.equal(height(7.1, false), 0); // for as long as it is held
  act('jump', 8); act('duck', 8.2); assert.ok(height(8.3, false) < 0); act('home', 8.4); assert.equal(height(8.5, false), 0); assert.equal(b.lane, 0);
}

{ // The band under the duel: whatever the musician plays, in any key and at any skill, the band's notes never rub against it.
  const name = (c: { root: number; tones: number[] }) => `${c.root}:${c.tones.join(',')}`;
  // In C, single notes: B is G7's third, D♯ the fifth of A♭, B♭ is B♭: a jump or a duck sounds like a big moment, then home.
  assert.deepEqual(ACTIONS.map((a) => name(harmonise(cueOf(0, 0, 0, a).hand, 0))), ['7:7,11,2,5', '0:0,4,7', '2:2,5,9', '8:8,0,3', '10:10,2,5']);
  assert.equal(name(harmonise(cueOf(3, 0, 0, 'left').hand, 0)), name(chordOf(7, 'dom7'))); // B D F: the band hears G7
  assert.equal(name(harmonise(cueOf(3, 0, 0, 'home').hand, 0)), name(chordOf(0, 'maj')));
  assert.equal(name(harmonise([], 0, 60, chordOf(5, 'maj'))), name(chordOf(5, 'maj'))); // keys up: the band stays where it was
  for (let skill = 0; skill < SKILLS.length; skill++) for (let k = 0; k < KEYS.length; k++) for (let size = 0; size < SIZES.length; size++) for (const a of ACTIONS) {
    const hand = cueOf(skill, k, size, a).hand, tonic = (cueOf(0, k, 0, 'home').hand[0]) % 12, c = harmonise(hand, tonic), ok = safeTones(c, hand);
    assert.ok(ok.length >= 2, `${skill} ${k} ${a}: the band has something to play`);
    assert.ok(hand.every((h) => c.tones.includes(h % 12)) || skill === 1, `${skill} ${k} ${a}: what is played is in the band's chord`);
    for (const n of ok) for (const h of hand) assert.ok(!clashes(n, h) || hand.some((x) => x % 12 === n), `${skill} ${k} ${a}`);
  }
  // Any fistful of keys at all: still nothing a semitone from a key held, unless that key is held too.
  for (let trial = 0; trial < 2000; trial++) {
    const hand = Array.from({ length: 1 + (trial % 5) }, () => 48 + Math.floor(Math.random() * 30)), c = harmonise(hand, trial % 12);
    for (const n of safeTones(c, hand)) for (const h of hand) assert.ok(!clashes(n, h) || hand.some((x) => x % 12 === n));
  }
}

{ // Chord Duel keeps the band's time: gaps and leads are whole beats, and the road's clock settles on the sound clock without a jerk.
  const bpm = +/duel: \{ bpm: (\d+)/.exec(readFileSync(new URL('./audio.ts', import.meta.url), 'utf8'))![1], beat = 60 / bpm, road = readFileSync(new URL('./highway.ts', import.meta.url), 'utf8');
  const leads = [...(/LEAD: .*?= \{(.*?)\}/.exec(road)![1] + /APART = [\d.]+/.exec(road)![0].replace('APART =', ',:')).matchAll(/: ?([\d.]+)/g)].map((m) => +m[1] / beat);
  assert.equal(leads.length, 6); for (const l of leads) assert.ok(Math.abs(l - Math.round(l)) < 1e-6 && l >= 1, `lead of ${l} beats`);
  for (const pace of [1, 2, 3]) for (let skill = 0; skill < SKILLS.length; skill++) for (let steps = 0; steps < 20; steps++) { const n = beatsOf(gapOf(pace, steps, skill), beat); assert.ok(Number.isInteger(n) && n * beat >= 2 && Math.abs(n * beat - gapOf(pace, steps, skill)) <= beat, `${pace} ${skill} ${steps}`); }
  const { c, tick } = beatClock(beat); let heard = 1.23; tick(1 / 60, heard); assert.ok(Math.abs(c.at - heard) < 1e-9);
  heard += 0.2; for (let i = 0; i < 240; i++) { const step = tick(1 / 60, (heard += 1 / 60)); assert.ok(step > 0.7 / 60 && step < 1.3 / 60); } // a hitch: caught up smoothly
  assert.ok(Math.abs(c.off) < 0.005, `settled, ${c.off}`);
  const was = c.at; for (let i = 0; i < 60; i++) tick(1 / 60, null); assert.ok(Math.abs(c.at - was - 1) < 1e-6); // no sound: plain time
}

// The public demo must offer only playable games, goals, and attainable badges.
assert.deepEqual(Object.keys(STARS).sort(), ['run', 'slice']);
assert.deepEqual(readdirSync(new URL('./games/', import.meta.url)).sort(), ['run.ts', 'slice.ts']);
const shell = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
assert.deepEqual([...shell.matchAll(/import\('\.\/games\/([^']+)\.ts'\)/g)].map((m) => m[1]).sort(), ['run', 'slice']);
const maxStars = Object.keys(STARS).length * STAGES * 3;
const completed = Object.keys(STARS).flatMap((game) => Array.from({ length: STAGES }, (_, i) => played(game, i + 1, 100000)));
assert.ok(badgesOf(completed, 'A').includes('explorer'));
for (const badge of BADGES.filter((b) => b.id.startsWith('stars'))) {
  assert.ok(Number(badge.id.slice(5)) <= maxStars);
  assert.ok(badgesOf(completed, 'A').includes(badge.id));
}
// Every day must be completable using only the two demo games, even with old game history.
for (let day = 1; day <= 366; day++) {
  const now = new Date(2026, 0, day, 12).getTime();
  const games = Object.keys(STARS).flatMap((game) => [0, 1].map(() => ({ ...played(game, 1, 100000, 100), t: now })));
  const quests = dailyChallenges([], 'A', {}, now);
  assert.equal(quests.length, 3);
  assert.ok(quests.every((q) => !q.id.includes('stars:') || Object.keys(STARS).some((g) => q.id.endsWith(`stars:${g}`))));
  assert.ok(dailyChallenges(games, 'A', {}, now).every((q) => q.done), `unreachable quest on day ${day}`);
  const legacy = [{ ...played('removed-game', 1, 100000), t: now }];
  assert.ok(dailyChallenges(legacy, 'A', {}, now).filter((q) => q.id.endsWith(':variety')).every((q) => q.have === 0));
}

console.log('ok');

// The clear corridor: what slides past the camera leaves the picture while it is still far from the lens.
{
  const lens = lensOf({ position: [0, 6, 10], lookAt: [0, 0, -16], fov: 55 });
  assert.equal(nearest(lens, 0, 6), 0); // straight at the lens: it would go through it
  assert.ok(nearest(lens, 12, 3) > nearest(lens, 8, 3) && nearest(lens, 8, 3) > nearest(lens, 4, 3)); // further out, gone sooner
  const x = roomAt(lens, 1, 9), over = overheadAt(lens);
  assert.ok(nearest(lens, x, 5) >= CLEAR && nearest(lens, 0, over) >= CLEAR && nearest(lens, 0, over - 1) < CLEAR);
  assert.equal(audit(lens, [x + 0.1, 2, 0, 0, over + 0.1, 0]), undefined);
  assert.ok(audit(lens, [x + 0.1, 2, 0, 3, 5, 0])!.x === 3);
  assert.ok(audit(lens, [0, over + 1, 0], CLEAR, { half: 3, low: 2.5 })); // nothing at all may hang behind a duel's race bar
}
