// The runners, the camera that follows them, and everything that happens because of them: dust, splinters, sparkle, wind.
// run.ts decides what happened (a barrel cleared, a coin taken, a crash); this file decides how it looks, sounds and feels.
// A runner IS the player's body: where it is and how high it is comes straight from `pl` every frame, never eased away.
import type { AnimTrack, Asset, ContainerResource, MeshInstance } from 'playcanvas';
import { isAir, isLow, players, type Player } from './pose.ts';
import { boundsOf, flat, glowLook, instanced, instantiate, node, shade, shapes, show, type Scene, type View } from './engine.ts';
import { PLAYER_COLORS, bursts as makeBursts, hitSound, hitStop, sfx, type Hud } from './kit.ts';

export type Body = Pick<Player, 'present' | 'lift' | 'liftV' | 'steer'>;
export type Hit = 'barrels' | 'beam' | 'crates';
export const view: View = { position: [0, 4.4, 8.5], fov: 55, near: 0.1, far: 140, lookAt: [0, 1.6, -12] };
const DEG = 180 / Math.PI;
// Who runs: a kid each, from Kenney's Mini Characters (CC0), with their own sprint, jump, fall, crouch and fall-over.
// Player 1 wears blue and purple, player 2 green, and each runs on a ring of their own colour, so two runners never blur.
const PEOPLE = ['/assets/people/character-female-c.glb', '/assets/people/character-male-a.glb'];
const MOVES = ['sprint', 'jump', 'fall', 'crouch', 'die'] as const;
type Move = (typeof MOVES)[number];
const TALL = 2.0;

export async function cast(scene: Scene, hud: Hud, o: { n: number; lane: number; far: number; trackX: (p: number) => number }) {
  const { n, lane, far, trackX } = o, kids = await Promise.all(Array.from({ length: n }, (_, p) => instantiate(PEOPLE[p % PEOPLE.length])));
  const bursts = makeBursts(scene.root), dark = shade(), hurt = [0, 0];
  // Air rushing past: faint streaks, out at the sides only (never across the road you are reading), once you are really moving.
  const STREAKS = 26, air = instanced(scene.root, shapes.quad(0.02, 1), STREAKS, 0.5), wind = Array.from({ length: STREAKS }, (_, i) => { air.paint(i, '#ffffff'); return { x: (i % 2 ? -1 : 1) * (4 + Math.random() * 8), y: 0.6 + Math.random() * 6, z: far * Math.random() }; });

  // A skinned model each, with its own animation state: sprint loops, the rest are poses it blends into in a few frames.
  const bubbleMesh = shapes.sphere(1.5, 16), bubbleLook = flat('#f472b6', { opacity: 0.25 }), ringMesh = shapes.ring(0.58, 0.8, 40);
  const starMesh = shapes.quad(2, 2), starLook = glowLook('#fde047', 1);
  const runners = kids.map(({ entity: model, asset }, p) => {
    const holder = node(scene.root), body = node(holder), meshes = (model.findComponents('render') as unknown as { meshInstances: MeshInstance[] }[]).flatMap((r) => r.meshInstances);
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
    // Their own colour, on the road under their feet: a glowing ring that rides with them (and shrinks with the shadow when they jump).
    const ring = node(scene.root, ringMesh, flat(PLAYER_COLORS[p], { opacity: 0.9 }), [0, 0.06, 0]);
    ring.setLocalEulerAngles(-90, 0, 0);
    // Dizzy stars, for a moment after a crash.
    const stars = [0, 1, 2].map(() => { const e = node(holder, starMesh, starLook); e.enabled = false; return e; });
    const bubble = node(holder, bubbleMesh, bubbleLook, [0, 1.1, 0]), shadow = node(scene.root, dark.mesh, dark.look, [0, 0.04, 0]);
    return { holder, body, anim, meshes, bubble, shadow, ring, stars, now: 'sprint' as Move, x: 0, was: 0, squash: 0, stretch: 0, knock: 0, spin: 0 };
  });
  const look = { x: 0, y: 0 }, at = (p: number) => trackX(p) + runners[p].x;
  let step = 0, shake = 0;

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
      const vx = (R.x - was) / Math.max(dt, 1e-3), up = Math.max(0, pl.lift) * 2.4;
      show(R.holder, pl.present);
      R.holder.setLocalPosition(at(p), up, 0);
      // Landing: the moment the feet come back down, a squash that springs back, a puff of dust, a thud.
      if (R.was > 0.35 && up < 0.05 && t >= 0 && pl.present) { R.squash = Math.min(1, R.was / 1.6); bursts.burst(at(p), 0.1, 0.2, '#e7e5e4', 14, 4); sfx('impactSoft_heavy', { vol: 0.25 + R.squash * 0.3 }); }
      if (R.was < 0.05 && up > 0.05) R.stretch = 1;
      R.was = up;
      R.squash = Math.max(0, R.squash - dt * 5); R.stretch = Math.max(0, R.stretch - dt * 4);
      // Leaning into the turn: the whole kid banks toward where they are going, and turns their head a little that way.
      const bank = Math.max(-0.32, Math.min(0.32, -vx * 0.03)) - pl.steer * 0.1;
      R.knock = Math.max(0, R.knock - dt * 2.2); R.spin += dt * 9;
      const wobble = R.knock > 0 ? Math.sin(t * 34) * 0.25 * R.knock : 0;
      R.holder.setLocalEulerAngles(-R.knock * 35, Math.max(-25, Math.min(25, -vx * 2.2)), (bank + wobble) * DEG);
      show(R.bubble, shield);
      for (const [i, s] of R.stars.entries()) { if (show(s, R.knock > 0.05)) { const a = R.spin + (i * Math.PI * 2) / 3; s.setLocalPosition(Math.cos(a) * 0.6, TALL + 0.25 + Math.sin(a * 2) * 0.08, Math.sin(a) * 0.6); s.setLocalScale(R.knock * 0.32, R.knock * 0.32, 1); } }
      if (show(R.shadow, pl.present)) { const k = 1.5 / (1 + up * 0.5); R.shadow.setLocalPosition(at(p), 0.04, 0.1); R.shadow.setLocalScale(k, 1, k * 0.8); } // the shadow stays on the road and shrinks as you leave it
      if (show(R.ring, pl.present)) { const k = 1 / (1 + up * 0.35); R.ring.setLocalPosition(at(p), 0.06, 0.05); R.ring.setLocalScale(k, k * 0.85, k); }
      // The runner is your body, continuously: it sinks as you start to bend and stretches as you rise, before any
      // jump or duck has "triggered" — so the screen answers the first centimetre of every move.
      const bend = Math.max(-0.3, Math.min(0.12, pl.lift * 0.4)), sq = R.squash * 0.35 - R.stretch * 0.18;
      R.body.setLocalScale(1 - bend * 0.5 + sq * 0.8, 1 + bend - sq, 1 - bend * 0.5 + sq * 0.8);
      const want: Move = air ? (pl.liftV > 0 || up < 0.6 ? 'jump' : 'fall') : low ? 'crouch' : 'sprint';
      if (want !== R.now) {
        R.anim.baseLayer?.transition(want, want === 'fall' ? 0.15 : 0.06);
        // Every move is answered the instant it is seen: a whoosh and dust at take-off, a scrape into the slide.
        if (t >= 0 && pl.present && want !== 'fall' && R.now !== 'fall') {
          if (want === 'jump') { sfx('maximize', { vol: 0.45 }); bursts.burst(at(p), 0.15, 0.3, '#e7e5e4', 10, 3); }
          if (want === 'crouch') { sfx('minimize', { vol: 0.45 }); bursts.burst(at(p), 0.1, 0.6, '#e7e5e4', 8, 2.5); }
        }
        R.now = want;
      }
      R.anim.speed = R.now === 'sprint' ? speed / 13 : 1;
      return Math.round(R.x / lane);
    },
    // ---- what run.ts tells us happened ----
    coin(p: number, nth: number) { hitSound('pepSound', nth, 0.5); bursts.burst(at(p), 1.1, 0, '#fde047', 6, 4); },
    power(p: number) { bursts.burst(at(p), 1.3, 0, '#f472b6', 30, 8); },
    clear(_p: number, combo: number) { hitSound('phaseJump', combo, 0.35); },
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
      wind.forEach((w, i) => { if ((w.z += move * 2.2) > 9) { w.z = far * (0.4 + 0.6 * Math.random()); w.x = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 8); w.y = 0.6 + Math.random() * 6; } air.place(i, w.x, w.y, w.z, 1 + rush * 3); air.fade(i, Math.max(0, rush - 0.25) * 0.3); });
      air.commit();
      // The camera runs with you: it leans into your lean, sinks a little in a slide, and the view widens as the pace picks up.
      const lead = players[0], sway = n === 1 ? lead.steer * 0.9 : 0, cam = scene.camera;
      look.x += (sway - look.x) * Math.min(1, dt * 5); look.y += ((isLow(lead) && n === 1 ? -0.5 : 0) - look.y) * Math.min(1, dt * 6);
      shake = Math.max(0, shake - dt * 3); const jolt = shake * shake * 0.35;
      cam.setPosition(look.x * 0.8 + (Math.random() - 0.5) * jolt, 4.4 + look.y + Math.sin(dist * 0.9) * 0.035 + (Math.random() - 0.5) * jolt, 8.5); cam.lookAt(look.x * 1.6, 1.6 + look.y * 0.5, -12); cam.rotateLocal(0, 0, -look.x * 2.2);
      cam.camera!.fov = 55 + Math.min(9, rush * 9);
      bursts.update(dt);
    },
  };
}
