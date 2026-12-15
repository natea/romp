// The places you run through, and the things in the road: sky, light, ground, scenery, obstacles, coins and power-ups.
// run.ts asks for a world once, calls `build[kind]` for whatever it puts on the track, and `world.drive` every frame.
//
// The route is a chain of short pieces laid end to end down both sides of the road — a row of houses, a stand of trees,
// a gateway over the road — and every few seconds it moves on to another place, so what surrounds you keeps changing.
// Pieces are built once, before "Go", and recycled from behind the camera to the far end. Houses, gates and bunting
// are made here in code (one mesh, one draw call each, colours painted into the vertices); the trees are Kenney's.
import { Mesh, StandardMaterial, type Entity } from 'playcanvas';
import { app, bend, color, solid, fitted, glowLook, ground, instanced, lit, node, own, shade, shapes, sky, type Scene, type View } from './engine.ts';

export const FAR = -70, LANE = 1.7; // where things come into being, and how wide a lane is
const A = '/assets/kit/', C = '/assets/city/', N = '/assets/nature/';
export type Kind = 'barrels' | 'beam' | 'crates' | 'coins' | 'magnet' | 'shield' | 'double';

// ---- painting meshes in code ----------------------------------------------------------------------------------------
// Boxes, roofs and flags with their colour in the vertices, merged into one mesh. Faces are shaded a little darker toward
// the ground (light that cannot reach the bottom of a wall), which is most of what makes a box look like a building.
type RGB = [number, number, number];
const hex = (h: string): RGB => { const c = color(h); return [c.r, c.g, c.b]; };
const byte = (s: number) => Math.round(Math.max(0, Math.min(1, s)) * 255);
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
class Paint {
  p: number[] = []; n: number[] = []; c: number[] = []; i: number[] = [];
  // A flat quad from four corners (counter-clockwise seen from the front), each corner its own colour.
  quad(v: number[][], nrm: number[], cols: RGB[]) {
    const b = this.p.length / 3;
    v.forEach((q, k) => { this.p.push(...q); this.n.push(...nrm); const c = cols[k] ?? cols[0]; this.c.push(byte(c[0]), byte(c[1]), byte(c[2]), 255); });
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  tri(v: number[][], nrm: number[], col: RGB) {
    const b = this.p.length / 3;
    v.forEach((q) => { this.p.push(...q); this.n.push(...nrm); this.c.push(byte(col[0]), byte(col[1]), byte(col[2]), 255); });
    this.i.push(b, b + 1, b + 2);
  }
  // A box standing on y0, with no bottom. `foot` is how much darker its walls are at the ground.
  box(x: number, y0: number, z: number, w: number, h: number, d: number, col: RGB, foot = 0.35, top?: RGB) {
    const [x0, x1, y1, z0, z1] = [x - w / 2, x + w / 2, y0 + h, z - d / 2, z + d / 2], lo = mix(col, [0, 0, 0], foot), t = top ?? col;
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [lo, lo, col, col]);
    this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [lo, lo, col, col]);
    this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [lo, lo, col, col]);
    this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [lo, lo, col, col]);
    this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [t]);
  }
  // A pitched roof whose ridge runs along z, overhanging the walls by `over`.
  roof(x: number, y0: number, z: number, w: number, h: number, d: number, col: RGB, over = 0.35) {
    const [x0, x1, z0, z1, y1] = [x - w / 2 - over, x + w / 2 + over, z - d / 2 - over, z + d / 2 + over, y0 + h], s = Math.hypot(h, w / 2 + over), ny = (w / 2 + over) / s, nx = h / s, eave = mix(col, [0, 0, 0], 0.25);
    this.quad([[x0, y0, z0], [x0, y0, z1], [x, y1, z1], [x, y1, z0]], [-nx, ny, 0], [eave, eave, col, col]);
    this.quad([[x1, y0, z1], [x1, y0, z0], [x, y1, z0], [x, y1, z1]], [nx, ny, 0], [eave, eave, col, col]);
    const gable = mix(col, [1, 1, 1], 0.15);
    this.tri([[x0 + over, y0, z1 - over], [x1 - over, y0, z1 - over], [x, y1 - over * 0.5, z1 - over]], [0, 0, 1], gable);
    this.tri([[x1 - over, y0, z0 + over], [x0 + over, y0, z0 + over], [x, y1 - over * 0.5, z0 + over]], [0, 0, -1], gable);
  }
  mesh() {
    const m = new Mesh(app.graphicsDevice);
    m.setPositions(this.p); m.setNormals(this.n); m.setColors32(this.c); m.setIndices(this.i); m.update();
    return own(m);
  }
}
// One material for everything painted: the vertex colour is the colour, lit by the sun and the sky.
const painted = () => { const m = new StandardMaterial(); m.useMetalness = false; m.specular = color('#000000'); m.gloss = 0; m.useSkybox = false; m.diffuse = color('#ffffff'); m.diffuseVertexColor = true; (m as unknown as { vertexColorGamma: boolean }).vertexColorGamma = true; m.update(); return own(m); };

// ---- the places --------------------------------------------------------------------------------------------------------
const INK2 = [0.12, 0.1, 0.25] as [number, number, number];
const WALLS = ['#f97316', '#facc15', '#38bdf8', '#f472b6', '#a3e635', '#fb7185', '#c084fc', '#fde68a', '#5eead4', '#fdba74'];
const ROOFS = ['#dc2626', '#1d4ed8', '#7c3aed', '#0f766e', '#be123c', '#b45309'];
const BUNTING = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899', '#f97316'];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const SEG = 12; // metres of road one piece covers

// A row of houses down one side of a piece: shoulder to shoulder, fronts close to the road, each its own colour and
// height, with windows, a door and a roof. `side` is -1 (left) or 1 (right); `from` is where the fronts stand.
function houses(pt: Paint, side: number, from: number) {
  let z = SEG / 2;
  while (z > -SEG / 2 + 0.5) {
    const w = Math.min(z + SEG / 2, 3.6 + Math.random() * 2.2), d = 5 + Math.random() * 2, floors = 1 + Math.floor(Math.random() * 3), h = floors * 2.6 + 0.4;
    const cz = z - w / 2, x = side * (from + d / 2), wall = hex(pick(WALLS)), trim = mix(wall, [1, 1, 1], 0.55), face = x - side * (d / 2) + side * -0.02;
    pt.box(x, 0, cz, d, h, w, wall, 0.4);
    pt.box(x, 0, cz, d + 0.12, 0.5, w + 0.12, mix(wall, [0, 0, 0], 0.45), 0); // a plinth
    if (Math.random() < 0.75) {
      pt.roof(x, h, cz, d, 1.6 + Math.random() * 1.2, w, hex(pick(ROOFS)));
      if (Math.random() < 0.6) pt.box(x + side * d * 0.2, h, cz + (Math.random() - 0.5) * w * 0.5, 0.6, 2.4, 0.6, hex('#9a3412'), 0.2, hex('#292524')); // a chimney
    } else pt.box(x, h, cz, d + 0.3, 0.35, w + 0.3, trim, 0); // a flat roof with a lip
    // Some houses are shops: a striped awning over the ground floor, out over the pavement.
    const kind = Math.random();
    if (kind < 0.3) awning(pt, side * from, side, cz, w - 0.4, hex(pick(BUNTING)), 2 + Math.floor(Math.random() * 3));
    else if (kind < 0.5) { const sign = hex(pick(['#1e3a8a', '#7f1d1d', '#14532d', '#581c87', '#0f172a'])); pt.box(side * from - side * 0.1, 2.45, cz, 0.2, 0.7, w * 0.75, sign, 0, sign); pt.box(side * from - side * 0.21, 2.68, cz, 0.02, 0.22, w * 0.55, hex(pick(['#fde047', '#ffffff', '#f9a8d4'])), 0); } // a shop sign board
    // Some fronts have a band of trim between floors, some a balcony with railings.
    if (floors > 1 && Math.random() < 0.5) for (let f = 1; f < floors; f++) pt.box(side * from - side * 0.05, f * 2.6 + 0.05, cz, 0.1, 0.22, w, trim, 0);
    if (floors > 1 && Math.random() < 0.35) { const bx = side * from - side * 0.45, by = 2.6 + 0.35; pt.box(bx, by - 0.12, cz, 0.9, 0.12, w * 0.6, trim, 0); for (let r = 0; r <= 6; r++) pt.box(bx - side * 0.4, by, cz - w * 0.3 + r * (w * 0.6 / 6), 0.06, 0.75, 0.06, INK2, 0); pt.box(bx - side * 0.4, by + 0.75, cz, 0.08, 0.08, w * 0.6, INK2, 0); }
    // Windows on the side facing the road: glass, with a pale frame, lit warm in some.
    const cols = Math.max(1, Math.floor(w / 1.5));
    for (let f = 0; f < floors; f++) for (let k = 0; k < cols; k++) {
      const wz = cz - w / 2 + (k + 0.5) * (w / cols), wy = 0.9 + f * 2.6;
      if (f === 0 && k === Math.floor(cols / 2)) { window_(pt, face, side, 0.25, wz, 0.95, 1.9, hex('#7c2d12'), trim); continue; } // the door
      window_(pt, face, side, wy, wz, 0.85, 1.15, Math.random() < 0.3 ? hex('#fde68a') : hex('#1e3a5f'), trim);
      if (f > 0 && Math.random() < 0.5) { const bx = side * from - side * 0.22; pt.box(bx, wy - 0.38, wz, 0.42, 0.28, 1.05, hex('#7c2d12'), 0.2); for (let j = 0; j < 4; j++) pt.box(bx, wy - 0.1, wz - 0.4 + j * 0.27, 0.3, 0.22, 0.22, hex(pick(['#f43f5e', '#fde047', '#e879f9', '#fb923c'])), 0, hex('#22c55e')); } // a box of flowers
    }
    z -= w + 0.05;
  }
}
// A window (or door) on a wall facing the road at x = `face`, `side` saying which way the wall faces.
function window_(pt: Paint, face: number, side: number, y: number, z: number, w: number, h: number, glass: RGB, frame: RGB) {
  const x = face - side * 0.04, nx = -side, q = (xx: number, z0: number, z1: number, y0: number, y1: number, c: RGB) => side > 0 ? pt.quad([[xx, y0, z0], [xx, y0, z1], [xx, y1, z1], [xx, y1, z0]], [nx, 0, 0], [c]) : pt.quad([[xx, y0, z1], [xx, y0, z0], [xx, y1, z0], [xx, y1, z1]], [nx, 0, 0], [c]);
  q(x, z - w / 2 - 0.12, z + w / 2 + 0.12, y - 0.12, y + h + 0.12, frame);
  q(x - side * 0.01, z - w / 2, z + w / 2, y, y + h, glass);
  q(x - side * 0.02, z - w / 2 - 0.2, z + w / 2 + 0.2, y - 0.22, y - 0.08, frame); // a sill
}
// A striped shop awning: a sloping sheet from the wall out over the pavement, in stripes of white and a colour.
function awning(pt: Paint, face: number, side: number, z: number, w: number, col: RGB, every = 2) {
  const x0 = face, x1 = face - side * 1.3, y0 = 3.0, y1 = 2.35, n = Math.max(3, Math.round(w / (0.3 + Math.random() * 0.35))), white = hex('#fff7ed');
  for (let k = 0; k < n; k++) {
    const za = z - w / 2 + (k / n) * w, zb = z - w / 2 + ((k + 1) / n) * w, c = k % every ? white : col, lo = mix(c, [0, 0, 0], 0.18);
    if (side > 0) pt.quad([[x1, y1, za], [x1, y1, zb], [x0, y0, zb], [x0, y0, za]], [-0.45, 0.9, 0], [lo, lo, c, c]);
    else pt.quad([[x1, y1, zb], [x1, y1, za], [x0, y0, za], [x0, y0, zb]], [0.45, 0.9, 0], [lo, lo, c, c]);
    // the scalloped front edge
    const fz = (za + zb) / 2;
    if (side > 0) pt.tri([[x1, y1, za], [x1, y1 - 0.35, fz], [x1, y1, zb]], [-1, 0, 0], c); else pt.tri([[x1, y1, zb], [x1, y1 - 0.35, fz], [x1, y1, za]], [1, 0, 0], c);
  }
}
// Strings of little flags across the road, sagging between the rooftops.
function bunting(pt: Paint, x: number, y: number, z: number, sag: number) {
  const N = 26;
  for (let k = 0; k < N; k++) {
    const u = k / (N - 1), fx = -x + 2 * x * u, fy = y - sag * 4 * u * (1 - u), c = hex(BUNTING[k % BUNTING.length]);
    pt.tri([[fx - 0.22, fy, z], [fx + 0.22, fy, z], [fx, fy - 0.55, z]], [0, 0, 1], c);
    pt.tri([[fx + 0.22, fy, z], [fx - 0.22, fy, z], [fx, fy - 0.55, z]], [0, 0, -1], c);
  }
}
// A gateway over the road where one place gives way to the next: two painted posts, a beam, a banner, bunting.
function gate(pt: Paint, x: number, tall: number, col: RGB) {
  for (const s of [-1, 1]) { pt.box(s * x, 0, 0, 0.9, tall, 0.9, col, 0.3); pt.box(s * x, tall, 0, 1.2, 0.5, 1.2, mix(col, [1, 1, 1], 0.4), 0); pt.box(s * x, 0, 0, 1.3, 0.7, 1.3, mix(col, [0, 0, 0], 0.4), 0); }
  pt.box(0, tall - 1.1, 0, 2 * x + 0.9, 0.8, 0.7, mix(col, [0, 0, 0], 0.15), 0.1);
  for (let k = 0; k < 7; k++) pt.box(-x * 0.55 + (k + 0.5) * (x * 1.1 / 7), tall - 2.6, 0.1, x * 1.1 / 7 + 0.002, 1.3 - (k % 2) * 0.25, 0.25, hex(BUNTING[k % BUNTING.length]), 0.05); // a banner of coloured stripes
  bunting(pt, x, tall - 1.2, 0.5, 1.4);
}

type Piece = { e: Entity; place: Place; z: number; busy: boolean };
type Place = 'village' | Wood | 'gate';
// Three woods, each its own colour: summer green, autumn fire, spring blossom. Leaves are repainted per tree (the
// shared material stays shared), the bark darkened so trunks stop looking pink against the grass.
type Wood = 'forest' | 'autumn' | 'blossom';
const LEAVES: Record<Wood, string[]> = { forest: ['#16a34a', '#22c55e', '#15803d', '#4d7c0f'], autumn: ['#ea580c', '#dc2626', '#f59e0b', '#c2410c', '#facc15'], blossom: ['#f9a8d4', '#f472b6', '#fbcfe8', '#e879f9', '#ffffff'] };
// What drifts through the air in each place: leaves, petals, confetti.
const AIR: Record<Exclude<Place, 'gate'>, string[]> = { village: ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899'], forest: ['#a3e635', '#4ade80', '#facc15'], autumn: ['#f97316', '#dc2626', '#fbbf24'], blossom: ['#fbcfe8', '#f9a8d4', '#ffffff'] };
const toLinear = (h: string) => { const c = color(h); return new Float32Array([c.r, c.g, c.b].map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))); };
function paintTree(e: Entity, leaf: string) {
  for (const r of e.findComponents('render') as unknown as { meshInstances: { material: { name: string }; setParameter: (n: string, v: Float32Array) => void }[] }[])
    for (const mi of r.meshInstances) { const n = mi.material.name; if (n.startsWith('leafs')) mi.setParameter('material_diffuse', toLinear(leaf)); else if (n.startsWith('woodBark')) mi.setParameter('material_diffuse', toLinear(n === 'woodBarkDark' ? '#3f2a1d' : '#6b4226')); }
}

export async function makeWorld({ scene, root, n, stage, trackX, view, horizon = 0.63 }: { scene: Scene; root: Entity; n: number; stage: number; trackX: (p: number) => number; view: View; horizon?: number }) {
  const night = stage >= 3;
  // Light: a strong, warm sun low over the right shoulder and a blue sky fill, so every shape has a bright side and a
  // shaded side. Haze is kept far away and coloured like the sky's foot: the world stays saturated until the horizon.
  const haze = night ? '#2b1a5c' : '#bde3f7', tracks = Array.from({ length: n }, (_, p) => trackX(p));
  scene.sky(haze); scene.fog(haze, 45, 105); scene.ambient(night ? '#8f9cff' : '#8fb2ff', night ? 0.55 : 0.6);
  const sun = scene.root.findByName('sun') as Entity | null;
  // The sun casts real shadows (one map, near the runner only): houses shade the road, trees pool shade at their feet,
  // the runner and every barrel stand on their own shadow. Warm sun, cool sky: what is in shadow turns blue.
  if (sun?.light) {
    const L = sun.light; L.color = color(night ? '#c7d2fe' : '#ffdca8'); L.intensity = night ? 0.7 : 1.45; sun.setPosition(0, 0, 0); sun.setEulerAngles(-50, -40, 0); sun.rotateLocal(90, 0, 0);
    L.castShadows = true; L.shadowResolution = 2048; L.shadowDistance = 42; L.shadowBias = 0.25; L.normalOffsetBias = 0.06; L.shadowIntensity = 0.75;
  }
  const heaven = sky(scene, night, horizon, view), earth = ground(scene, { tracks, lane: LANE, city: night, fog: haze, fogFrom: 45, fogTo: 105, size: [220, -FAR + 70], z: FAR / 2 - 8 });

  // Models: every instance is a clone of one fitted original.
  const [coin, star, heart, trees, bushes, farTrees] = await Promise.all([
    fitted(A + 'coin-gold.glb', 0.95), fitted(A + 'star.glb', 1.2), fitted(A + 'heart.glb', 1.2),
    Promise.all([[N + 'tree_oak.glb', 9], [N + 'tree_fat.glb', 8], [N + 'tree_detailed.glb', 9.5], [N + 'tree_pineTallA.glb', 11]].map(([u, s]) => fitted(u as string, s as number, true))),
    Promise.all([[N + 'plant_bushLarge.glb', 2.6], [N + 'flower_redA.glb', 1.1], [N + 'mushroom_redGroup.glb', 1.2], [N + 'plant_bush.glb', 1.8], [N + 'flower_yellowA.glb', 1.1], [N + 'rock_largeA.glb', 2], [N + 'log_stack.glb', 2]].map(([u, s]) => fitted(u as string, s as number, true))),
    Promise.all((night ? [C + 'low-detail-building-a.glb', C + 'low-detail-building-c.glb', C + 'low-detail-building-e.glb', C + 'low-detail-building-wide-a.glb'] : [N + 'tree_oak.glb', N + 'tree_fat.glb', N + 'tree_detailed.glb', N + 'tree_pineTallA.glb']).map((u, i) => fitted(u, night ? 15 + i * 3 : 10 + i * 1.5, true))),
  ]);

  // Coins shine a little from inside, so they read as gold even in shade.
  for (const r of coin.findComponents('render') as unknown as { meshInstances: { material: StandardMaterial }[] }[]) for (const mi of r.meshInstances) { const m = own(mi.material.clone() as StandardMaterial); m.emissive = color('#f59e0b'); m.emissiveIntensity = 0.55; m.update(); mi.material = m; }
  const look = painted(), dark = shade(), gold = glowLook('#fde047', 0.75), glowQuad = shapes.quad(2, 2);
  const glow = (hex: string) => lit(hex, { emissive: hex, glow: 1.5 });
  // Built once and shared by every beam and magnet that ever spawns — nothing is allocated on the GPU mid-run.
  const ringMesh = shapes.arch(0.5, 0.16), ringLook = glow('#ef4444');
  const put = (group: Entity, template: Entity, x: number, y: number, z: number) => { const e = template.clone() as Entity; e.setLocalPosition(x, y, z); group.addChild(e); return e; };
  // The three obstacles, painted in code: each one says what to do by its shape and stands out against the road in
  // warning colours. Jump: a knee-high striped hurdle across the road. Duck: a heavy striped barrier on two pylons,
  // lamps along it. Change lane: a tall striped roadblock per lane, with a lamp on top.
  const W3 = LANE * 3.4, RED = hex('#e11d48'), WHITE = hex('#f8fafc'), YEL = hex('#facc15'), INK = hex('#1e1b4b');
  const bands = (pt: Paint, x0: number, x1: number, y: number, h: number, d: number, n: number, a: RGB, b2: RGB) => { for (let k = 0; k < n; k++) pt.box(x0 + (k + 0.5) * ((x1 - x0) / n), y, 0, (x1 - x0) / n + 0.002, h, d, k % 2 ? b2 : a, 0.08); };
  const hurdle = new Paint();
  bands(hurdle, -W3 / 2, W3 / 2, 0.45, 0.62, 0.22, 11, RED, WHITE);
  for (const x of [-W3 / 2 + 0.2, -LANE / 2 - 0.05, LANE / 2 + 0.05, W3 / 2 - 0.2]) { hurdle.box(x, 0, 0.18, 0.16, 0.5, 0.16, INK, 0.2); hurdle.box(x, 0, -0.18, 0.16, 0.5, 0.16, INK, 0.2); hurdle.box(x, 0, 0, 0.5, 0.08, 0.7, INK, 0); }
  const barrier = new Paint(), BX = LANE * 1.75;
  bands(barrier, -BX, BX, 2.05, 0.85, 0.35, 13, YEL, INK);
  barrier.box(0, 2.9, 0, BX * 2 + 0.2, 0.14, 0.45, WHITE, 0);
  for (const s of [-1, 1]) { barrier.box(s * (BX + 0.35), 0, 0, 0.6, 3.3, 0.6, RED, 0.35); for (let k = 0; k < 3; k++) barrier.box(s * (BX + 0.35), 0.5 + k * 1.0, 0, 0.64, 0.35, 0.64, WHITE, 0); barrier.box(s * (BX + 0.35), 0, 0, 1.0, 0.25, 1.0, INK, 0); }
  // Change lane: a market cart parked across the lane, as big as a car — body, wheels, a heap of fruit, a striped canopy
  // on four poles, and warning lamps along its front. Three colourings.
  const cart = (body: string, canopy: string) => {
    const p = new Paint(), W = 1.62, D = 2.6, B = hex(body), C = hex(canopy);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { p.box(sx * (W / 2 - 0.05), 0, sz * (D / 2 - 0.45), 0.2, 0.62, 0.62, INK, 0.1); p.box(sx * (W / 2 + 0.06), 0.21, sz * (D / 2 - 0.45), 0.04, 0.2, 0.2, YEL, 0); }
    p.box(0, 0.45, 0, W, 1.15, D, B, 0.35, mix(B, [1, 1, 1], 0.2));
    p.box(0, 0.6, D / 2 + 0.01, W - 0.3, 0.12, 0.02, WHITE, 0); p.box(0, 1.25, D / 2 + 0.01, W - 0.3, 0.12, 0.02, WHITE, 0);
    const fruit = ['#ef4444', '#f97316', '#facc15', '#84cc16', '#dc2626', '#a855f7'];
    for (let i = 0; i < 18; i++) { const sz = 0.28 + Math.random() * 0.12; p.box((Math.random() - 0.5) * (W - 0.4), 1.6 + Math.random() * 0.25, (Math.random() - 0.5) * (D - 0.5), sz, sz, sz, hex(fruit[i % fruit.length]), 0.1); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(sx * (W / 2 - 0.08), 1.6, sz * (D / 2 - 0.08), 0.1, 1.9, 0.1, WHITE, 0);
    const n = 6;
    for (let k = 0; k < n; k++) { const x0 = -W / 2 - 0.2 + (k / n) * (W + 0.4), x1 = x0 + (W + 0.4) / n, c = k % 2 ? WHITE : C; p.box((x0 + x1) / 2, 3.45, 0, x1 - x0 + 0.002, 0.16, D + 0.4, c, 0, c); p.tri([[x0, 3.45, D / 2 + 0.2], [x1, 3.45, D / 2 + 0.2], [(x0 + x1) / 2, 3.05, D / 2 + 0.2]], [0, 0, 1], c); }
    return p.mesh();
  };
  const carts = [cart('#2563eb', '#ef4444'), cart('#16a34a', '#facc15'), cart('#db2777', '#f97316')];
  const [hurdleMesh, barrierMesh] = [hurdle, barrier].map((p) => p.mesh()), lamp = glowLook('#fbbf24', 0.9);
  // Obstacles are destroyed once passed; a shared mesh dies with its last user unless pinned, and the next cart drawn with it
  // fails mid-frame. Pinned here, freed with the round (own).
  for (const m of [hurdleMesh, barrierMesh, ...carts]) m.incRefCount();
  const build: Record<Kind, (group: Entity, lanes: number[]) => Entity[]> = {
    barrels: (g) => [node(g, hurdleMesh, look)],
    beam: (g) => { for (let k = 0; k < 6; k++) node(g, glowQuad, lamp, [-BX + 0.4 + k * ((BX * 2 - 0.8) / 5), 2.98, 0.3]).setLocalScale(0.55, 0.55, 1); return [node(g, barrierMesh, look)]; },
    crates: (g, lanes) => lanes.map((l) => { for (const s2 of [-1, 1]) node(g, glowQuad, lamp, [l * LANE + s2 * 0.55, 0.75, 1.36]).setLocalScale(0.6, 0.6, 1); return node(g, carts[Math.floor(Math.random() * carts.length)], look, [l * LANE, 0, 0]); }),
    coins: (g, lanes) => Array.from({ length: 5 }, (_, k) => { const c = put(g, coin, lanes[0] * LANE, 1.1, -k * 1.7); node(c, glowQuad, gold, [0, 0, -0.1]).setLocalScale(0.9, 0.9, 1); return c; }),
    magnet: (g, lanes) => [node(g, ringMesh, ringLook, [lanes[0] * LANE, 1.3, 0])],
    shield: (g, lanes) => { node(g, glowQuad, gold, [lanes[0] * LANE, 1.3, -0.2]).setLocalScale(1.7, 1.7, 1); return [put(g, heart, lanes[0] * LANE, 1.3, 0)]; },
    double: (g, lanes) => { node(g, glowQuad, gold, [lanes[0] * LANE, 1.3, -0.2]).setLocalScale(1.7, 1.7, 1); return [put(g, star, lanes[0] * LANE, 1.3, 0)]; },
  };
  for (const kind of Object.keys(build) as Kind[]) { const made = build[kind]; build[kind] = (g, lanes) => { const out = made(g, lanes); solid(g); return out; }; }
  // One of each, hidden: the stage warms up whatever is in the scene before "Go", so the first barrel costs nothing.
  (Object.keys(build) as Kind[]).forEach((kind) => { const g = node(root); build[kind](g, [0]); g.enabled = false; });

  // ---- the route ----
  const edge = (n === 1 ? 0 : 4.2) + LANE * 1.65 + 0.45, rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const pieces: Piece[] = [], make = (place: Place, e: Entity) => { e.enabled = false; root.addChild(e); pieces.push({ e, place, z: 0, busy: false }); };
  const SLOTS = Math.ceil((12 - FAR + 24) / SEG) + 1; // enough pieces to fill the whole view with one place
  for (let k = 0; k < SLOTS; k++) {
    // A village piece: houses both sides on a strip of pavement, and now and then flags across the road.
    const pt = new Paint();
    for (const s of [-1, 1]) { houses(pt, s, edge + 0.9 + Math.random() * 0.4); pt.quad(s > 0 ? [[edge - 0.1, 0.02, SEG / 2], [edge + 1.4, 0.02, SEG / 2], [edge + 1.4, 0.02, -SEG / 2], [edge - 0.1, 0.02, -SEG / 2]] : [[-edge - 1.4, 0.02, SEG / 2], [-edge + 0.1, 0.02, SEG / 2], [-edge + 0.1, 0.02, -SEG / 2], [-edge - 1.4, 0.02, -SEG / 2]], [0, 1, 0], [hex('#e7d3b0')]); }
    if (k % 2 === 0) bunting(pt, edge + 1.2, 6.2, rnd(-4, 4), 1.2);
    make('village', node(root, pt.mesh(), look));
    // A piece of each wood: big trees close to the road (one leaning its canopy over it), a carpet of flowers and bushes.
    for (const wood of ['forest', 'autumn', 'blossom'] as Wood[]) {
      const f = node(root);
      for (const s of [-1, 1]) {
        for (let j = 0; j < 3; j++) { const t = put(f, pick(trees), s * (edge + 2.9 + j * rnd(2.8, 3.6) + rnd(0, 0.6)), 0, rnd(-SEG / 2, SEG / 2)); t.setLocalEulerAngles(0, rnd(0, 360), 0); const sc = rnd(0.9, 1.3); t.setLocalScale(sc, sc, sc); paintTree(t, pick(LEAVES[wood])); }
        for (let j = 0; j < 5; j++) { const b2 = put(f, pick(bushes), s * (edge + rnd(0.3, 2.6)), 0, rnd(-SEG / 2, SEG / 2)); b2.setLocalEulerAngles(0, rnd(0, 360), 0); if (wood !== 'forest') paintTree(b2, pick(LEAVES[wood])); }
      }
      make(wood, f);
    }
  }
  for (let k = 0; k < 3; k++) { const pt = new Paint(); gate(pt, edge + 0.6, 7.5, hex(['#dc2626', '#2563eb', '#7c3aed'][k])); make('gate', node(root, pt.mesh(), look)); }
  // Far away, behind everything: big trees or a skyline that barely moves.
  const far = Array.from({ length: 18 }, (_, i) => { const side = i % 2 ? 1 : -1, x = side * (edge + (night ? 24 : 14) + Math.random() * 12), z = FAR + ((i + Math.random() * 0.6) / 18) * (-FAR + 12); return { e: put(root, farTrees[i % farTrees.length], x, 0, z), x, z }; });

  // What comes next: a few pieces of one place, a gate, a few of another… The run starts in the village.
  const plan = { place: 'village' as Place, left: 6, gate: false, woods: Math.floor(Math.random() * 3) };
  const nextPlace = (): Place => {
    if (plan.gate) { plan.gate = false; return 'gate'; }
    if (--plan.left > 0) return plan.place;
    plan.place = plan.place === 'village' ? (['forest', 'autumn', 'blossom'] as Wood[])[plan.woods++ % 3] : 'village'; plan.left = 5 + Math.floor(Math.random() * 3); plan.gate = true;
    return nextPlace();
  };
  const air = instanced(root, shapes.quad(0.22, 0.14), 70, 1), bits = Array.from({ length: 70 }, () => ({ x: rnd(-9, 9), y: rnd(0, 8), z: rnd(FAR * 0.6, 6), s: rnd(0.6, 1.4), ph: rnd(0, 6.3) }));
  let here: Place = 'village', painted_: Place | '' = '';
  const lay = (z: number) => { const place = nextPlace(), piece = pieces.find((p) => p.place === place && !p.busy) ?? pieces.find((p) => p.place === 'village' && !p.busy)!; piece.busy = true; piece.z = z; piece.e.enabled = true; piece.e.setLocalPosition(0, 0, z); };
  let tail = 12 - SEG / 2;
  while (tail > FAR - 24) { lay(tail); tail -= SEG; }

  solid(root); solid(scene.root.findByName('round') ?? scene.root);
  let lit_ = false;
  return {
    build, dark,
    world: {
      drive(move: number, dist: number, _dt: number) {
        if (!lit_) { lit_ = true; solid(scene.root); } // the runners too, once they are on stage
        tail += move;
        for (const p of pieces) if (p.busy) { p.z += move; if (p.place !== 'gate' && Math.abs(p.z - 0) <= SEG / 2) here = p.place; if (p.z > 12 + SEG / 2) { p.busy = false; p.e.enabled = false; } else p.e.setLocalPosition(0, 0, p.z); }
        while (tail > FAR - 24) { lay(tail); tail -= SEG; }
        for (const s of far) { if ((s.z += move * 0.6) > 12) s.z += FAR - 24; s.e.setLocalPosition(s.x, 0, s.z); }
        heaven.drive(dist); earth.drive(dist);
        // Leaves, petals or confetti drift down through the air, coloured by where you are.
        if (here !== painted_) { painted_ = here; const cols = AIR[here as Exclude<Place, 'gate'>] ?? AIR.village; bits.forEach((_, i) => air.paint(i, cols[i % cols.length])); }
        const t = dist * 0.07;
        bits.forEach((b, i) => {
          b.z += move * 0.85; b.y -= _dt * 0.9; b.x += Math.sin(t + b.ph) * _dt * 0.8;
          if (b.z > 7 || b.y < 0) { b.z = rnd(FAR * 0.6, -10); b.y = rnd(3, 8); b.x = rnd(-9, 9); }
          air.place(i, b.x, b.y, b.z, b.s * (0.6 + 0.4 * Math.abs(Math.sin(t * 3 + b.ph))));
        });
        air.commit();
        // The road ahead sweeps one way and the other, and rolls over gentle crests.
        bend(0.0055 * Math.sin(dist / 110) + 0.0018 * Math.sin(dist / 41 + 1), -0.0012 + 0.0016 * Math.sin(dist / 140 + 2));
      },
    },
  };
}
