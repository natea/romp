// The places you run through, and the things in the road: sky, light, ground, scenery, obstacles, coins and power-ups.
// run.ts asks for a world once, calls `build[kind]` for whatever it puts on the track, and `world.drive` every frame.
//
// The route is a chain of short pieces laid end to end down both sides of the road — a row of houses, a stand of trees,
// a gateway over the road — and every few seconds it moves on to another place, so what surrounds you keeps changing.
// Pieces are built once, before "Go", and recycled from behind the camera to the far end. Houses, gates and bunting
// are made here in code (one mesh, one draw call each), with the brush and the picture sheet in paint.ts. Everything keeps
// the clear corridor of clear.ts: it stands where the camera can never come near it, and with ?sim that is checked, corner by corner.
import { StandardMaterial, type Entity } from 'playcanvas';
import { bend, color, solid, fitted, glowLook, ground, instanced, lit, node, own, shade, shapes, sky, type Scene, type View } from './engine.ts';
import { CLEAR, SLIM, audit, lensOf, overheadAt, roomAt } from './clear.ts';
import { GROUND, Paint, STUFF, cellOf, hex, mix, painted, pick, rnd, signs, windows, type Cell, type RGB } from './paint.ts';
import { probe } from './pose.ts';

export const FAR = -70, LANE = 1.7; // where things come into being, and how wide a lane is
const A = '/assets/kit/';
type V3 = [number, number, number];
export type Kind = 'barrels' | 'beam' | 'crates' | 'coins' | 'magnet' | 'shield' | 'double';

// ---- the places --------------------------------------------------------------------------------------------------------
const WHITE: RGB = [0.97, 0.98, 0.99], INK = hex('#1e1b4b'), WOOD = hex('#8a4b26'), IRON = hex('#2a2150');
const BUNTING = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899', '#f97316'];
const SEG = 12, BAY = SEG / 7, FLOOR = BAY * (416 / 256); // metres of road one piece covers; one window's width of wall, and one storey
const dim = (c: RGB, k: number) => mix(c, [0.1, 0.04, 0.22], k), pale = (c: RGB, k: number) => mix(c, [1, 1, 1], k);
// Three towns, each in its own few colours, so a street holds together and the next one is somewhere else.
type Town = 'sunny' | 'harbour' | 'fair';
const TOWNS: Record<Town, { walls: string[]; roofs: string[]; trim: string; pave: string; awn: string[] }> = {
  sunny: { walls: ['#f4b45c', '#e67f52', '#f8dca4', '#ea9a8c', '#fbf0dc', '#cf5f45'], roofs: ['#b8402a', '#9c3527', '#c25a35'], trim: '#fff1d6', pave: '#e8cda6', awn: ['#d63a2f', '#1f7a5c', '#f2a51f'] },
  harbour: { walls: ['#f7fbff', '#8fcbe0', '#3f8fc0', '#f6e3c0', '#27618f', '#f6a78f'], roofs: ['#1f4f78', '#2b4468', '#d2553c'], trim: '#ffffff', pave: '#cfd9e2', awn: ['#1d6fb8', '#e2503f', '#f4c430'] },
  fair: { walls: ['#7a58cf', '#ef5f93', '#ffc94a', '#2fb3a3', '#ff8552', '#b04fc4'], roofs: ['#51257c', '#a51f57', '#17646e'], trim: '#fff0fb', pave: '#d9c3e6', awn: ['#ec4899', '#7c3aed', '#14b8a6'] },
};

// One house. `s`: which side of the road (-1 left, 1 right); `x`: where its front stands; z1: the end nearest the camera.
// Every face is laid out in bays, one picture of the sheet each; the rest — sills, balconies, awnings, roofs — stands out for real.
function house(pt: Paint, s: number, x: number, z1: number, bays: number, floors: number, town: Town) {
  const P = TOWNS[town], W = bays * BAY, deep = 3, D = deep * BAY, H = floors * FLOOR, zc = z1 - W / 2, xc = s * (x + D / 2), wall = hex(pick(P.walls)), trim = mix(wall, hex(P.trim), 0.75), roof = hex(pick(P.roofs)), brick = Math.random() < 0.35;
  const from = s * x, col = (k: number) => mix(dim(wall, 0.12), pale(wall, 0.1), k), out = (d: number) => from - s * d;
  const up = pick(['sash', 'shutters', 'arch', 'wide'] as const), up2 = Math.random() < 0.5 ? up : pick(['sash', 'arch', 'french', 'shutters'] as const), room = () => (Math.random() < 0.62 ? rnd(0.65, 1) : 0.05);
  // The front: seen from the road its left end is the near one on the left side of the road, the far one on the right.
  const along = (a: number) => (s > 0 ? z1 - W + a : z1 - a), strip = (a: number, w: number, j: number, cell: Cell, glow: number) => pt.panel([from, j * FLOOR, along(a)], [0, 0, s * w], [0, FLOOR, 0], 1, 1, () => cell, (k) => col((j + k) / floors), () => glow);
  const shop = bays > 2 && Math.random() < 0.7, at = shop ? Math.floor(Math.random() * (bays - 1)) : -9, door = shop ? -9 : Math.floor(Math.random() * bays), ground = pick([GROUND.door, GROUND.glassDoor]);
  for (let i = 0; i < bays; i++) {
    const a = i * BAY;
    if (i === at) strip(a, BAY * 2, 0, pick([GROUND.shop, GROUND.cafe]), 1);
    else if (i !== at + 1) strip(a, BAY, 0, i === door || (shop && i === (at + 2) % bays && bays > 3) ? ground : shop ? cellOf(Math.random() < 0.5 ? 'blank' : 'sash') : Math.random() < 0.15 ? GROUND.poster : Math.random() < 0.15 ? GROUND.stable : cellOf('sash'), room());
    for (let j = 1; j < floors; j++) {
      const kind = (bays % 2 && i === (bays - 1) / 2) || j % 2 ? up : up2, zz = along(a + BAY / 2); strip(a, BAY, j, cellOf(kind, brick), room());
      if (kind === 'french') { // a balcony with an iron rail
        pt.box(out(0.34), j * FLOOR + 0.14, zz, 0.68, 0.12, BAY * 0.86, trim, 0.2); for (let r = 0; r <= 5; r++) pt.box(out(0.64), j * FLOOR + 0.26, zz - BAY * 0.4 + (r * BAY * 0.8) / 5, 0.05, 0.75, 0.05, IRON, 0); pt.box(out(0.64), j * FLOOR + 0.98, zz, 0.09, 0.07, BAY * 0.86, IRON, 0);
      } else if (kind !== 'arch' && Math.random() < 0.4) { pt.box(out(0.2), j * FLOOR + 0.42, zz, 0.36, 0.24, 0.95, WOOD, 0.3); for (let q = 0; q < 4; q++) pt.blob(out(0.24), j * FLOOR + 0.72, zz - 0.36 + q * 0.24, 0.17, hex(pick(['#f43f5e', '#fde047', '#ffffff', '#f472b6'])), hex('#2f7d32'), 0.8, 5); } // a box of flowers
    }
  }
  // The end wall toward the camera, the plain backs, a plinth, corner stones and a deep cornice.
  const x0 = Math.min(from, from + s * D); pt.panel([x0, 0, z1], [D, 0, 0], [0, H, 0], deep, floors, (_, j) => (Math.random() < 0.5 ? cellOf(j ? up : 'sash', brick && j > 0) : cellOf(Math.random() < 0.2 ? 'ivy' : 'blank', brick && j > 0)), col, room);
  pt.panel([x0 + D, 0, z1 - W], [-D, 0, 0], [0, H, 0], 1, 1, () => STUFF.wall, col); pt.panel([from + s * D, 0, s > 0 ? z1 : z1 - W], [0, 0, -s * W], [0, H, 0], 1, 1, () => STUFF.wall, col);
  for (const z of [z1, z1 - W + 0.16]) for (let q = 0; q * 0.5 < H - 0.4; q++) pt.box(out(0), q * 0.5, z - 0.08, q % 2 ? 0.16 : 0.24, 0.44, q % 2 ? 0.34 : 0.52, trim, 0.08);
  pt.box(xc, H - 0.12, zc, D + 0.5, 0.2, W + 0.24, dim(trim, 0.15), 0.3); pt.box(xc, H + 0.06, zc, D + 0.8, 0.2, W + 0.3, trim, 0);
  if (shop) { const zz = along((at + 1) * BAY), w = BAY * 2 - 0.1; awning(pt, from, s, zz, w, hex(pick(P.awn))); const [, sign] = [0, pick(signs)], y = FLOOR + 0.02; pt.box(out(0.1), y - 0.05, zz, 0.16, 0.86, w * 0.94, IRON, 0); pt.panel([out(0.19), y, zz - s * w * 0.45], [0, 0, s * w * 0.9], [0, 0.76, 0], 1, 1, () => sign, () => WHITE, () => 1); }
  const top = H + 0.26, tiles = (o: V3, u: V3, v: V3) => pt.panel(o, u, v, Math.max(1, Math.round(Math.hypot(...u) / 1.6)), Math.max(1, Math.round(Math.hypot(...v) / 2.2)), () => STUFF.tiles, (k) => mix(dim(roof, 0.25), pale(roof, 0.12), k)), over = 0.4, tip = (a: V3, b: V3, c: V3, n: V3) => pt.tri([a, b, c], n, pale(wall, 0.05), 0, STUFF.wall);
  const style = Math.random(), far = from + s * D;
  if (style < 0.3 && bays < 5) { // a gable to the road, with a round window and a finial
    const h = W * 0.62, u0 = along(0), u1 = along(W), m = (u0 + u1) / 2; tip([from, top, u0], [from, top, u1], [from, top + h, m], [-s, 0, 0]);
    pt.panel([out(0.03), top + h * 0.1, m - s * BAY * 0.36], [0, 0, s * BAY * 0.72], [0, FLOOR * 0.72, 0], 1, 1, () => cellOf('round', brick), () => pale(wall, 0.05), room);
    const L = D + over, xa = Math.min(out(over), far); tiles([xa, top - 0.12, z1 + over * 0.7], [L, 0, 0], [0, h + 0.12, -W / 2 - over * 0.7]); tiles([xa + L, top - 0.12, z1 - W - over * 0.7], [-L, 0, 0], [0, h + 0.12, W / 2 + over * 0.7]);
    for (const q of [0, 1, 2, 3, 4]) for (const e of [-1, 1]) pt.box(out(over * 0.5), top + (q / 5) * h - 0.05, m + e * (W / 2) * (1 - q / 5) - e * 0.1, over, h / 5 + 0.16, 0.22, trim, 0); pt.box(out(over * 0.5), top + h - 0.1, m, over, 0.5, 0.34, trim, 0); pt.blob(out(over * 0.5), top + h + 0.55, m, 0.2, hex('#ffd54a'), hex('#d98a12'), 1, 7);
  } else if (style < 0.62) { // a ridge along the street, dormers and a chimney
    const h = 2.3, a = D / 2 + over; tiles([out(over), top - 0.1, s > 0 ? z1 - W - 0.2 : z1 + 0.2], [0, 0, s * (W + 0.4)], [s * a, h, 0]); tiles([far + s * over, top - 0.1, s > 0 ? z1 + 0.2 : z1 - W - 0.2], [0, 0, -s * (W + 0.4)], [-s * a, h, 0]);
    tip([x0, top, z1], [x0 + D, top, z1], [x0 + D / 2, top + h - 0.1, z1], [0, 0, 1]); pt.box(xc, top + h - 0.2, zc, 0.3, 0.2, W + 0.5, dim(roof, 0.3), 0);
    for (let k = 0; k < Math.floor(bays / 2); k++) { const zz = along((k + 0.5) * (W / Math.floor(bays / 2))), dx = out(-0.5); pt.box(dx + s * 0.8, top, zz, 1.7, 1.45, 1.2, wall, 0.1, roof, STUFF.wall); pt.panel([dx - s * 0.07, top + 0.02, zz - s * 0.6], [0, 0, s * 1.2], [0, 1.45, 0], 1, 1, () => cellOf('sash'), () => wall, room); pt.tri([[dx - s * 0.2, top + 1.42, zz - s * 0.8], [dx - s * 0.2, top + 1.42, zz + s * 0.8], [dx - s * 0.2, top + 2.1, zz]], [-s, 0, 0], trim); for (const e of [-1, 1]) { const v: V3 = [0, 0.72, -e * 0.85], o: V3 = e > 0 ? [Math.min(dx - s * 0.2, dx + s * 1.6), top + 1.4, zz + 0.85] : [Math.max(dx - s * 0.2, dx + s * 1.6), top + 1.4, zz - 0.85]; tiles(o, [e * 1.8, 0, 0], v); } }
    chimney(pt, xc + s * 0.9, top + h * 0.35, zc + (Math.random() - 0.5) * W * 0.5, h + 0.2);
  } else if (style < 0.8) { // a steep mansard with a flat top
    const h = 2.1, n = 0.9; tiles([out(0.1), top, s > 0 ? z1 - W : z1], [0, 0, s * W], [s * n, h, 0]); tiles([x0, top, z1 + 0.1], [D, 0, 0], [0, h, -n]);
    pt.box(xc + s * 0.3, top + h - 0.06, zc - 0.3, D - 1.0, 0.18, W - 1.0, trim, 0); for (let i = 0; i < bays; i += 2) { const zz = along((i + 0.5) * BAY); pt.panel([out(0.14), top + 0.1, zz - s * 0.55], [0, 0, s * 1.1], [0, 1.6, 0], 1, 1, () => cellOf('arch'), () => trim, room); pt.box(out(-0.35), top + 0.1, zz, 0.94, 1.75, 1.2, trim, 0); } chimney(pt, xc + s * 0.8, top + h, zc, 1.4);
  } else { // a parapet, and something living on the flat roof
    pt.box(xc, top, zc, D + 0.3, 0.75, W + 0.1, trim, 0.1); pt.box(out(0.12), top + 0.6, zc, 0.5, 0.35, W * 0.45, trim, 0); pt.box(out(0.12), top + 0.95, zc, 0.42, 0.28, W * 0.22, trim, 0);
    if (Math.random() < 0.5) { pt.round(xc, top + 0.7, zc, 0.95, 0.95, 1.7, WOOD, 12, 0.25, STUFF.planks); pt.round(xc, top + 2.4, zc, 1.15, 0.02, 0.9, roof, 12, 0.2, STUFF.tiles); } else for (let q = 0; q < 5; q++) pt.blob(xc + rnd(-1.6, 1.6), top + 1.0, zc + rnd(-W / 2.6, W / 2.6), rnd(0.45, 0.8), hex('#5fb04a'), hex('#23602f'), 0.85, 7);
  }
}
function chimney(pt: Paint, x: number, y: number, z: number, h: number) { pt.box(x, y, z, 0.7, h, 0.8, hex('#c4694a'), 0.2, undefined, STUFF.brick); pt.box(x, y + h, z, 0.86, 0.16, 0.96, hex('#f0dcc4'), 0); for (const e of [-0.2, 0.2]) pt.round(x, y + h + 0.16, z + e, 0.13, 0.1, 0.4, hex('#b85030'), 7, 0.1); }
// A striped shop awning: a sloping sheet from the wall out over the pavement, with a scalloped edge that has some weight to it.
function awning(pt: Paint, face: number, s: number, z: number, w: number, col: RGB) {
  const x1 = face - s * 1.15, y0 = FLOOR - 0.06, y1 = y0 - 0.62, n = Math.round(w / 0.34);
  for (let k = 0; k < n; k++) {
    const za = z - w / 2 + (k / n) * w, zb = za + w / n, c = k % 2 ? WHITE : col, lo = dim(c, 0.12), a = s > 0 ? za : zb, b = s > 0 ? zb : za;
    pt.quad([[x1, y1, a], [x1, y1, b], [face, y0, b], [face, y0, a]], [-s * 0.47, 0.88, 0], [lo, lo, c, c], STUFF.plain, 0);
    pt.quad([[x1, y1 - 0.24, a], [x1, y1 - 0.24, b], [x1, y1, b], [x1, y1, a]], [-s, 0, 0], [c]); pt.tri([[x1, y1 - 0.24, b], [x1, y1 - 0.24, a], [x1, y1 - 0.4, (a + b) / 2]], [-s, 0, 0], c);
  }
  pt.tri([[s > 0 ? x1 : face, s > 0 ? y1 : y0 - 0.62, z + w / 2], [s > 0 ? face : x1, y1, z + w / 2], [face, y0, z + w / 2]], [0, 0, 1], dim(col, 0.2));
}
// A row of houses down one side of a piece, shoulder to shoulder; now and then a gap with a tree in it.
function street(pt: Paint, s: number, x: number, town: Town) {
  let z = SEG / 2; for (const bays of pick([[4, 3], [3, 4], [2, 3, 2], [3, 2, 2], [5, 2], [2, 5]])) {
    if (bays === 2 && Math.random() < 0.3) { tree(pt, s * (x + 2.6), z - BAY, rnd(6, 7.5), ['#6fbf4a', '#3f8f3a'], '#1f5a33'); for (let q = 0; q < 3; q++) pt.blob(s * (x + 0.5), 0.35, z - 0.6 - q * 1.1, 0.5, hex('#58a845'), hex('#1f5a33'), 0.9, 7); } else house(pt, s, x + rnd(0, 0.5), z, bays, 2 + Math.floor(Math.random() * 2.6), town);
    z -= bays * BAY;
  }
}
// A lamp post at the road's edge and a string of lights to the next one: the thing that repeats, so speed can be felt.
// Every piece of the route has one on each side, in the same place, so the strings always meet.
const LAMP = 4.1;
function lampPosts(pt: Paint, x: number, post: RGB, colours: string[]) {
  pt.fine(() => { for (const s of [-1, 1]) {
    const px = s * x; pt.round(px, 0, 0, 0.2, 0.13, 0.5, dim(post, 0.2), 8); pt.round(px, 0.5, 0, 0.085, 0.065, LAMP - 0.5, post, 7, 0.2); pt.box(px, LAMP, 0, 0.42, 0.08, 0.42, post, 0); pt.box(px, LAMP + 0.08, 0, 0.3, 0.46, 0.3, hex('#ffe6a3'), 0, undefined, STUFF.lamp, 1); pt.round(px, LAMP + 0.54, 0, 0.32, 0.02, 0.32, post, 4, 0);
    for (let k = -8; k <= 8; k++) { const z = (k / 8) * (SEG / 2), u = Math.abs(k) / 8, y = LAMP - 1.15 * (1 - (1 - u) ** 2); if (k < 8) { const u2 = Math.abs(k + 1) / 8, y2 = LAMP - 1.15 * (1 - (1 - u2) ** 2), z2 = ((k + 1) / 8) * (SEG / 2); pt.quad([[px - 0.02, y - 0.02, z], [px + 0.02, y - 0.02, z], [px + 0.02, y2, z2], [px - 0.02, y2, z2]], [0, 1, 0], [INK]); } if (k && k < 8) { const c = hex(colours[(k + 16) % colours.length]); pt.tri([[px - 0.1, y - 0.16, z], [px + 0.1, y - 0.16, z], [px, y - 0.02, z]], [0, 0, 1], c, 0.9); pt.tri([[px + 0.1, y - 0.16, z], [px - 0.1, y - 0.16, z], [px, y - 0.32, z]], [0, 0, 1], c, 0.9); } }
  } });
}
// Small things on the pavement, all of them lower than the runner's chest so they never hide anything.
function clutter(pt: Paint, s: number, a: number, b: number, town: Town) {
  for (let k = 0; k < 4; k++) {
    const z = SEG / 2 - 1.5 - k * 3 + rnd(-0.5, 0.5), x = s * rnd(b - 1.0, b - 0.7), what = Math.random();
    if (what < 0.35) { pt.round(x, 0, z, 0.42, 0.52, 0.55, hex('#c8623c'), 10, 0.3); for (let q = 0; q < 5; q++) pt.blob(x + rnd(-0.28, 0.28), 0.72 + rnd(0, 0.2), z + rnd(-0.28, 0.28), 0.22, hex(pick(['#f43f5e', '#fde047', '#ffffff', '#a855f7', '#4caf50'])), hex('#2f7d32'), 0.9, 5); }
    else if (what < 0.55) { pt.box(x, 0.42, z, 0.5, 0.09, 1.7, hex('#c07a3e'), 0, undefined, STUFF.planks); pt.box(x + s * 0.24, 0.5, z, 0.09, 0.5, 1.7, hex('#c07a3e'), 0, undefined, STUFF.planks); for (const e of [-0.65, 0.65]) pt.box(x, 0, z + e, 0.45, 0.42, 0.1, IRON, 0); }
    else if (what < 0.8) for (let q = 0; q < 2; q++) { const zz = z + q * 0.95 - 0.5; pt.box(x, 0, zz, 0.85, 0.62, 0.85, hex('#d39a5c'), 0.25, hex('#6b3a1c'), STUFF.crate); const c = hex(pick(['#ef4444', '#f97316', '#84cc16', '#facc15'])); for (let j = 0; j < 6; j++) pt.blob(x + rnd(-0.26, 0.26), 0.66 + rnd(0, 0.12), zz + rnd(-0.26, 0.26), 0.16, c, dim(c, 0.4), 1, 5); }
    else { pt.round(x, 0, z, 0.36, 0.44, 0.5, hex('#a8632f'), 12, 0.25, STUFF.planks); pt.round(x, 0.5, z, 0.44, 0.36, 0.5, hex('#a8632f'), 12, 0.1, STUFF.planks); pt.round(x, 0.45, z, 0.46, 0.46, 0.1, IRON, 12, 0); }
  }
  paving(pt, s, a, b, hex(TOWNS[town].pave));
}
// Cobbles from the road to the house fronts, with a kerbstone along the edge.
function paving(pt: Paint, s: number, a: number, b: number, pave: RGB) {
  const w = b + 1.4 - a; pt.panel([s > 0 ? a : -a - w, 0.04, SEG / 2], [w, 0, 0], [0, 0, -SEG], Math.max(2, Math.round(w / 1.9)), 4, () => STUFF.cobbles, () => pave);
  pt.box(s * (a + 0.12), 0, 0, 0.26, 0.16, SEG, pale(pave, 0.5), 0.2);
}
// A tree: a bent trunk and a crown of soft, overlapping puffs, light on top and deep in shade below.
function tree(pt: Paint, x: number, z: number, h: number, leaf: string[], shade_: string, bark = '#6b4226', fir = false) {
  const b = hex(bark), lo = hex(shade_), r = h * 0.2;
  if (fir) { pt.round(x, 0, z, 0.3, 0.2, h * 0.25, b, 7); for (let k = 0; k < 4; k++) { const y = h * (0.16 + k * 0.2), q = r * (1.25 - k * 0.27); pt.round(x, y, z, q, q * 0.16, h * 0.33, hex(leaf[0]), 9, 0.55, STUFF.leaves); } return; }
  pt.round(x, 0, z, h * 0.05, h * 0.028, h * 0.5, b, 7, 0.35, STUFF.planks);
  const c = hex(pick(leaf)); pt.blob(x, h * 0.66, z, r * 1.25, c, lo, 0.92, 12);
  for (let k = 0; k < 5; k++) { const a = k * 1.26 + x, q = r * rnd(0.62, 0.85); pt.blob(x + Math.cos(a) * r * 0.85, h * (0.56 + (k % 2) * 0.13), z + Math.sin(a) * r * 0.85, q, hex(pick(leaf)), lo, 0.9, 10); } pt.blob(x, h * 0.86, z, r * 0.75, pale(c, 0.08), c, 0.9, 9);
}
// A gateway where one place gives way to the next: two stone towers, well out of the camera's way, joined high overhead by a
// bridge with a clock on it. In a duel nothing may hang behind the race bar, so there the towers stand alone.
function gate(pt: Paint, x: number, over: number, col: RGB, bridge: boolean) {
  const stone = hex('#e9d8bf'), T = 2.6, tall = bridge ? over + 2.4 : 9;
  for (const s of [-1, 1]) {
    const px = s * (x + T / 2); for (const [cx, cz, ux, uz] of [[px - T / 2, T / 2, T, 0], [px + T / 2, T / 2, 0, -T], [px - T / 2, -T / 2, 0, T]]) pt.panel([cx, 0, cz], [ux, 0, uz], [0, tall, 0], 1, 4, (_, j) => (j === 1 || j === 3 ? cellOf('arch', true) : STUFF.stone), (k) => mix(dim(stone, 0.3), stone, k), () => 1);
    pt.box(px, 0, 0, T + 0.5, 0.8, T + 0.5, dim(stone, 0.25), 0.2, undefined, STUFF.stone); pt.box(px, tall, 0, T + 0.7, 0.5, T + 0.7, pale(stone, 0.3), 0); pt.round(px, tall + 0.5, 0, T * 0.86, 0.04, 3.4, col, 4, 0.25, STUFF.tiles); pt.fine(() => { pt.round(px, tall + 3.8, 0, 0.06, 0.05, 1.5, IRON, 6); pt.tri([[px, tall + 4.5, 0], [px + 1.3, tall + 4.85, 0], [px, tall + 5.2, 0]], [0, 0, 1], hex('#ffd54a')); });
  }
  if (!bridge) return;
  const W = 2 * x; pt.panel([-x, over, 0.9], [W, 0, 0], [0, 2.1, 0], 8, 1, () => STUFF.stone, () => stone); pt.box(0, over - 0.02, 0, W, 0.3, 2.2, col, 0); pt.box(0, over + 2.1, 0, W, 0.35, 2.3, pale(stone, 0.3), 0); pt.panel([x, over, -0.9], [-W, 0, 0], [0, 2.1, 0], 1, 1, () => STUFF.stone, () => stone);
  for (let k = 0; k < 9; k++) pt.box(-x + (k + 0.5) * (W / 9), over + 2.45, 0, 0.9, 0.55, 2.2, stone, 0, undefined, STUFF.plain);
  const R = 1.7, cy = over + 1.9; for (const [r, z, c, g] of [[R + 0.25, 1.15, col, 0], [R, 1.2, hex('#fff7de'), 0.8]] as [number, number, RGB, number][]) for (let k = 0; k < 24; k++) { const a = (k / 24) * 6.2832, b = ((k + 1) / 24) * 6.2832; pt.tri([[Math.cos(a) * r, cy + Math.sin(a) * r, z], [Math.cos(b) * r, cy + Math.sin(b) * r, z], [0, cy, z]], [0, 0, 1], c, g, g ? STUFF.lamp : STUFF.plain); }
  for (const [a, l] of [[1.1, 1.2], [2.6, 0.85]]) pt.quad([[-Math.sin(a) * 0.08, cy + Math.cos(a) * 0.08, 1.25], [Math.sin(a) * 0.08, cy - Math.cos(a) * 0.08, 1.25], [Math.cos(a) * l + Math.sin(a) * 0.05, cy + Math.sin(a) * l, 1.25], [Math.cos(a) * l, cy + Math.sin(a) * l + 0.05, 1.25]], [0, 0, 1], [INK]);
}

type Piece = { e: Entity; place: Place; z: number; busy: boolean };
type Place = Town | Wood | 'gate';
// Three woods, each its own colour: summer green, autumn fire, spring blossom.
type Wood = 'forest' | 'autumn' | 'blossom';
const WOODS: Record<Wood, { leaf: string[]; shade: string; bark: string; low: string[]; lights: string[] }> = {
  forest: { leaf: ['#5cc24a', '#86d14f', '#3fa34d'], shade: '#12573f', bark: '#7a4a2a', low: ['#ffffff', '#fde047', '#60a5fa'], lights: ['#ffe9a8', '#b8f5a0'] },
  autumn: { leaf: ['#ff8a2b', '#f2542d', '#ffc13b'], shade: '#8a1f3c', bark: '#5c3426', low: ['#ff9a2e', '#ffd54a', '#d9432f'], lights: ['#ffb347', '#ff7b3a'] },
  blossom: { leaf: ['#ffb3d4', '#ff8fc0', '#ffe1ee'], shade: '#a8448c', bark: '#4d2f3f', low: ['#ffffff', '#f9a8d4', '#c4b5fd'], lights: ['#ffd1e8', '#fff1a8'] },
};
// What drifts through the air in each place: leaves, petals, confetti.
const CONFETTI = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899'];
const AIR: Record<Exclude<Place, 'gate'>, string[]> = { sunny: CONFETTI, harbour: CONFETTI, fair: CONFETTI, forest: ['#a3e635', '#4ade80', '#facc15'], autumn: ['#f97316', '#dc2626', '#fbbf24'], blossom: ['#fbcfe8', '#f9a8d4', '#ffffff'] };
// A stretch of wood down both sides: big soft trees behind, and a carpet of small things between them and the road.
function wood(pt: Paint, kind: Wood, a: number, b: number) {
  const W = WOODS[kind];
  for (const s of [-1, 1]) {
    for (let j = 0; j < 4; j++) { const h = rnd(6.5, 10), fir = kind === 'forest' && Math.random() < 0.35; tree(pt, s * (b + h * 0.4 + (j % 2) * 4.2 + rnd(0, 1)), SEG / 2 - 1.5 - j * 3 + rnd(-0.8, 0.8), h, W.leaf, W.shade, W.bark, fir); }
    for (let j = 0; j < 9; j++) {
      const x = s * rnd(a + 0.7, b), z = rnd(-SEG / 2, SEG / 2), what = Math.random();
      if (what < 0.35) for (let q = 0; q < 3; q++) pt.blob(x + rnd(-0.4, 0.4), 0.3, z + rnd(-0.4, 0.4), rnd(0.35, 0.6), hex(pick(W.leaf)), hex(W.shade), 0.85, 7);
      else if (what < 0.75) for (let q = 0; q < 5; q++) { const fx = x + rnd(-0.6, 0.6), fz = z + rnd(-0.6, 0.6); pt.box(fx, 0, fz, 0.05, 0.32, 0.05, hex('#2f7d32'), 0); pt.blob(fx, 0.38, fz, 0.14, hex(pick(W.low)), hex(W.low[0]), 0.6, 5); }
      else if (what < 0.9) pt.blob(x, 0.15, z, rnd(0.35, 0.7), hex('#d8d3e0'), hex('#6d6486'), 0.7, 6);
      else if (kind === 'autumn') for (let q = 0; q < 2; q++) { const px = x + q * 0.7 * s; pt.blob(px, 0.3, z, 0.42, hex('#ff9d2e'), hex('#b8431b'), 0.78, 10, STUFF.plain); pt.round(px, 0.58, z, 0.06, 0.04, 0.18, hex('#4d7c2f'), 5); }
      else for (let q = 0; q < 3; q++) { const mx = x + rnd(-0.5, 0.5), mz = z + rnd(-0.5, 0.5), mh = rnd(0.25, 0.5); pt.round(mx, 0, mz, 0.09, 0.07, mh, hex('#fff3df'), 6); pt.round(mx, mh, mz, 0.3, 0.05, 0.24, hex(kind === 'forest' ? '#e5383b' : '#b86ad9'), 8, 0.15); }
    }
  }
}
// Far off, behind it all: round hills with trees on them by day, blocks of lit windows by night.
function distance(pt: Paint, night: boolean) {
  if (night) for (let k = 0; k < 3; k++) { const w = 5, h = rnd(12, 24), x = (k - 1) * 6, c = hex(pick(['#4a3f8f', '#35307a', '#5b3f8a'])); pt.panel([x - w / 2, 0, rnd(0, 2)], [w, 0, 0], [0, h, 0], 3, Math.round(h / 2.6), () => cellOf('wide'), (q) => mix(dim(c, 0.4), c, q), () => (Math.random() < 0.6 ? rnd(0.5, 1) : 0)); pt.box(x, h, -1, w, 0.8, 4, pale(c, 0.1), 0); }
  else { pt.blob(0, -2, 0, rnd(9, 13), hex('#8fd07a'), hex('#3d8f6a'), 0.75, 12, STUFF.leaves); for (let k = 0; k < 5; k++) { const a = rnd(0.3, 2.8), r = 7; pt.blob(Math.cos(a) * r, 5.5 - Math.abs(Math.cos(a)) * 3, Math.sin(a) * r, rnd(1.6, 2.6), hex('#63b768'), hex('#1f6a55'), 1, 7); } }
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
  windows(night ? 2.4 : 0.5);
  const heaven = sky(scene, night, horizon, view), earth = ground(scene, { tracks, lane: LANE, city: night, fog: haze, fogFrom: 45, fogTo: 105, size: [220, -FAR + 70], z: FAR / 2 - 8 });

  // Models: every instance is a clone of one fitted original.
  const [coin, star, heart] = await Promise.all([fitted(A + 'coin-gold.glb', 0.95), fitted(A + 'star.glb', 1.2), fitted(A + 'heart.glb', 1.2)]);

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
  const W3 = LANE * 3.4, RED = hex('#e11d48'), YEL = hex('#facc15');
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
  // How far the camera ever sways, rises and widens, and so where things may stand: `wall` is the nearest a front or a crown may come.
  const duel = view.position[1] < 5, lens = lensOf(view, n === 1 ? 0.55 : 0.65, n === 1 ? 1.2 : 0.2, duel ? 0 : 11);
  const edge = (n === 1 ? 0 : 4.2) + LANE * 1.65 + 0.45, wall = Math.max(edge + 2.4, roomAt(lens, 1, 9), roomAt(lens, -1, 9)) + 0.25, kerb = Math.max(edge + 1.4, roomAt(lens, 1, 5, SLIM) + 0.3, roomAt(lens, -1, 5, SLIM) + 0.3);
  const pieces: Piece[] = [], SLOTS = 7, lampLook = { post: hex(night ? '#4a3f8f' : '#f0a92e') };
  const make = (place: Place, pt: Paint) => {
    if (probe) { // the corridor, checked on what was really built: anything inside it is an error, and an error stops a ship
      const all: number[] = [], thin: number[] = []; for (let k = 0; k < pt.p.length; k += 3) (pt.slim.has(k / 3) ? thin : all).push(pt.p[k], pt.p[k + 1], pt.p[k + 2]);
      const bad = audit(lens, all, CLEAR, duel ? { half: edge, low: 2.5 } : undefined) ?? audit(lens, thin, SLIM); if (bad) console.error(`clear corridor: a ${place} comes within ${bad.near.toFixed(1)} m of the lens at x ${bad.x.toFixed(1)}, y ${bad.y.toFixed(1)}`);
    }
    const e = node(root, pt.mesh(), look); e.enabled = false; pieces.push({ e, place, z: 0, busy: false });
  };
  for (let k = 0; k < SLOTS; k++) {
    for (const town of ['sunny', 'harbour', 'fair'] as Town[]) { const pt = new Paint(); for (const s of [-1, 1]) { street(pt, s, wall + 1.2, town); clutter(pt, s, edge - 0.1, wall + 1.2, town); } lampPosts(pt, kerb, lampLook.post, BUNTING); make(town, pt); }
    for (const kind of ['forest', 'autumn', 'blossom'] as Wood[]) { const pt = new Paint(); wood(pt, kind, edge, wall); lampPosts(pt, kerb, lampLook.post, WOODS[kind].lights); make(kind, pt); }
  }
  for (let k = 0; k < 3; k++) { const pt = new Paint(); gate(pt, wall + 0.6, overheadAt(lens) + 0.4, hex(['#c8372d', '#2563eb', '#7c3aed'][k]), !duel); for (const s of [-1, 1]) paving(pt, s, edge - 0.1, wall + 2.6, hex('#e0cdb0')); lampPosts(pt, kerb, lampLook.post, BUNTING); make('gate', pt); }
  const hills = Array.from({ length: 5 }, () => { const pt = new Paint(); distance(pt, night); return pt.mesh(); });
  const far = Array.from({ length: 16 }, (_, i) => { const side = i % 2 ? 1 : -1, x = side * (wall + 20 + Math.random() * 14), z = FAR + ((i + Math.random() * 0.6) / 16) * (-FAR + 12); return { e: node(root, hills[i % hills.length], look, [x, 0, z]), x, z }; });

  // What comes next: a few pieces of one place, a gate, a few of another… The run starts in the village.
  const plan = { place: 'sunny' as Place, left: 6, gate: false, town: true, at: 0 }, TOWN_ORDER: Town[] = ['sunny', 'fair', 'harbour'], WOOD_ORDER: Wood[] = ['forest', 'blossom', 'autumn'];
  const nextPlace = (): Place => {
    if (plan.gate) { plan.gate = false; return 'gate'; }
    if (--plan.left > 0) return plan.place;
    plan.town = !plan.town; plan.place = plan.town ? TOWN_ORDER[++plan.at % 3] : WOOD_ORDER[plan.at % 3]; plan.left = 5 + Math.floor(Math.random() * 3); plan.gate = true;
    return nextPlace();
  };
  const air = instanced(root, shapes.quad(0.22, 0.14), 70, 1), bits = Array.from({ length: 70 }, () => ({ x: rnd(-9, 9), y: rnd(0, 8), z: rnd(FAR * 0.6, 6), s: rnd(0.6, 1.4), ph: rnd(0, 6.3) }));
  let here: Place = 'sunny', painted_: Place | '' = '';
  const lay = (z: number) => { const place = nextPlace(), piece = pieces.find((p) => p.place === place && !p.busy) ?? pieces.find((p) => p.place !== 'gate' && !p.busy)!; piece.busy = true; piece.z = z; piece.e.enabled = true; piece.e.setLocalPosition(0, 0, z); };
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
        if (here !== painted_) { painted_ = here; const cols = AIR[here as Exclude<Place, 'gate'>] ?? AIR.sunny; bits.forEach((_, i) => air.paint(i, cols[i % cols.length])); }
        const t = dist * 0.07;
        bits.forEach((b, i) => {
          b.z += move * 0.85; b.y -= _dt * 0.9; b.x += Math.sin(t + b.ph) * _dt * 0.8;
          if (b.z > 3 || b.y < 0) { b.z = rnd(FAR * 0.6, -10); b.y = rnd(3, 8); b.x = rnd(-9, 9); }
          air.place(i, b.x, b.y, b.z, b.s * (0.6 + 0.4 * Math.abs(Math.sin(t * 3 + b.ph))));
        });
        air.commit();
        // The road ahead sweeps one way and the other, and rolls over gentle crests.
        bend(0.0055 * Math.sin(dist / 110) + 0.0018 * Math.sin(dist / 41 + 1), -0.0012 + 0.0016 * Math.sin(dist / 140 + 2));
      },
    },
  };
}
