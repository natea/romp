// Run — a three-lane endless runner you steer with your body: lean to change lane, jump the barrels,
// duck the beams, dodge the crate stacks, sweep up coins, grab power-ups. Forest on the early stages, city later.
// Chord Duel: the second runner is driven by the MIDI piano, one chord for each move (the rules are in duel.ts).
// Two runners side by side share one obstacle sequence, so together-play is a fair race. Lean + vertical only: compact.
import type { Entity } from 'playcanvas';
import { isAir, isLow, players, probe, tuning } from '../pose.ts';
import { hardness } from '../meta.ts';
import { ACTIONS, DUEL_ROUND, KEYS, beatClock, beatsOf, LANE_OF, SIZES, course, cueOf, earOf, gapOf, points, puppet, speedOf, type Action, type Row } from '../duel.ts';
import { APART, LEAD, highway, type Coming } from '../highway.ts';
import { midi, onNotes } from '../midi.ts';
import { pitch } from '../chords.ts';
import { node, type View } from '../engine.ts';
import { FAR, LANE, makeWorld, type Kind } from '../world.ts';
import { audio, chordQuest, hitSound, music, round, say, scoreHud, sfx, type Game } from '../kit.ts';
import { cast, view, type Body } from '../runner.ts'; // the runners themselves, the camera and every effect
export { view };
// In Chord Duel the camera stands a little further back and higher, so the musician's piano fits in front of their runner.
const DUEL_CAM = { x: 0.35, y: 4.6, z: 10.6, look: 0.35 }, DUEL_VIEW: View = { ...view, position: [DUEL_CAM.x, DUEL_CAM.y, DUEL_CAM.z], lookAt: [DUEL_CAM.x, DUEL_CAM.look, -12] };

const ROUND = 75, WINDOW = 1.1, POWER_TIME = 8, DEG = 180 / Math.PI;
// `obj` moves down the track; `parts` are what is inside it (the five coins of a row, or the one power-up that spins).
type Thing = { live: boolean; kind: Kind; lanes: number[]; z: number; cleared: boolean; taken: boolean[]; obj: Entity; parts: Entity[]; row?: Row; at?: number }; // `at`: in a duel, when it arrives, by the duel's clock
const HINT: Partial<Record<Kind, string>> = { barrels: 'Jump!', beam: 'Duck!', crates: 'Change lane!' };

export default async function runGame({ n: bodies, stage, duel, onEnd, hud, scene, cleanup }: Game) {
  // In a duel the second track's runner has no body in front of the camera: chords move it (see `ghost` below).
  const n = duel ? 2 : bodies, ghost: Body = { present: true, lift: 0, liftV: 0, steer: 0 };
  const hard = hardness(stage);
  const trackX = (p: number) => (n === 1 ? 0 : (p - 0.5) * 8.4);
  // The places, obstacles and coins are in world.ts; this file is the runners and the rules.
  const root = node(scene.root);
  const [{ build, world }, crew] = await Promise.all([makeWorld({ scene, root, n, stage, trackX, view: duel ? DUEL_VIEW : view, horizon: duel ? 0.683 : undefined }), cast(scene, hud, { n, lane: LANE, far: FAR, trackX, high: duel ? 2.4 : 3.2 })]);
  const things: Thing[][] = Array.from({ length: n }, () => []), { runners } = crew;

  const length = duel ? DUEL_ROUND : ROUND;
  const chords = duel ? null : chordQuest({ hud, stage, cleanup }, length, 50);
  const road = duel ? highway(scene, { x: trackX(1), lane: LANE, skill: duel.skill, roam: duel.roam, key: duel.level }) : null;
  const g = { dist: 0, nextRow: 30, row: 0, scores: [0, 0], combo: [0, 0], magnet: [0, 0], double: [0, 0], shield: [false, false], said: [{ text: '', until: 0 }, { text: '', until: 0 }] };
  const tick = round(hud, length, () => {
    music.stop();
    if (duel) onEnd(d.scores, [[`Cleared ${d.cleared} of ${d.faced}`], [`${way.c.right} of ${way.c.asked} at the piano`, duel.roam || skill === 1 ? `Reached ${stepName()}` : ''].filter(Boolean)]);
    else onEnd(g.scores.slice(0, n).map(Math.round), g.scores.slice(0, n).map(() => [chords!.note()].filter(Boolean)));
  });
  const beatZero = audio().currentTime + 0.1;
  music.start(duel ? 'duel' : 'run', beatZero, 0.3); // in a duel the band follows the musician: their notes choose its chords

  // ---- Chord Duel ----
  const skill = duel?.skill ?? 0, way = course(duel?.level ?? 0, skill, duel?.roam), ear = earOf(skill), hands = puppet();
  const d = { scores: [0, 0], row: [0, 0], cleared: 0, faced: 0, next: -1, key: way.c.key, size: 0, steps: 0, time: 0, lead: -1 };
  // The road and the band keep one time: every obstacle arrives on a beat, and so do the notes on the keys (LEAD is whole beats).
  const beat = music.beat, clock = beatClock(beat), heardBeat = () => { const c = audio(); return c.state === 'running' ? c.currentTime - Math.min(0.3, c.outputLatency || c.baseLatency || 0) - beatZero : null; };
  let pace = speedOf(0) * hard, moved = 0;
  let dt0 = 0, kicked = 0, cueNow = { row: undefined as Row | undefined, action: 'home' as Action, due: 9, notes: [] as number[], apart: 0, done: false };
  const cue = (action: Action, row: Pick<Row, 'key' | 'size'> = way.upcoming()[0] ?? d) => cueOf(skill, row.key, row.size, action);
  const stepName = () => (skill === 1 ? `${SIZES[d.size].toLowerCase()} in ${KEYS[d.key].home}` : `the key of ${KEYS[d.key].home}`);
  if (duel) cleanup(onNotes(() => ear.keys(ACTIONS.map((a) => cue(a).want), midi.held, performance.now())));
  if (probe) Object.assign(window, { __run: { things, way, d, g, ghost, hands, runners, clock: clock.c, cue: () => cueNow } }); // test hook, as in slice.ts; `cue`: what the musician should play now, and in how many seconds
  const duelTick = (t: number) => {
    d.time = t;
    // Whatever is played is done, there and then, whether or not it is what the track asks for.
    const heard = ear.heard(performance.now());
    let played: Action | undefined;
    if (heard >= 0) { played = ACTIONS[heard]; hands.act(played, t); ear.forget(); }
    const height = hands.height(t, midi.held.size > 0);
    ghost.present = midi.name !== ''; ghost.steer = hands.b.lane;
    ghost.lift = height > 0 ? height * tuning.jump * 3 : height * -tuning.crouch * 1.8;
    // Nothing is sent that could not arrive before the end. Sending starts in the countdown, so the first note is up early.
    // Speeding up is eased in, and what is already on the road keeps its moment: it is drawn where it has to be to arrive on its beat.
    pace += Math.max(-dt0, Math.min(dt0, speedOf(d.steps) * hard - pace));
    const speed = pace; moved = clock.tick(dt0, heardBeat()) * speed;
    const now0 = clock.c.at; for (const list of things) for (const th of list) if (th.at !== undefined) th.z = (now0 - th.at) * speed;
    if (d.next < 0 && t >= -2) d.next = Math.ceil((now0 - FAR / speed) / beat / 4) * beat * 4; // the first one comes on the first beat of a bar
    if (d.next >= 0 && (now0 - d.next) * speed >= FAR && t + d.next - now0 < length - 1) {
      const row = way.send(), open = LANE_OF[row.action];
      const kind: Kind = row.action === 'jump' ? 'barrels' : row.action === 'duck' ? 'beam' : 'crates', lanes = [-1, 0, 1].filter((l) => l !== open);
      things.forEach((list, p) => {
        const obj = node(root, undefined, undefined, [trackX(p), 0, FAR]);
        list.push({ live: true, kind, lanes, z: (now0 - d.next) * speed, cleared: false, taken: [], obj, parts: build[kind](obj, lanes), row, at: d.next });
      });
      d.next += beatsOf(gapOf(stage, d.steps, skill), beat) * beat;
    }
    const [now] = way.upcoming(), { key, size } = now;
    if (now.steps !== d.steps) { hud.banner(key !== d.key ? `Key of ${KEYS[key].home}!` : size !== d.size ? `${SIZES[size]}!` : 'Faster!', 1500); sfx('powerUp', { vol: 0.6 }); }
    Object.assign(d, { key, size, steps: now.steps });
    music.key(pitch(KEYS[key].home)); music.intensity(0.3 + Math.min(6, d.row[1]) * 0.12); music.expect(midi.name ? cue(now.action).hand : []); // the band: in this key, lifting with the pianist's streak, with room for what comes next
    // Done means played, and in time: a lane as soon as it is shown (and while it is held), a jump or a duck close to the obstacle.
    const z = things[1].find((x) => x.row === now)?.z ?? FAR, left = -z / speed, lane = LANE_OF[now.action], row = now as Coming['row'], was = !!row.done;
    if (lane !== undefined) row.done = hands.b.lane === lane && (was || played === now.action);
    else if (now.action === 'jump') row.done = was || (played === 'jump' && left < 1.05);
    else row.done = height < 0 && left < 1.0 ? true : was && left < 0.15;
    if (row.done && !was) {
      const off = left - LEAD[now.action], word = Math.abs(off) < 0.22 ? 'Perfect!' : lane !== undefined && off > 0 ? 'Ready!' : 'Good!';
      road!.hit(now, runners[1].x, word);
      sfx('confirmation', { vol: 0.35 });
    } else if (played && played !== now.action && t > 0) hud.pop(trackX(1) + runners[1].x + 1.1, 1.5, 'Oops', '#ff8a80');
    const coming = things[1].filter((x) => x.row && !x.taken.length).sort((a, b) => b.z - a.z).map((x) => ({ row: x.row!, z: x.z }));
    const k = road!.kick(); if (k > kicked) { const R = runners[1]; R.squash = 0.8; R.flash = 1; R.pulse = 1; R.boom = 1; R.twirl = 1; } kicked = k; // the notes reach the runner: it squashes, glows, rings, spins
    road!.update(dt0, coming, midi.held, speed, { at: clock.c.at / beat, beat }, { x: runners[1].x, y: Math.max(0, ghost.lift) * 2.4 }, t > -2.4 && midi.name !== '');
    cueNow = { row: now, action: now.action, due: left - LEAD[now.action], notes: cue(now.action).hand, apart: skill === 1 ? APART : 0, done: !!row.done };
    hud.p('h', 1, !midi.name ? 'Plug in your piano' : '');
  };
  // Knocked out of the way, once: the thing itself flies off, and the empty place it stood in is still judged.
  const knock = (p: number, th: Thing) => { if (!th.obj.enabled) return; th.obj.enabled = false; road!.knock(th.kind as 'barrels' | 'beam' | 'crates', th.parts, trackX(p) + runners[p].x, th.z, th.kind === 'crates' ? '#b7793a' : th.kind === 'beam' ? '#facc15' : '#e11d48'); };
  // A row has reached runner `p`. True if that settles it; false if it was hit and the usual crash follows.
  const judged = (p: number, th: Thing) => {
    const right = th.cleared;
    if (p) way.pass(th.row!, right); else { d.faced++; if (right) d.cleared++; }
    if (!right) { d.row[p] = 0; return false; }
    const won = points(++d.row[p]); knock(p, th);
    d.scores[p] += won;
    // The runner gets the run's own reward (burst, flash, shock ring, word); the pianist's was the grade on the sign, and its
    // runner answers when the notes reach it (see the landing below).
    if (p) { hitSound('phaseJump', d.row[p], 0.3); hud.pop(trackX(p) + runners[p].x + 1.3, 1.6, `+${won}`, '#fde047'); } else crew.clear(p, d.row[p], th.kind as 'barrels' | 'beam' | 'crates', th.lanes);
    return true;
  };

  const spawn = (t: number) => {
    // A rhythm of obstacle, coins, obstacle, coins… with a power-up now and then. Same row for every runner.
    const r = g.row++, lane = () => Math.floor(Math.random() * 3) - 1;
    let kind: Kind, lanes: number[];
    if (r % 9 === 8) { kind = (['magnet', 'shield', 'double'] as Kind[])[Math.floor(Math.random() * 3)]; lanes = [lane()]; }
    else if (r % 2) { kind = 'coins'; lanes = [lane()]; }
    else {
      kind = (['barrels', 'beam', 'crates'] as Kind[])[t < 8 ? (r / 2) % 3 : Math.floor(Math.random() * 3)];
      const open = lane();
      lanes = kind === 'crates' ? [-1, 0, 1].filter((l) => l !== open && (hard > 1.3 || Math.random() < 0.6 || l === -open)) : [-1, 0, 1];
      if (kind === 'crates' && !lanes.length) lanes = [open === 0 ? 1 : 0];
    }
    things.forEach((list, p) => {
      const obj = node(root, undefined, undefined, [trackX(p), 0, FAR]);
      list.push({ live: true, kind, lanes, z: FAR, cleared: false, taken: [], obj, parts: build[kind](obj, lanes) });
    });
  };

  return (rawDt: number) => {
    const dt = Math.min(rawDt, 0.05), t = tick(rawDt);
    if (t === null) return;
    dt0 = dt;
    if (duel) duelTick(t);
    const bonus = chords?.tick(dt, t) ?? 0; // one piano between two runners: it pays both, so the race stays fair
    for (let p = 0; p < n; p++) g.scores[p] += bonus;
    const speed = duel ? pace : (13 + 9 * Math.max(0, t / ROUND)) * hard, move = duel ? moved : speed * dt;
    g.dist += move;
    if (!duel && t >= 0 && g.dist > g.nextRow) { g.nextRow = g.dist + Math.max(11, 24 - 8 * (t / ROUND)) / Math.sqrt(hard) + 4; spawn(t); }

    for (let p = 0; p < n; p++) {
      const pl = duel && p ? ghost : players[p], R = runners[p], list = things[p];
      const air = isAir(pl), low = isLow(pl), inLane = crew.move(p, pl, dt, t, speed, g.shield[p]);

      let next: Thing | undefined;
      for (const th of list) {
        if (!th.live) continue;
        if (th.at === undefined) th.z += move; // (a duel's are placed by the beat, above)
        th.obj.setLocalPosition(trackX(p), 0, th.z);
        if (!duel && (th.kind === 'crates' || th.kind === 'beam') && th.z > WINDOW) th.obj.setLocalScale(1, Math.max(0.02, 1 - (th.z - WINDOW) / 1.8), 1); // beaten: it drops flat behind you, and never hides you from the camera
        const near = Math.abs(th.z) < WINDOW;
        if (th.kind === 'coins') {
          th.parts.forEach((c, k) => {
            if (!c.enabled) return;
            c.rotateLocal(0, dt * 5 * DEG, 0);
            const cz = th.z - k * 1.7, magnet = g.magnet[p] > t && Math.abs(cz) < 6, at = c.getLocalPosition();
            if (magnet) c.setLocalPosition(at.x + (R.x - at.x) * Math.min(1, dt * 10), at.y, at.z); // coins swing toward you
            if (pl.present && Math.abs(cz) < 0.9 && (magnet || th.lanes[0] === inLane) && !air) {
              c.enabled = false;
              g.scores[p] += 10 * (g.double[p] > t ? 2 : 1);
              crew.coin(p, th.taken.push(true));
            }
          });
        } else if (th.kind === 'magnet' || th.kind === 'shield' || th.kind === 'double') {
          th.parts[0].rotateLocal(0, dt * 3 * DEG, 0);
          if (near && pl.present && th.lanes[0] === inLane && !th.cleared) {
            th.cleared = true; th.obj.enabled = false;
            if (th.kind === 'shield') g.shield[p] = true; else g[th.kind][p] = t + POWER_TIME;
            sfx('powerUp', { vol: 0.9 }); say('power_up');
            g.said[p] = { text: { magnet: 'Magnet!', shield: 'Shield!', double: 'Double coins!' }[th.kind], until: t + 1.5 };
            crew.power(p);
          }
        } else {
          if (near && (th.kind === 'barrels' ? air : th.kind === 'beam' ? low : !th.lanes.includes(inLane))) th.cleared = true; // any moment in the window counts
          if (near && th.kind === 'crates' && th.lanes.includes(inLane)) th.cleared = false; // …except being inside a crate
          if (th.z < -WINDOW && (!next || th.z > next.z)) next = th;
          if (th.z >= WINDOW && !th.taken.length) {
            th.taken.push(true);
            if (!pl.present) { if (duel && p) th.row!.passed = true; /* nobody running on this track */ }
            else if (duel && judged(p, th)) { /* scored by the duel's own rules */ }
            else if (th.cleared) { g.scores[p] += 15 * (1 + Math.min(20, ++g.combo[p]) / 10); crew.clear(p, g.combo[p], th.kind as 'barrels' | 'beam' | 'crates', th.lanes); }
            else if (g.shield[p]) { g.shield[p] = false; crew.saved(p); g.said[p] = { text: 'Shield saved you', until: t + 1.2 }; }
            else {
              g.combo[p] = 0; crew.crash(p, th.kind as 'barrels' | 'beam' | 'crates');
              th.obj.enabled = false;
            }
          }
        }
        if (duel && p && th.kind !== 'coins' && th.z > 1.1 && th.obj.enabled) th.obj.enabled = false; // the piano is in front: nothing passes through it
        if (duel && p && th.kind === 'crates' && th.z > -3.4 && (th.row as Coming['row']).done && !th.lanes.includes(inLane)) knock(p, th); // played right: the carts are out of the way before the runner gets there
        if (th.z > 12) { th.live = false; th.obj.destroy(); }
      }
      things[p] = list.filter((th) => th.live);
      const power = g.magnet[p] > t ? `Magnet ${Math.ceil(g.magnet[p] - t)}s` : g.double[p] > t ? `Double ${Math.ceil(g.double[p] - t)}s` : '';
      if (duel && !p) { const a = next && pl.present && next.z > -32 ? next.row!.action : undefined, l = a && LANE_OF[a]; road!.coach(a, trackX(0) + R.x, Math.max(0, pl.lift) * 2.4, next ? Math.max(0, 1 + next.z / 14) : 0, a === 'jump' ? air : a === 'duck' ? low : l === inLane); }
      if (!duel || !p) hud.p('h', p, duel && !pl.present ? 'Step into view' : g.said[p].until > t ? g.said[p].text : !duel && t < 25 && next && next.z > -30 ? HINT[next.kind]! : power || (!duel && g.combo[p] >= 3 ? `×${(1 + Math.min(20, g.combo[p]) / 10).toFixed(1)}` : ''));
    }
    if (!duel) music.intensity(0.3 + Math.max(g.combo[0], g.combo[1]) / 14);

    world.drive(move, g.dist, dt);
    const rush = Math.min(1, Math.max(0, t / ROUND) * 0.9 + (hard - 1) * 0.15); // how far into its top speed this run is
    crew.after(dt, { move, speed, dist: g.dist, rush });
    if (duel) { const cam = scene.camera; cam.setPosition(DUEL_CAM.x, DUEL_CAM.y + Math.sin(g.dist * 0.9) * 0.03, DUEL_CAM.z); cam.lookAt(DUEL_CAM.x, DUEL_CAM.look, -12); cam.camera!.fov = 55 - road!.kick() * 3.5; cam.camera!.nearClip = 5; } // nothing within 5 m of the lens (the keys are 6 m away): flags and crates passing over or beside it are never seen up close
    if (duel) {
      // The race: a crown on the leader, the tug of war under the clock, and a shout when the lead changes hands.
      const [a, b] = d.scores, lead = a > b ? 0 : b > a ? 1 : d.lead;
      hud('s0', String(a)); hud('s1', String(b)); hud.race?.(a, b);
      if (lead !== d.lead && t > 0) { if (d.lead >= 0) { hud.banner(`${lead ? '🎹' : '🏃'} ${duel.names[lead]} takes the lead!`, 1600); sfx('powerUp', { vol: 0.5 }); } d.lead = lead; }
    }
    else scoreHud(hud, n, g.scores);
  };
}
