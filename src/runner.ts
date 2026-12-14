// The runners, the camera that follows them, and everything that happens because of them: dust, splinters, sparkle, wind.
// run.ts decides what happened (a barrel cleared, a coin taken, a crash); this file decides how it looks, sounds and feels.
// A runner IS the player's body: where it is and how high it is comes straight from `pl` every frame, never eased away.
import type { AnimTrack, Asset, ContainerResource, MeshInstance, StandardMaterial } from 'playcanvas';
import { isAir, isLow, players, type Player } from './pose.ts';
import { boundsOf, color, flat, instanced, instantiate, node, own, shade, shapes, show, type Scene, type View } from './engine.ts';
import { PLAYER_COLORS, bursts as makeBursts, hitSound, hitStop, sfx, type Hud } from './kit.ts';

export type Body = Pick<Player, 'present' | 'lift' | 'liftV' | 'steer'>;
export type Hit = 'barrels' | 'beam' | 'crates';
export const view: View = { position: [0, 4.4, 8.5], fov: 55, near: 0.1, far: 140, lookAt: [0, 1.6, -12] };
const DEG = 180 / Math.PI;

export async function cast(scene: Scene, hud: Hud, o: { n: number; lane: number; far: number; trackX: (p: number) => number }) {
  const { n, lane, far, trackX } = o, robots = await Promise.all(Array.from({ length: n }, () => instantiate('/assets/robot.glb')));
  const bursts = makeBursts(scene.root), dark = shade(), hurt = [0, 0];
  // Air rushing past: faint streaks, out at the sides only (never across the road you are reading), once you are really moving.
  const STREAKS = 26, air = instanced(scene.root, shapes.quad(0.02, 1), STREAKS, 0.5), wind = Array.from({ length: STREAKS }, (_, i) => { air.paint(i, '#ffffff'); return { x: (i % 2 ? -1 : 1) * (4 + Math.random() * 8), y: 0.6 + Math.random() * 6, z: far * Math.random() }; });

  // A skinned model each, with its own animation state. Running loops; Jump and Sitting are held poses we blend into.
  const bubbleMesh = shapes.sphere(1.5, 16), bubbleLook = flat('#f472b6', { opacity: 0.25 });
  const runners = robots.map(({ entity: model, asset }, p) => {
    const holder = node(scene.root), meshes = (model.findComponents('render') as unknown as { meshInstances: MeshInstance[] }[]).flatMap((r) => r.meshInstances);
    const k = 2.1 / (boundsOf(model).halfExtents.y * 2); // every robot is 2.1 tall
    model.setLocalScale(k, k, k);
    model.setLocalEulerAngles(0, 180, 0); // face up the track, away from the camera
    const paints = new Map<StandardMaterial, StandardMaterial>();
    for (const mi of meshes) {
      const was = mi.material as StandardMaterial;
      if (was.name !== 'Main') continue;
      if (!paints.has(was)) { const m = own(was.clone()); m.diffuse = color(PLAYER_COLORS[p]); m.update(); paints.set(was, m); }
      mi.material = paints.get(was)!;
    }
    holder.addChild(model);
    model.addComponent('anim', { activate: true });
    const anim = model.anim!;
    anim.loadStateGraph({
      layers: [{ name: 'base', states: [{ name: 'START' }, { name: 'Running', speed: 1, loop: true }, { name: 'Jump', speed: 1, loop: false }, { name: 'Sitting', speed: 1, loop: false }], transitions: [{ from: 'START', to: 'Running', time: 0, priority: 0 }] }],
      parameters: {},
    });
    for (const name of ['Running', 'Jump', 'Sitting']) anim.assignAnimation(name, (asset.resource as ContainerResource & { animations: Asset[] }).animations.map((a) => a.resource as AnimTrack).find((track) => track.name === name)!);
    const bubble = node(holder, bubbleMesh, bubbleLook, [0, 1.1, 0]), shadow = node(scene.root, dark.mesh, dark.look, [0, 0.04, 0]);
    return { holder, anim, bubble, shadow, paints, now: 'Running', x: 0 };
  });
  const look = { x: 0, y: 0 }, at = (p: number) => trackX(p) + runners[p].x;
  let step = 0;

  return {
    runners,
    // Put runner `p` where the body is. Returns the lane it is in (-1, 0, 1).
    move(p: number, pl: Body, dt: number, t: number, speed: number, shield: boolean) {
      const R = runners[p], air = isAir(pl), low = isLow(pl); // from the moment the move is clearly under way, not when it completes
      hurt[p] = Math.max(0, hurt[p] - dt);
      // Analog steering: the runner is wherever your body puts it, continuously — with a gentle pull toward the
      // nearest lane centre so you settle into lanes instead of hovering on the lines.
      const free = pl.steer * lane * 1.1, target = free + (Math.round(free / lane) * lane - free) * 0.35;
      R.x += (Math.max(-lane * 1.1, Math.min(lane * 1.1, target)) - R.x) * Math.min(1, dt * 18);
      show(R.holder, pl.present);
      R.holder.setLocalPosition(at(p), Math.max(0, pl.lift) * 2.4, 0);
      // The robot leans as you lean, and turns a little into a lane change.
      R.holder.setLocalEulerAngles(0, (target - R.x) * -0.25 * DEG, (-pl.steer * 0.3 + (hurt[p] > 0 ? Math.sin(t * 40) * 0.15 : 0)) * DEG);
      show(R.bubble, shield);
      if (show(R.shadow, pl.present)) { const up = Math.max(0, pl.lift) * 2.4, k = 1.7 / (1 + up * 0.5); R.shadow.setLocalPosition(at(p), 0.04, 0.1); R.shadow.setLocalScale(k, 1, k * 0.8); } // the shadow stays on the road and shrinks as you leave it
      // The runner is your body, continuously: it sinks as you start to bend and stretches as you rise, before any
      // jump or duck has "triggered" — so the screen answers the first centimetre of every move.
      const bend = Math.max(-0.3, Math.min(0.12, pl.lift * 0.4));
      R.holder.setLocalScale(1 - bend * 0.5, 1 + bend, 1);
      const want = air ? 'Jump' : low ? 'Sitting' : 'Running';
      if (want !== R.now) {
        R.anim.baseLayer?.transition(want, 0.08);
        // Every move is answered the instant it is seen: a whoosh and dust at take-off, a thud on landing, a scrape into the slide.
        if (t >= 0 && pl.present) {
          sfx(want === 'Jump' ? 'maximize' : want === 'Sitting' ? 'minimize' : 'impactSoft_heavy', { vol: want === 'Running' ? 0.3 : 0.45 });
          if (want !== 'Sitting') bursts.burst(at(p), 0.15, 0.3, '#e7e5e4', 10, 3);
        }
        R.now = want;
      }
      R.anim.speed = R.now === 'Running' ? speed / 11 : 1;
      return Math.round(R.x / lane);
    },
    // ---- what run.ts tells us happened ----
    coin(p: number, nth: number) { hitSound('pepSound', nth, 0.5); bursts.burst(at(p), 1.1, 0, '#fde047', 6, 4); },
    power(p: number) { bursts.burst(at(p), 1.3, 0, '#f472b6', 30, 8); },
    clear(_p: number, combo: number) { hitSound('phaseJump', combo, 0.35); },
    saved(p: number) { sfx('impactGlass_heavy'); bursts.burst(at(p), 1.2, 0, '#f472b6', 40, 10); },
    crash(p: number, kind: Hit) {
      hurt[p] = 0.5;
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
      cam.setPosition(look.x * 0.8, 4.4 + look.y + Math.sin(dist * 0.9) * 0.035, 8.5); cam.lookAt(look.x * 1.6, 1.6 + look.y * 0.5, -12); cam.rotateLocal(0, 0, -look.x * 2.2);
      cam.camera!.fov = 55 + Math.min(9, rush * 9);
      bursts.update(dt);
    },
  };
}
