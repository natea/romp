// The places you run through, and the things in the road: sky, light, ground, scenery, obstacles, coins and power-ups.
// run.ts asks for a world once, calls `build[kind]` for whatever it puts on the track, and `world.drive` every frame.
import type { Entity } from 'playcanvas';
import { fitted, glowLook, ground, lit, node, shade, shapes, sky, type Scene, type View } from './engine.ts';

export const FAR = -70, LANE = 1.7; // where things come into being, and how wide a lane is
const A = '/assets/kit/', C = '/assets/city/';
const FOREST = { sky: '#7dd3fc', ground: '#3f6212', road: '#a8a29e', props: [A + 'tree.glb', A + 'tree-pine.glb', A + 'rocks.glb', A + 'tree.glb', A + 'mushrooms.glb', A + 'tree-pine.glb'], size: [4.5, 5.5, 1.6, 5, 1.2, 6] };
const CITY = { sky: '#1e1b4b', ground: '#27272a', road: '#3f3f46', props: ['a', 'c', 'e', 'skyscraper-a', 'g', 'skyscraper-b'].map((b) => `${C}building-${b}.glb`), size: [7, 8, 7, 14, 8, 16] };

export type Kind = 'barrels' | 'beam' | 'crates' | 'coins' | 'magnet' | 'shield' | 'double';

export async function makeWorld({ scene, root, n, stage, trackX, view }: { scene: Scene; root: Entity; n: number; stage: number; trackX: (p: number) => number; view: View }) {
  const theme = stage >= 3 ? CITY : FOREST;
  // The world: a real sky behind (sun, clouds and hills — or stars, a moon and a lit skyline for the city stages), a
  // ground drawn in one shader (mown grass or paving, asphalt, lane lines, kerbs), and haze the colour of the horizon.
  const night = theme === CITY, haze = night ? '#2b1a5c' : '#cfe8f5', tracks = Array.from({ length: n }, (_, p) => trackX(p));
  scene.sky(haze); scene.fog(haze, 34, 80); scene.ambient(night ? '#aab4ff' : '#fff6e5', night ? 0.6 : 0.85);
  const heaven = sky(scene, night, 0.63, view), earth = ground(scene, { tracks, lane: LANE, city: night, fog: haze, fogFrom: 34, fogTo: 80, size: [220, -FAR + 60], z: FAR / 2 - 5 });

  // Models: every instance is a clone of one fitted original.
  const N = '/assets/nature/', small = night ? [C + 'detail-parasol-a.glb', C + 'detail-parasol-b.glb', A + 'flag.glb', A + 'crate.glb', A + 'barrel.glb', A + 'fence-straight.glb'] : [N + 'plant_bush.glb', N + 'flower_redA.glb', N + 'grass_large.glb', N + 'plant_bushLarge.glb', N + 'flower_yellowA.glb', N + 'stump_round.glb', N + 'rock_largeA.glb', N + 'flower_purpleA.glb', N + 'log_stack.glb', N + 'mushroom_redGroup.glb', N + 'fence_simple.glb', N + 'sign.glb'];
  const smallSize = night ? [2.2, 2.2, 2.4, 1.2, 1.2, 1.8] : [1.5, 0.8, 0.9, 2.2, 0.8, 1.0, 1.6, 0.8, 1.8, 0.9, 1.6, 1.4];
  const distant = night ? [C + 'low-detail-building-a.glb', C + 'low-detail-building-c.glb', C + 'low-detail-building-e.glb', C + 'low-detail-building-wide-a.glb'] : [N + 'tree_oak.glb', N + 'tree_fat.glb', N + 'tree_detailed.glb', N + 'tree_pineTallA.glb'];
  const [barrel, crate, coin, star, heart, props, nearProps, farProps] = await Promise.all([
    fitted(A + 'barrel.glb', 1.35, true), fitted(A + 'crate-strong.glb', 1.6, true), fitted(A + 'coin-gold.glb', 0.8), fitted(A + 'star.glb', 1.2), fitted(A + 'heart.glb', 1.2),
    Promise.all(theme.props.map((url, i) => fitted(url, theme.size[i], true))),
    Promise.all(small.map((url, i) => fitted(url, smallSize[i], true))), Promise.all(distant.map((url, i) => fitted(url, night ? 15 + i * 3 : 9 + i * 1.5, true))),
  ]);

  const dark = shade(), gold = glowLook('#fde047', 0.75), glowQuad = shapes.quad(2, 2);
  const glow = (hex: string) => lit(hex, { emissive: hex, glow: 1.5 });
  // Built once and shared by every beam and magnet that ever spawns — nothing is allocated on the GPU mid-run.
  const barMesh = shapes.box(LANE * 3.4, 0.5, 0.5), postMesh = shapes.box(0.3, 2.7, 0.3), ringMesh = shapes.arch(0.5, 0.16);
  const barLook = glow('#22d3ee'), postLook = lit('#52525b'), ringLook = glow('#ef4444');
  const put = (group: Entity, template: Entity, x: number, y: number, z: number) => { const e = template.clone() as Entity; e.setLocalPosition(x, y, z); group.addChild(e); return e; };
  const build: Record<Kind, (group: Entity, lanes: number[]) => Entity[]> = {
    barrels: (g) => { node(g, dark.mesh, dark.look, [0, 0.03, 0]).setLocalScale(LANE * 3.4, 1, 1.9); return [-1, 0, 1].map((l) => put(g, barrel, l * LANE, 0, 0)); },
    beam: (g) => [node(g, barMesh, barLook, [0, 2.45, 0]), ...[-1, 1].map((s) => node(g, postMesh, postLook, [s * LANE * 1.7, 1.35, 0]))],
    crates: (g, lanes) => lanes.flatMap((l) => { node(g, dark.mesh, dark.look, [l * LANE, 0.03, 0]).setLocalScale(2.3, 1, 2.3); return [0, 1.6].map((y) => put(g, crate, l * LANE, y, 0)); }),
    coins: (g, lanes) => Array.from({ length: 5 }, (_, k) => { const c = put(g, coin, lanes[0] * LANE, 1.1, -k * 1.7); node(c, glowQuad, gold, [0, 0, -0.1]).setLocalScale(0.9, 0.9, 1); return c; }),
    magnet: (g, lanes) => [node(g, ringMesh, ringLook, [lanes[0] * LANE, 1.3, 0])],
    shield: (g, lanes) => { node(g, glowQuad, gold, [lanes[0] * LANE, 1.3, -0.2]).setLocalScale(1.7, 1.7, 1); return [put(g, heart, lanes[0] * LANE, 1.3, 0)]; },
    double: (g, lanes) => { node(g, glowQuad, gold, [lanes[0] * LANE, 1.3, -0.2]).setLocalScale(1.7, 1.7, 1); return [put(g, star, lanes[0] * LANE, 1.3, 0)]; },
  };
  // One of each, hidden: the stage warms up whatever is in the scene before "Go", so the first barrel costs nothing.
  (Object.keys(build) as Kind[]).forEach((kind) => { const g = node(root); build[kind](g, [0]); g.enabled = false; });
  // Scenery: a conveyor of props down both sides, recycled to the far end as they pass the camera.
  const edge = (n === 1 ? 0 : 4.2) + LANE * 1.65 + 0.6, span = -FAR + 12;
  const row = (count: number, pick: (i: number) => Entity, x: (i: number, side: number) => number) => Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? 1 : -1, px = side * x(i, side), z = FAR + ((i + Math.random() * 0.6) / count) * span, e = put(root, pick(i), px, 0, z);
    e.setLocalEulerAngles(0, Math.random() * 360, 0);
    return { e, x: px, z };
  });
  // Three depths of scenery, so the world has a front, a middle and a back: small things right by the kerb (they
  // whip past — that is where speed is felt), the trees or buildings behind them, and big far ones that barely move.
  const scenery = [
    ...row(44, (i) => nearProps[i % nearProps.length], () => edge + 0.4 + Math.random() * 2.2),
    ...row(28, (i) => props[i % 6], (i) => edge + 3.2 + theme.size[i % 6] * 0.45 + Math.random() * 3),
    ...row(16, (i) => farProps[i % farProps.length], () => edge + (night ? 24 : 12) + Math.random() * 10),
  ];
  return {
    build, dark,
    world: {
      drive(move: number, dist: number, _dt: number) {
        for (const s of scenery) { if ((s.z += move) > 12) s.z += FAR - 12; s.e.setLocalPosition(s.x, 0, s.z); }
        heaven.drive(dist); earth.drive(dist);
      },
    },
  };
}
