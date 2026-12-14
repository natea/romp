// Run — a three-lane endless runner you steer with your body: lean to change lane, jump the barrels,
// duck the beams, dodge the crate stacks, sweep up coins, grab power-ups. Forest on the early stages, city later.
// Chord Duel: the second runner is driven by the MIDI piano, one chord for each move (the rules are in duel.ts).
// Two runners side by side share one obstacle sequence, so together-play is a fair race. Lean + vertical only: compact.
import type { Entity } from 'playcanvas';
import { isAir, isLow, players, sim, tuning } from '../pose.ts';
import { hardness } from '../meta.ts';
import { ACTIONS, DUEL_ROUND, KEYS, LANE_OF, READY, SIZES, course, cueOf, earOf, gapOf, points, puppet, speedOf, type Action, type Row } from '../duel.ts';
import { midi, onNotes } from '../midi.ts';
import { node } from '../engine.ts';
import { FAR, LANE, makeWorld, type Kind } from '../world.ts';
import { chordQuest, hitSound, music, round, say, scoreHud, sfx, type Game } from '../kit.ts';
import { cast, view, type Body } from '../runner.ts'; // the runners themselves, the camera and every effect
export { view };

const ROUND = 75, WINDOW = 1.1, POWER_TIME = 8, DEG = 180 / Math.PI;
// `obj` moves down the track; `parts` are what is inside it (the five coins of a row, or the one power-up that spins).
type Thing = { live: boolean; kind: Kind; lanes: number[]; z: number; cleared: boolean; taken: boolean[]; obj: Entity; parts: Entity[]; row?: Row };
const HINT: Partial<Record<Kind, string>> = { barrels: 'Jump!', beam: 'Duck!', crates: 'Change lane!' };

export default async function runGame({ n: bodies, stage, duel, onEnd, hud, scene, cleanup }: Game) {
  // In a duel the second track's runner has no body in front of the camera: chords move it (see `ghost` below).
  const n = duel ? 2 : bodies, ghost: Body = { present: true, lift: 0, liftV: 0, steer: 0 };
  const hard = hardness(stage);
  const trackX = (p: number) => (n === 1 ? 0 : (p - 0.5) * 8.4);
  // The places, obstacles and coins are in world.ts; this file is the runners and the rules.
  const root = node(scene.root);
  const [{ build, world }, crew] = await Promise.all([makeWorld({ scene, root, n, stage, trackX, view }), cast(scene, hud, { n, lane: LANE, far: FAR, trackX })]);
  const things: Thing[][] = Array.from({ length: n }, () => []), { runners } = crew;

  const length = duel ? DUEL_ROUND : ROUND;
  const chords = duel ? null : chordQuest({ hud, stage, cleanup }, length, 50);
  const g = { dist: 0, nextRow: 30, row: 0, scores: [0, 0], combo: [0, 0], magnet: [0, 0], double: [0, 0], shield: [false, false], said: [{ text: '', until: 0 }, { text: '', until: 0 }] };
  const tick = round(hud, length, () => {
    music.stop();
    if (duel) onEnd(d.scores, [[`Cleared ${d.cleared} of ${d.faced}`], [`${way.c.right} of ${way.c.asked} at the piano`, duel.roam || skill === 1 ? `Reached ${stepName()}` : ''].filter(Boolean)]);
    else onEnd(g.scores.slice(0, n).map(Math.round), g.scores.slice(0, n).map(() => [chords!.note()].filter(Boolean)));
  });
  music.start('run', undefined, duel ? 0.2 : 0.3); // in a duel only the drums: the harmony is the musician's

  // ---- Chord Duel ----
  const skill = duel?.skill ?? 0, way = course(duel?.level ?? 0, skill, duel?.roam), ear = earOf(skill), hands = puppet();
  const d = { scores: [0, 0], row: [0, 0], cleared: 0, faced: 0, next: 0, key: way.c.key, size: 0, steps: 0, feedback: '', feedbackUntil: 0, time: 0 };
  const cue = (action: Action, row: Pick<Row, 'key' | 'size'> = way.upcoming()[0] ?? d) => cueOf(skill, row.key, row.size, action);
  const stepName = () => (skill === 1 ? `${SIZES[d.size].toLowerCase()} in ${KEYS[d.key].home}` : `the key of ${KEYS[d.key].home}`);
  if (duel) cleanup(onNotes(() => ear.keys(ACTIONS.map((a) => cue(a).want), midi.held, performance.now())));
  if (sim) Object.assign(window, { __run: { things, way, d, g, ghost, hands, runners } }); // test hook, as in slice.ts
  const duelTick = (t: number) => {
    d.time = t;
    // Whatever is played is done, there and then, whether or not it is what the track asks for.
    const heard = ear.heard(performance.now());
    if (heard >= 0) { hands.act(ACTIONS[heard], t); ear.forget(); }
    const height = hands.height(t, midi.held.size > 0);
    ghost.present = midi.name !== ''; ghost.steer = hands.b.lane;
    ghost.lift = height > 0 ? height * tuning.jump * 3 : height * -tuning.crouch * 1.8;
    // Nothing is sent that could not arrive before the end. Sending starts in the countdown, so the first note is up early.
    const speed = speedOf(d.steps) * hard;
    if (t >= d.next - 2 && t < length - -FAR / speed - 1) {
      const row = way.send(), open = LANE_OF[row.action];
      const kind: Kind = row.action === 'jump' ? 'barrels' : row.action === 'duck' ? 'beam' : 'crates', lanes = [-1, 0, 1].filter((l) => l !== open);
      things.forEach((list, p) => {
        const obj = node(root, undefined, undefined, [trackX(p), 0, FAR]);
        list.push({ live: true, kind, lanes, z: FAR, cleared: false, taken: [], obj, parts: build[kind](obj, lanes), row });
      });
      d.next = t + 2 + gapOf(stage, d.steps, skill);
    }
    const [now, then] = way.upcoming(), { key, size } = now;
    if (now.steps !== d.steps) { hud.banner(key !== d.key ? `Key of ${KEYS[key].home}!` : size !== d.size ? `${SIZES[size]}!` : 'Faster!', 1500); sfx('powerUp', { vol: 0.6 }); }
    Object.assign(d, { key, size, steps: now.steps });
    // Lanes may be taken as soon as they are shown; a jump or a duck has its moment, and the card turns green for it.
    const z = things[1].find((x) => x.row === now)?.z ?? FAR, lane = LANE_OF[now.action], there = lane === hands.b.lane, hop = lane === undefined;
    // A jump lasts 1.1s: call it late enough that the player is still airborne at the obstacle.
    const go = hop && -z < (now.action === 'jump' ? 0.65 : READY) * speed;
    const doing = go && (now.action === 'jump' ? height > 0 : height < 0);
    const { hand } = cue(now.action);
    const phase = !midi.name ? 'offline' : there || doing ? 'hold' : hop && !go ? 'prepare' : 'play';
    hud.moves(!midi.name ? 'Reconnect your piano' : there ? 'Lane locked · stay here' : doing ? now.action === 'duck' ? 'Keep holding · stay low' : 'Nice jump!' : hop ? go ? now.action === 'jump' ? 'Play now · jump!' : 'Play & hold · duck!' : 'Get ready · wait for NOW' : 'Play to change lane',
      ACTIONS.map((action) => { const { name, notes } = cue(action); return { action, name, notes, state: action !== now.action ? '' : go || there ? 'go' : 'now' }; }),
      then ? `NEXT  ${cue(then.action, then).name} · ${{ left: 'left', home: 'middle', right: 'right', jump: 'jump', duck: 'duck' }[then.action]}` : '', z / FAR, midi.name ? hand : [],
      { phase, seconds: Math.max(0, -z / speed), feedback: t < d.feedbackUntil ? d.feedback : '' });
  };
  // A row has reached runner `p`. True if that settles it; false if it was hit and the usual crash follows.
  const judged = (p: number, th: Thing) => {
    const right = th.cleared;
    if (p) way.pass(th.row!, right); else { d.faced++; if (right) d.cleared++; }
    if (!right) { d.row[p] = 0; if (p) { d.feedback = 'Fresh start · catch the next one'; d.feedbackUntil = d.time + 1.6; } return false; }
    const won = points(++d.row[p]);
    d.scores[p] += won;
    if (p) { d.feedback = won > 10 ? '★ Five in a row! +20' : `✓ Clear! +${won}`; d.feedbackUntil = d.time + 1.4; }
    hitSound('phaseJump', d.row[p], 0.3); hud.pop(trackX(p) + runners[p].x, 2.4, won > 10 ? `+${won} five in a row!` : `+${won}`, '#fde047');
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
    if (duel) duelTick(t);
    const bonus = chords?.tick(dt, t) ?? 0; // one piano between two runners: it pays both, so the race stays fair
    for (let p = 0; p < n; p++) g.scores[p] += bonus;
    const speed = (duel ? speedOf(d.steps) : 13 + 9 * Math.max(0, t / ROUND)) * hard, move = speed * dt;
    g.dist += move;
    if (!duel && t >= 0 && g.dist > g.nextRow) { g.nextRow = g.dist + Math.max(11, 24 - 8 * (t / ROUND)) / Math.sqrt(hard) + 4; spawn(t); }

    for (let p = 0; p < n; p++) {
      const pl = duel && p ? ghost : players[p], R = runners[p], list = things[p];
      const air = isAir(pl), low = isLow(pl), inLane = crew.move(p, pl, dt, t, speed, g.shield[p]);

      let next: Thing | undefined;
      for (const th of list) {
        if (!th.live) continue;
        th.z += move;
        th.obj.setLocalPosition(trackX(p), 0, th.z);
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
            else if (th.cleared) { g.scores[p] += 15 * (1 + Math.min(20, ++g.combo[p]) / 10); crew.clear(p, g.combo[p]); }
            else if (g.shield[p]) { g.shield[p] = false; crew.saved(p); g.said[p] = { text: 'Shield saved you', until: t + 1.2 }; }
            else {
              g.combo[p] = 0; crew.crash(p, th.kind as 'barrels' | 'beam' | 'crates');
              th.obj.enabled = false;
            }
          }
        }
        if (th.z > 12) { th.live = false; th.obj.destroy(); }
      }
      things[p] = list.filter((th) => th.live);
      const power = g.magnet[p] > t ? `Magnet ${Math.ceil(g.magnet[p] - t)}s` : g.double[p] > t ? `Double ${Math.ceil(g.double[p] - t)}s` : '';
      if (!duel || !p) hud.p('h', p, g.said[p].until > t ? g.said[p].text : t < 25 && next && next.z > -30 ? HINT[next.kind]! : power || (!duel && g.combo[p] >= 3 ? `×${(1 + Math.min(20, g.combo[p]) / 10).toFixed(1)}` : ''));
    }
    if (!duel) music.intensity(0.3 + Math.max(g.combo[0], g.combo[1]) / 14);

    world.drive(move, g.dist, dt);
    const rush = Math.min(1, Math.max(0, t / ROUND) * 0.9 + (hard - 1) * 0.15); // how far into its top speed this run is
    crew.after(dt, { move, speed, dist: g.dist, rush });
    if (duel) { hud('s0', players[0].present ? `🏃 ${duel.names[0]} ${d.scores[0]}` : 'Step into view'); hud('s1', `🎹 ${duel.names[1]} ${d.scores[1]}`); }
    else scoreHud(hud, n, g.scores);
  };
}
