// The runners, the camera that follows them, and everything that happens because of them: dust, splinters, sparkle, wind.
// run.ts decides what happened (a barrel cleared, a coin taken, a crash); this file decides how it looks, sounds and feels.
// A runner IS the player's body: where it is and how high it is comes straight from `pl` every frame, never eased away.
import { CULLFACE_FRONT, Quat, Texture, Vec3, type AnimTrack, type Asset, type ContainerResource, type MeshInstance, type StandardMaterial } from 'playcanvas';
import { isAir, isLow, players, type Player } from './pose.ts';
import { boundsOf, color, fade, own, flat, glowAs, glowLook, instanced, instantiate, lit, node, shade, shapes, show, type Scene, type View } from './engine.ts';
import type { Entity } from 'playcanvas';
import { PLAYER_COLORS, bursts as makeBursts, hitSound, hitStop, sfx, type Hud } from './kit.ts';

export type Body = Pick<Player, 'present' | 'lift' | 'liftV' | 'steer'>;
export type Hit = 'barrels' | 'beam' | 'crates';
// The chase camera, measured off the reference: high and well back, looking down the road, so the runner is a small,
// whole figure low in the frame (about a sixth of its height, feet three-quarters of the way down) and the road ahead is open.
// x: a little off to the side, a three-quarter view. The street parts
// around it (see `part` in engine.ts), so no house, tree or arch fills the screen.
const CAM = { x: 0.6, y: 6.2, z: 10.2, lookY: 0.2, lookZ: -16, near: 1.5 };
export const view: View = { position: [CAM.x, CAM.y, CAM.z], fov: 55, near: CAM.near, far: 140, lookAt: [0, CAM.lookY, CAM.lookZ] };
const DEG = 180 / Math.PI;
const easeFlip = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
// Who runs: a kid each, from Kenney's Mini Characters (CC0), with their own sprint, jump, fall, crouch and fall-over.
// Player 1 wears blue and purple, player 2 green, and each runs on a ring of their own colour, so two runners never blur.
const PEOPLE = ['/assets/people/character-female-c.glb', '/assets/people/character-male-a.glb'];
const MOVES = ['sprint', 'jump', 'fall', 'crouch', 'die'] as const;
type Move = (typeof MOVES)[number];
// Their clothes, repainted in code over the model's palette (32 px cells: column, first row, rows, top and bottom colour), so
// they are the brightest thing on a grey road: [body, head] for each kid.
type Cell = [number, number, number, string, string];
const WEAR: [Cell[], Cell[]][] = [
  [[[1, 4, 4, '#38d6ff', '#0a7bff'], [3, 12, 4, '#ffe14a', '#ff9d0a'], [15, 8, 4, '#ffffff', '#ffd9ec'], [1, 10, 1, '#ff4b2b', '#ff2d55'], [5, 8, 4, '#ffffff', '#ffffff']], [[3, 12, 4, '#ff6fb5', '#e0187a'], [15, 8, 4, '#ffe14a', '#ffb703']]],
  [[[9, 8, 4, '#5dff9b', '#00b86b'], [1, 4, 4, '#ffe14a', '#ff9d0a'], [1, 12, 4, '#ff4b2b', '#ff2d55']], [[5, 12, 4, '#ffe14a', '#ffb703']]],
];
const SCARF = ['#ffd21f', '#ff7a1a'];
const LINES = ['#1d1650', '#0b3b34'];
// The models are toddlers: half of them is head. Stretched into kids who can sprint: longer legs and back, longer arms, a smaller head.
const LEG = 2.1, BACK = 1.15, ARM = 1.05, SLIM = 0.82, HEAD = 0.64, HIP = 0.18;
const TALL = 2.0, LINE = 1.05;
// Alone, the kid turns a touch toward the camera (which stands off to the right), so a face and an arm show past the hair.
const FACE = [10, 0];

function dressed(from: Texture, cells: Cell[]) {
  const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = from.width; c.height = from.height;
  x.drawImage(from.getSource() as unknown as CanvasImageSource, 0, 0);
  const u = c.width / 16;
  for (const [col, row, rows, top, foot] of cells) { const g = x.createLinearGradient(0, row * u, 0, (row + rows) * u); g.addColorStop(0, top); g.addColorStop(1, foot); x.fillStyle = g; x.fillRect(col * u, row * u, u, rows * u); }
  const t = own(new Texture(from.device, { width: c.width, height: c.height, format: from.format, mipmaps: true }));
  t.setSource(c); return t;
}

export async function cast(scene: Scene, hud: Hud, o: { n: number; lane: number; far: number; trackX: (p: number) => number; high: number }) {
  const { n, lane, far, trackX, high } = o, kids = await Promise.all(Array.from({ length: n }, (_, p) => instantiate(PEOPLE[p % PEOPLE.length]))), shells = await Promise.all(Array.from({ length: n }, (_, p) => instantiate(PEOPLE[p % PEOPLE.length])));
  const bursts = makeBursts(scene.root), dark = shade(), hurt = [0, 0];
  const puff = (x: number, y: number, z: number, hex: string, count: number, speed: number, size = 1.7) => bursts.burst(x, y, z, hex, count, speed, size);
  // Speed lines: long pale streaks lying along the way you run, racing down both edges of the road (never across the lanes you are reading). They lie flat: the whole set is tipped over, so y is -z in there.
  const STREAKS = 22, air = instanced(scene.root, shapes.quad(0.12, 4), STREAKS, 0.5), out = (n === 1 ? 0 : 4.2) + lane * 1.5;
  const strew = (i: number) => ({ x: (i % 2 ? -1 : 1) * (out - 0.1 + Math.random() * 0.75), y: 0.07 });
  const wind = Array.from({ length: STREAKS }, (_, i) => { air.paint(i, '#ffffff'); return { ...strew(i), z: far * Math.random() }; });
  air.entity.setLocalEulerAngles(-90, 0, 0);

  // A skinned model each, with its own animation state: sprint loops, the rest are poses it blends into in a few frames.
  const bubbleMesh = shapes.sphere(1.5, 16), bubbleLook = flat('#fbcfe8', { opacity: 0.14 }), ringMesh = shapes.ring(0.62, 0.76, 40);
  const starMesh = shapes.quad(2, 2), starLook = glowLook('#fde047', 1), flashLook = glowLook('#fff7c2', 1);
  const clothMesh = shapes.box(0.2, 0.05, 0.24), wrapMesh = shapes.cylinder(0.29, 0.13, 10), hang = new Quat(), swing = new Quat();
  const runners = kids.map(({ entity: model, asset }, p) => {
    const holder = node(scene.root), turn = node(holder, undefined, undefined, [0, TALL / 2, 0]), body = node(turn, undefined, undefined, [0, -TALL / 2, 0]), meshes = (model.findComponents('render') as unknown as { meshInstances: MeshInstance[] }[]).flatMap((r) => r.meshInstances);
    const box = boundsOf(model), k = TALL / (box.halfExtents.y * 2);
    model.setLocalScale(k, k, k);
    model.setLocalPosition(0, -(box.center.y - box.halfExtents.y) * k, 0);
    model.setLocalEulerAngles(0, 180, 0); // face up the track, away from the camera
    body.addChild(model);
    model.addComponent('anim', { activate: true });
    const anim = model.anim!, tracks = (asset.resource as ContainerResource & { animations: Asset[] }).animations.map((a) => a.resource as AnimTrack);
    anim.loadStateGraph({
      layers: [{ name: 'base', states: [{ name: 'START' }, ...MOVES.map((name) => ({ name, speed: 1, loop: name !== 'jump' && name !== 'die' }))], transitions: [{ from: 'START', to: 'sprint', time: 0, priority: 0 }] }],
      parameters: {},
    });
    for (const name of MOVES) anim.assignAnimation(name, tracks.find((track) => track.name === name)!);
    // Readable from across a room: the kid is lit a little from within so the side away from the sun never goes muddy,
    // and wears a thin dark outline (the ring under them carries the player colour) — a second copy of them, a touch bigger, drawn inside-out in
    // one flat colour, moving in step. Cartoon games do exactly this, and it is what makes a small figure pop off a busy street.
    for (const mi of meshes) { const was = mi.material as StandardMaterial, m = own(was.clone()); m.diffuseMap = dressed(was.diffuseMap!, WEAR[p % WEAR.length][mi.node.name.startsWith('head') ? 1 : 0]); m.emissiveMap = m.diffuseMap; m.emissive = color('#ffffff'); m.emissiveIntensity = 0.5; m.update(); mi.material = m; }
    const line = flat(LINES[p]); line.cull = CULLFACE_FRONT; line.update();
    const shell = shells[p].entity, rim = node(body, undefined, undefined, [0, TALL / 2, 0]);
    rim.setLocalScale(LINE, LINE, LINE);
    shell.setLocalScale(k, k, k); shell.setLocalPosition(0, -(box.center.y - box.halfExtents.y) * k - TALL / 2, 0); shell.setLocalEulerAngles(0, 180, 0);
    rim.addChild(shell);
    for (const mi of (shell.findComponents('render') as unknown as { meshInstances: MeshInstance[] }[]).flatMap((x) => x.meshInstances)) mi.material = line;
    shell.addComponent('anim', { activate: true });
    const echo = shell.anim!;
    echo.loadStateGraph({ layers: [{ name: 'base', states: [{ name: 'START' }, ...MOVES.map((name) => ({ name, speed: 1, loop: name !== 'jump' && name !== 'die' }))], transitions: [{ from: 'START', to: 'sprint', time: 0, priority: 0 }] }], parameters: {} });
    for (const name of MOVES) echo.assignAnimation(name, tracks.find((track) => track.name === name)!);
    // Their own colour, on the road under their feet: a glowing ring that rides with them (and shrinks with the shadow when they jump).
    const ring = node(scene.root, ringMesh, flat(PLAYER_COLORS[p], { opacity: 0.6 }), [0, 0.06, 0]);
    ring.setLocalEulerAngles(-90, 0, 0);
    // A shockwave of their colour across the road when they beat something.
    const wave = node(scene.root, ringMesh, flat(PLAYER_COLORS[p], { opacity: 0.8 }), [0, 0.08, 0]); wave.setLocalEulerAngles(-90, 0, 0); wave.enabled = false;
    // Dizzy stars, for a moment after a crash.
    const stars = [0, 1, 2].map(() => { const e = node(holder, starMesh, starLook); e.enabled = false; return e; });
    const glow = node(holder, starMesh, flashLook, [0, 1.0, -0.3]); glow.enabled = false;
    const bubble = node(holder, bubbleMesh, bubbleLook, [0, 1.1, 0]), shadow = node(scene.root, dark.mesh, dark.look, [0, 0.04, 0]);
    // A scarf in a colour of their own, streaming out behind: the one part of a runner that never stops moving.
    const cloth = lit(SCARF[p % SCARF.length], { emissive: SCARF[p % SCARF.length], glow: 0.45 }), scarf: Entity[] = [];
    node(body, wrapMesh, cloth, [0, TALL * 0.68, -0.04]);
    for (let i = 0; i < 5; i++) { const e = node(scarf[i - 1] ?? body, undefined, undefined, i ? [0, 0, 0.21] : [0.12, TALL * 0.76, 0.1]); node(e, clothMesh, cloth, [0, 0, 0.11]); scarf.push(e); }
    for (const e of [model, shell]) {
      e.translateLocal(0, HIP * (LEG - 1) * k, 0);
      for (const s of ['left', 'right']) { e.findByName(`leg-${s}`)!.setLocalScale(1, LEG, 1); e.findByName(`arm-${s}`)!.setLocalScale(ARM, 0.72, 0.72); }
      e.findByName('torso')!.setLocalScale(SLIM, BACK, 1); e.findByName('head')!.setLocalScale(HEAD / SLIM, HEAD / BACK, HEAD);
    }
    const limbs = [model, shell].map((e) => ['left', 'right'].map((s) => [e.findByName(`leg-${s}`)!, e.findByName(`arm-${s}`)!]));
    return { limbs, scarf, holder, echo, wave, turn, body, glow, anim, meshes, bubble, shadow, ring, stars, now: 'sprint' as Move, x: 0, was: 0, squash: 0, stretch: 0, knock: 0, spin: 0, flip: 0, flipping: false, bob: 0, pulse: 0, slide: 0, boom: 0, airTime: 0, stride: 0, flash: 0, twirl: 0 }; // twirl: 1 → 0, one full turn on the spot
  });
  const look = { x: 0, y: 0 }, at = (p: number) => trackX(p) + runners[p].x;
  let step = 0, shake = 0, kick = 0, thud = 0;

  return {
    runners,
    // Put runner `p` where the body is. Returns the lane it is in (-1, 0, 1).
    // Height and lane come straight from the body, every frame. Everything else — squash, stretch, tumble, stars — is
    // added on top of that, so it can be as big as it likes without ever making the runner late.
    move(p: number, pl: Body, dt: number, t: number, speed: number, shield: boolean) {
      const R = runners[p], air = isAir(pl), low = isLow(pl); // from the moment the move is clearly under way, not when it completes
      hurt[p] = Math.max(0, hurt[p] - dt);
      // Analog steering: the runner is wherever your body puts it, continuously — with a gentle pull toward the
      // nearest lane centre so you settle into lanes instead of hovering on the lines.
      const free = pl.steer * lane * 1.1, target = free + (Math.round(free / lane) * lane - free) * 0.35;
      const was = R.x;
      R.x += (Math.max(-lane * 1.1, Math.min(lane * 1.1, target)) - R.x) * Math.min(1, dt * 18);
      const vx = (R.x - was) / Math.max(dt, 1e-3), up = Math.max(0, pl.lift) * high;
      show(R.holder, pl.present);
      R.holder.setLocalPosition(at(p), up, 0);
      // Landing: the moment the feet come back down, a squash that springs back, a puff of dust, a thud.
      if (R.was > 0.35 && up < 0.05 && t >= 0 && pl.present) { R.squash = Math.min(1, R.was / 1.6); if (n === 1) thud = R.squash; puff(at(p), 0.15, 0.3, '#ffffff', 22, 5.5, 2.2); sfx('impactSoft_heavy', { vol: 0.25 + R.squash * 0.3 }); }
      if (R.was < 0.05 && up > 0.05) R.stretch = 1;
      R.was = up;
      // A big jump becomes a somersault: the longer you stay up, the further round you go, and you always land on your feet.
      R.airTime = up > 0.05 ? R.airTime + dt : 0;
      if (R.airTime > 0.12 && up > 0.9 && !R.flipping && R.knock === 0) R.flipping = true;
      if (R.flipping) { R.flip = Math.min(1, R.flip + dt * 2.6); if (R.flip >= 1 || up < 0.05) { R.flipping = false; R.flip = 0; } }
      // Little puffs of dust from the feet at every stride, so the road feels like ground and the speed shows.
      if (up < 0.05 && R.now === 'sprint' && pl.present && t >= 0 && (R.stride -= dt) < 0) { R.stride = 0.25 * 13 / Math.max(8, speed); puff(at(p) + (Math.random() - 0.5) * 0.4, 0.08, 0.9, '#e4dfe6', 2, 1.6, 1.1); }
      R.flash = Math.max(0, R.flash - dt * 4);
      if (show(R.glow, R.flash > 0.02)) { const k = 0.6 + (1 - R.flash) * 1.4; R.glow.setLocalScale(k, k, 1); glowAs(R.glow, '#fff7c2', R.flash); }
      R.squash = Math.max(0, R.squash - dt * 5); R.stretch = Math.max(0, R.stretch - dt * 4);
      // Leaning into the turn: the whole kid banks toward where they are going, and turns their head a little that way.
      const bank = Math.max(-0.32, Math.min(0.32, -vx * 0.03)) - pl.steer * 0.1;
      R.knock = Math.max(0, R.knock - dt * 2.2); R.spin += dt * 9;
      const wobble = R.knock > 0 ? Math.sin(t * 34) * 0.25 * R.knock : 0;
      // A sprinter leans into the run and rolls their shoulders with each stride; it all rides on top of where the body is.
      const running = R.now === 'sprint' && up < 0.05, pace = Math.min(1, speed / 20), stride = (t * speed) / 1.6;
      R.bob += ((running ? 1 : 0) - R.bob) * Math.min(1, dt * 10);
      // Ducking is a slide: lean right back, feet first, with the road spraying up from under you.
      R.slide += ((R.now === 'crouch' ? 1 : 0) - R.slide) * Math.min(1, dt * 22);
      if (R.now === 'crouch' && pl.present && t >= 0 && Math.random() < dt * 30) bursts.burst(at(p) + (Math.random() - 0.5) * 0.6, 0.05, 0.6, '#e7e5e4', 2, 2.5);
      R.turn.setLocalEulerAngles(-easeFlip(R.flip) * 360 + R.bob * (8 + 8 * pace) - R.slide * 42, 0, R.bob * Math.sin(stride * Math.PI) * 5); // about the middle of the body, not the feet
      R.turn.setLocalPosition(0, TALL / 2 + Math.sin(R.twirl * Math.PI) * 0.55 + R.bob * Math.abs(Math.sin(stride * Math.PI)) * 0.1, 0);
      R.twirl = Math.max(0, R.twirl - dt * 2.3);
      R.holder.setLocalEulerAngles(-R.knock * 35, easeFlip(1 - R.twirl) * 360 + FACE[n === 1 ? 0 : 1] + Math.max(-25, Math.min(25, -vx * 2.2)), (bank + wobble) * DEG);
      show(R.bubble, shield);
      for (const [i, s] of R.stars.entries()) { if (show(s, R.knock > 0.05)) { const a = R.spin + (i * Math.PI * 2) / 3; s.setLocalPosition(Math.cos(a) * 0.6, TALL + 0.25 + Math.sin(a * 2) * 0.08, Math.sin(a) * 0.6); s.setLocalScale(R.knock * 0.32, R.knock * 0.32, 1); } }
      if (show(R.shadow, pl.present)) { const k = 1.5 / (1 + up * 0.5); R.shadow.setLocalPosition(at(p), 0.04, 0.1); R.shadow.setLocalScale(k, 1, k * 0.8); } // the shadow stays on the road and shrinks as you leave it
      R.pulse = Math.max(0, R.pulse - dt * 3); R.boom = Math.max(0, R.boom - dt * 2.4);
      if (show(R.wave, R.boom > 0.02)) { const k = 1 + (1 - R.boom) * 4.5; R.wave.setLocalPosition(at(p), 0.08, 0.1); R.wave.setLocalScale(k, k * 0.85, k); fade(R.wave, R.boom * 0.8); }
      if (show(R.ring, pl.present)) { const k = (1 + R.pulse * R.pulse * 1.2) / (1 + up * 0.35); R.ring.setLocalPosition(at(p), 0.06, 0.05); R.ring.setLocalScale(k, k * 0.85, k); }
      // The runner is your body, continuously: it sinks as you start to bend and stretches as you rise, before any
      // jump or duck has "triggered" — so the screen answers the first centimetre of every move.
      const bend = Math.max(-0.3, Math.min(0.12, pl.lift * 0.4)), sq = R.squash * 0.35 - R.stretch * 0.18;
      R.body.setLocalScale(1 - bend * 0.5 + sq * 0.8, 1 + bend - sq, 1 - bend * 0.5 + sq * 0.8);
      const want: Move = air ? (pl.liftV > 0 || up < 0.6 ? 'jump' : 'fall') : low ? 'crouch' : 'sprint';
      if (want !== R.now) {
        R.anim.baseLayer?.transition(want, want === 'fall' ? 0.15 : 0.06); R.echo.baseLayer?.transition(want, want === 'fall' ? 0.15 : 0.06);
        // Every move is answered the instant it is seen: a whoosh and dust at take-off, a scrape into the slide.
        if (t >= 0 && pl.present && want !== 'fall' && R.now !== 'fall') {
          if (want === 'jump') { sfx('maximize', { vol: 0.45 }); puff(at(p), 0.15, 0.3, '#ffffff', 14, 4); }
          if (want === 'crouch') { sfx('minimize', { vol: 0.45 }); bursts.burst(at(p), 0.1, 0.6, '#e7e5e4', 8, 2.5); }
        }
        R.now = want;
      }
      // The model's own sprint holds its arms out like a toy. These pump: each arm swings hard against the leg on its side.
      // (The engine has posed the bones by now; this bends that pose, in the runner and in its outline alike.)
      if (R.bob > 0.02) for (const sides of R.limbs) sides.forEach(([leg, arm], i) => {
        const reach = Math.max(-1.3, Math.min(1.3, 2 * Math.asin(Math.max(-1, Math.min(1, leg.getLocalRotation().x)))));
        hang.setFromAxisAngle(Vec3.BACK, i ? 62 : -62); swing.setFromAxisAngle(Vec3.RIGHT, -reach * DEG * 1.05).mul(hang);
        arm.setLocalRotation(hang.slerp(arm.getLocalRotation(), swing, R.bob));
      });
      const flow = pace * 0.5 + 0.5, climb = air ? Math.max(-38, Math.min(38, pl.liftV * 12)) : 0;
      for (const [i, e] of R.scarf.entries()) e.setLocalEulerAngles((i ? 0 : -20) + climb / 5 + Math.sin(t * 17 - i * 1.15) * (6 + i * 3) * flow, Math.max(-14, Math.min(14, -vx * 1.6)) + Math.sin(t * 11 - i * 0.9) * 9 + (i ? 0 : 48), 0);
      R.echo.speed = R.anim.speed = R.now === 'sprint' ? speed / 13 : 1;
      return Math.round(R.x / lane);
    },
    // ---- what run.ts tells us happened ----
    coin(p: number, nth: number) { hitSound('pepSound', nth, 0.5); puff(at(p), 1.1, -0.4, '#fde047', 9, 5); runners[p].flash = Math.max(runners[p].flash, 0.55); },
    power(p: number) { bursts.burst(at(p), 1.3, 0, '#f472b6', 30, 8); },
    clear(p: number, combo: number, kind: Hit, lanes: number[]) {
      // The thing you beat answers too, right where it is as it flies past: dust kicked off the barrel tops under your
      // feet, sparks off the beam over your head, a gust off the side of the crates you slipped past.
      const x = trackX(p);
      if (kind === 'barrels') for (const l of [-1, 0, 1]) bursts.burst(x + l * lane, 1.3, 0.4, '#fbbf24', 7, 4, 1.7);
      else if (kind === 'beam') for (let k = -2; k <= 2; k++) bursts.burst(x + k * lane * 0.8, 2.45, 0.3, k % 2 ? '#a5f3fc' : '#ffffff', 5, 5, 1.7);
      else for (const l of lanes) bursts.burst(x + l * lane - Math.sign(l - runners[p].x / lane || 1) * lane * 0.45, 1.4, 0.4, '#ffffff', 8, 3.5, 1.7);
      hitSound('phaseJump', combo, 0.35);
      const word = combo >= 10 ? 'Unstoppable!' : combo >= 6 ? 'Awesome!' : combo >= 3 ? 'Great!' : 'Nice!';
      const aside = n === 1 ? at(p) : trackX(p) - 1.2; // two runners: praise stays on its own side, clear of the other's cues
      if (combo % 5) hud.pop(aside, TALL + 1.7, combo >= 3 ? `${word} ×${combo}` : word, '#fde047', 0, (n === 1 ? 1.7 : 1.35) + Math.min(0.7, combo * 0.08));
      puff(at(p), 1.2, 0, PLAYER_COLORS[p], 14 + Math.min(20, combo * 2), 8, 2); puff(at(p), 1.2, 0, '#fde047', 14, 9, 1.6); puff(at(p), 0.2, 0.2, '#ffffff', 10, 5);
      runners[p].flash = 1; runners[p].pulse = 1; runners[p].boom = 1; kick = Math.min(1, 0.6 + combo * 0.05);
      // Every fifth in a row is a moment: a banner across the stage, a gold flash, a fanfare, a fountain of gold.
      if (combo % 5 === 0) { hud.pop(aside, TALL + 1.9, `${combo} in a row!`, '#fde047', 0, n === 1 ? 2.8 : 2); hud.flash('#fde047'); sfx('powerUp', { vol: 0.7 }); for (let k = 0; k < 3; k++) bursts.burst(at(p) + (k - 1) * 0.6, 1.6, 0, '#fde047', 16, 9); }
    },
    saved(p: number) { sfx('impactGlass_heavy'); bursts.burst(at(p), 1.2, 0, '#f472b6', 40, 10); },
    crash(p: number, kind: Hit) {
      hurt[p] = 0.5; runners[p].knock = 1; shake = 1;
      sfx(kind === 'beam' ? 'impactMetal_heavy' : 'impactWood_heavy'); hud.shake(); hud.flash('#ef4444'); hitStop(110);
      bursts.burst(at(p), 1.2, 0, kind === 'beam' ? '#22d3ee' : '#b45309', 40, 11); // the obstacle goes to splinters
    },
    // Once a frame, after the runners: footsteps, wind, particles, camera. `rush` (0..1) is how far into its top speed this run is.
    after(dt: number, o: { move: number; speed: number; dist: number; rush: number }) {
      const { move, speed, dist, rush } = o;
      if ((step -= dt) < 0) { step = 3.4 / speed; sfx('footstep_concrete', { vol: 0.25 }); }
      const gust = Math.min(1, 0.3 + rush * 0.5 + kick * 0.6); // a clear sets them all racing
      wind.forEach((w, i) => { if ((w.z += move * (1.7 + kick)) > 8) Object.assign(w, strew(i), { z: far * (0.3 + 0.6 * Math.random()) }); air.place(i, w.x, -w.z, w.y, 0.8 + gust); air.fade(i, gust * 0.9 * Math.min(1, (w.z - far) / 25)); });
      air.commit();
      // The camera runs with you: it leans into your lean, sinks a little in a slide, and the view widens as the pace picks up.
      const lead = players[0], sway = n === 1 ? runners[0].x / lane * 0.9 : 0, rise = n === 1 ? Math.min(1.2, runners[0].was * 0.35) : 0, cam = scene.camera;
      look.x += (sway - look.x) * Math.min(1, dt * 5); look.y += ((isLow(lead) && n === 1 ? -0.5 : rise) - look.y) * Math.min(1, dt * 6);
      shake = Math.max(0, shake - dt * 3); const jolt = shake * shake * 0.35; thud = Math.max(0, thud - dt * 4.5); const dip = Math.sin(thud * Math.PI) * 0.22; // the ground gives a little under a landing
      const punch = kick * kick; // a clear widens the view in a burst of speed and lets it ease back; the runner stays where you are looking
      cam.setPosition(CAM.x * (n === 1 ? 1 : 0) + look.x * 0.5 + (Math.random() - 0.5) * jolt, CAM.y - dip + punch * 0.15 + look.y + Math.sin(dist * 0.9) * 0.035 + (Math.random() - 0.5) * jolt, CAM.z); cam.lookAt(look.x * 1.2, CAM.lookY + look.y * 0.5, CAM.lookZ); cam.rotateLocal(0, 0, -look.x * 4);
      kick = Math.max(0, kick - dt * 2.2);
      cam.camera!.fov = 55 + Math.min(9, rush * 9) + punch * 8;
      bursts.update(dt);
    },
  };
}
