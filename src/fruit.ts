// Slice's fruit, made here in code: a smooth body shaped for each fruit, and a skin painted on it by one shader
// (an apple's blush and streaks, citrus pores, a melon's stripes, a pineapple's scales, a strawberry's pips), lit like
// something wet and fresh: soft light from above, a sharp highlight, and a warm rim at the edge. Stems, leaves,
// calyxes and crowns are small meshes of their own. No downloads, no textures, and every fruit reads in an instant.
//
// Cutting works as before (see engine.ts `clippable` and juice.ts `fleshLook`): the skin shader discards whatever is
// on the far side of the half's plane (uClip), and a lining of the body's back faces paints the cut face.
import { CULLFACE_BACK, CULLFACE_NONE, Color, CylinderGeometry, Entity, Mat4, Mesh, MeshInstance, Quat, SEMANTIC_NORMAL, SEMANTIC_POSITION, ShaderMaterial, Vec3, calculateNormals, type Material } from 'playcanvas';
import { app, own } from './engine.ts';

const linear = (hex: string) => { const c = new Color().fromString(hex); return [c.r, c.g, c.b].map((s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)); };

// The skin. `style`: 0 plain (leaves, stems) · 1 apple · 2 citrus · 3 melon · 4 pear · 6 kiwi · 7 pineapple · 8 strawberry.
// a, b, c: the skin's main colour, its second colour (blush, stripe, pip…) and a third (cavity, speck, eye…).
function skin(style: number, a: string, b: string, c: string, gloss: number, twoSided = false) {
  const m = new ShaderMaterial({
    uniqueName: 'slice-skin',
    attributes: { vertex_position: SEMANTIC_POSITION, vertex_normal: SEMANTIC_NORMAL },
    vertexGLSL: `attribute vec3 vertex_position; attribute vec3 vertex_normal;
      uniform mat4 matrix_model; uniform mat4 matrix_viewProjection; uniform mat3 matrix_normal; uniform float uSize;
      varying vec3 vW; varying vec3 vN; varying vec3 vP;
      void main(void) { vec4 w = matrix_model * vec4(vertex_position, 1.0); vW = w.xyz; vN = normalize(matrix_normal * vertex_normal); vP = vertex_position / uSize; gl_Position = matrix_viewProjection * w; }`,
    fragmentGLSL: `#include "gammaPS"
      varying vec3 vW; varying vec3 vN; varying vec3 vP;
      uniform vec4 uClip; uniform float uStyle; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform float uGloss;
      float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
      void main(void) {
        if (dot(vW, uClip.xyz) + uClip.w < 0.0) discard;
        vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
        vec3 p = vP; float ang = atan(p.z, p.x), y = p.y, rough = 0.0;
        vec3 base = uA;
        if (uStyle == 1.0) { // apple: red over yellow-green, in streaks, the sunny side reddest
          float blush = smoothstep(-0.5, 0.5, p.x * 0.7 + p.z * 0.4 + y * 0.3 + (noise(p.xy * 2.5 + p.z) - 0.5) * 0.9);
          float streak = noise(vec2(ang * 10.0, y * 1.6)) * 0.6 + noise(vec2(ang * 23.0, y * 3.0)) * 0.4;
          base = mix(uB, uA * (0.8 + 0.4 * streak), blush); base = mix(base, uC, smoothstep(0.62, 0.9, y) * 0.55);
          base *= 1.0 - 0.15 * step(0.94, hash(floor(vec2(ang * 30.0, y * 20.0))));
        } else if (uStyle == 2.0) { // citrus: pores, and a navel
          float pore = noise(vec2(ang * 40.0, y * 26.0)); base *= 0.9 + 0.16 * pore; rough = 0.5 * (1.0 - pore);
          base = mix(base, uC, smoothstep(0.92, 0.99, abs(y)) * 0.7);
        } else if (uStyle == 3.0) { // watermelon: dark ragged stripes along its length
          float s = sin(ang * 7.0 + sin(y * 7.0 + ang * 3.0) * 0.5 + (noise(vec2(ang * 5.0, y * 8.0)) - 0.5) * 2.2);
          base = mix(uB, uA, smoothstep(-0.35, 0.15, s)) * (0.9 + 0.15 * noise(vec2(ang * 20.0, y * 12.0)));
        } else if (uStyle == 4.0) { // pear: green to gold, freckled
          base = mix(uA, uB, smoothstep(-0.6, 0.7, p.x * 0.6 + p.z * 0.4 - y * 0.4 + (noise(p.xy * 3.0) - 0.5) * 0.6));
          base = mix(base, uC, step(0.9, hash(floor(vec2(ang * 34.0, y * 26.0)))) * 0.55);
        } else if (uStyle == 6.0) { // kiwi: fuzzy fibre, and a little scar at the top
          float f = noise(vec2(ang * 26.0, y * 3.0)) * 0.55 + noise(vec2(ang * 70.0, y * 9.0)) * 0.45; base = mix(uA, uB, f); rough = 1.0;
          base = mix(base, uC, smoothstep(0.9, 0.97, abs(y)));
        } else if (uStyle == 7.0) { // pineapple: diamond scales with dark seams and a point in each
          vec2 g = vec2(ang * 2.2, y * 5.0); vec2 d = vec2(g.x + g.y, g.x - g.y), f = fract(d) - 0.5; float cell = max(abs(f.x), abs(f.y));
          base = mix(uA, uB, smoothstep(0.15, 0.42, cell)); base *= 1.0 - 0.7 * smoothstep(0.4, 0.5, cell); base = mix(base, uC, smoothstep(0.12, 0.0, length(f)) * 0.8); rough = cell;
        } else if (uStyle == 8.0) { // strawberry: golden pips sunk in little dimples, paler under the leaves
          vec2 g = vec2(ang * 3.0, y * 7.0); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 f = fract(g) - 0.5;
          base *= 1.0 - 0.28 * smoothstep(0.32, 0.1, length(f)); base = mix(base, uB, smoothstep(0.13, 0.07, length(f * vec2(1.0, 1.5))));
          base = mix(base, uC, smoothstep(0.55, 0.95, y) * 0.45);
        }
        float hot = 0.0;
        if (uStyle == 9.0) { // bomb: black iron, and a glowing red X on each face that says don't
          float band = 0.0;
          vec2 q = p.xy / max(0.35, abs(p.z) + 0.35); float arm = min(abs(q.x - q.y), abs(q.x + q.y)) * 0.7071;
          hot = smoothstep(0.14, 0.08, arm) * smoothstep(0.68, 0.6, length(q)) * smoothstep(0.25, 0.45, abs(p.z)) * (1.0 - band);
        }
        vec3 L = normalize(vec3(-0.45, 0.75, 0.55)), H = normalize(L + vec3(0.0, 0.0, 1.0));
        float diff = max(dot(n, L), 0.0), wrap = max(dot(n, L) * 0.5 + 0.5, 0.0), up = n.y * 0.5 + 0.5;
        float spec = pow(max(dot(n, H), 0.0), mix(14.0, 80.0, uGloss)) * uGloss * (1.0 - 0.6 * rough);
        float rim = pow(1.0 - max(n.z, 0.0), 2.5);
        vec3 col = base * (0.28 + 0.16 * up + 0.72 * wrap * wrap + 0.2 * diff) + vec3(1.0, 0.96, 0.88) * spec * 1.1 + mix(base, vec3(1.0, 0.82, 0.55), 0.55) * rim * 0.5;
        if (uStyle == 9.0) col += uB * (pow(rim, 1.6) * 0.8 + hot * 2.2) + vec3(1.0, 0.75, 0.5) * hot * smoothstep(0.08, 0.02, min(abs(p.x - p.y), abs(p.x + p.y)) * 0.7071 / max(0.35, abs(p.z) + 0.35)) * 0.8;
        gl_FragColor = vec4(gammaCorrectOutput(col), 1.0);
      }`,
  });
  m.cull = twoSided ? CULLFACE_NONE : CULLFACE_BACK;
  m.setParameter('uStyle', style); m.setParameter('uA', linear(a)); m.setParameter('uB', linear(b)); m.setParameter('uC', linear(c)); m.setParameter('uGloss', gloss); m.setParameter('uClip', [0, 0, 0, 1]); m.setParameter('uSize', 1);
  m.update();
  return own(m);
}

// ---- shapes -------------------------------------------------------------------------------------------------------------
type Profile = (y: number, ring: number, phi: number) => [number, number, number]; // from the unit sphere's (y, ring radius, angle) to a point
function body(profile: Profile, rows = 28, cols = 36) {
  const p: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const th = (j / rows) * Math.PI, y = Math.cos(th), ring = Math.sin(th);
    for (let i = 0; i <= cols; i++) { const phi = (i / cols) * Math.PI * 2; p.push(...profile(y, ring, phi)); }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i, b = a + cols + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  return finish(p, idx);
}
// Meshes are welded at the seam and the poles by position before their normals are worked out, so they shade smooth.
function finish(p: number[], idx: number[]) {
  const key = (i: number) => `${p[i * 3].toFixed(4)},${p[i * 3 + 1].toFixed(4)},${p[i * 3 + 2].toFixed(4)}`, first = new Map<string, number>(), weld = idx.map((i) => { const k = key(i); if (!first.has(k)) first.set(k, i); return first.get(k)!; });
  const m = new Mesh(app.graphicsDevice);
  m.setPositions(p); m.setNormals(calculateNormals(p, weld)); m.setIndices(idx); m.update();
  return own(m);
}
const round = (k: number, sharp: number) => Math.exp(-(((1 - k) / sharp) ** 2)); // 1 at a pole, falling off
const SHAPES: Record<string, Profile> = {
  apple: (y, r, a) => { const top = y > 0 ? round(y, 0.12) : 0, bot = y < 0 ? round(-y, 0.1) : 0; return [Math.cos(a) * r * 1.06 * (1 - 0.1 * Math.max(0, -y)), y * 0.9 - top * 0.26 + bot * 0.12, Math.sin(a) * r * 1.06 * (1 - 0.1 * Math.max(0, -y))]; },
  orange: (y, r, a) => [Math.cos(a) * r, y * 0.93 - (y > 0 ? round(y, 0.08) * 0.05 : 0), Math.sin(a) * r],
  watermelon: (y, r, a) => [Math.cos(a) * r * 0.74, y * (1 - 0.06 * r * r), Math.sin(a) * r * 0.74],
  pear: (y, r, a) => { const w = 0.92 - 0.42 * (Math.min(1, Math.max(0, (y + 0.15) / 1.1)) ** 1.3); return [Math.cos(a) * r * w, y * 1.0 + (y < 0 ? 0.08 * y * r : 0) - (y > 0 ? round(y, 0.06) * 0.08 : 0), Math.sin(a) * r * w]; },
  lemon: (y, r, a) => { const w = 0.74 * (1 - 0.22 * Math.abs(y) ** 3); return [Math.cos(a) * r * w, y * (1 + 0.12 * Math.abs(y) ** 24), Math.sin(a) * r * w]; },
  kiwi: (y, r, a) => [Math.cos(a) * r * 0.8, y * 1.0, Math.sin(a) * r * 0.74],
  pineapple: (y, r, a) => { const w = 0.62 * Math.min(1, r * 1.5) ** 0.6; return [Math.cos(a) * w, y * 1.0, Math.sin(a) * w]; },
  strawberry: (y, r, a) => { const w = 0.42 + 0.58 * Math.min(1, Math.max(0, (y + 1) / 1.5)) ** 0.8; return [Math.cos(a) * r * w, y * 0.98 - (y > 0 ? round(y, 0.14) * 0.16 : 0), Math.sin(a) * r * w]; },
};
// A leaf: a flat pointed blade, its base at the origin, pointing along +y, `w` wide and 1 long.
function blade(w: number, bend = 0.25) {
  const p: number[] = [], idx: number[] = [], N = 8;
  for (let k = 0; k <= N; k++) { const t = k / N, half = w * Math.sin(Math.PI * Math.min(1, t * 1.05)) * (1 - t * 0.3), z = bend * t * t; p.push(-half, t, z, half, t, z, 0, t, z + 0.02 * w); }
  for (let k = 0; k < N; k++) { const a = k * 3, b = a + 3; idx.push(a, a + 2, b + 2, a, b + 2, b, a + 2, a + 1, b + 1, a + 2, b + 1, b + 2); }
  return { p, idx };
}
// Many blades in one mesh, each placed by its own matrix.
function blades(list: { w: number; bend?: number; at: Mat4 }[]) {
  const p: number[] = [], idx: number[] = [], v = new Vec3();
  for (const { w, bend, at } of list) { const b = blade(w, bend), base = p.length / 3; for (let i = 0; i < b.p.length; i += 3) { at.transformPoint(v.set(b.p[i], b.p[i + 1], b.p[i + 2]), v); p.push(v.x, v.y, v.z); } idx.push(...b.idx.map((i) => i + base)); }
  return finish(p, idx);
}
const place = (x: number, y: number, z: number, rx: number, ry: number, rz: number, s: number) => new Mat4().setTRS(new Vec3(x, y, z), new Quat().setFromEulerAngles(rx, ry, rz), new Vec3(s, s, s));
function stem(len: number, r: number, tilt: number, top: number) {
  const g = new CylinderGeometry({ radius: r, height: len, heightSegments: 1, capSegments: 8 }), m = place(0, top + len * 0.35, 0, 0, 0, tilt, 1), v = new Vec3(), pos = g.positions as number[];
  for (let i = 0; i < pos.length; i += 3) { m.transformPoint(v.set(pos[i], pos[i + 1], pos[i + 2]), v); pos[i] = v.x; pos[i + 1] = v.y; pos[i + 2] = v.z; }
  return finish(pos, g.indices as number[]);
}

// ---- the fruit ---------------------------------------------------------------------------------------------------------
const LEAF = '#3f9a34', STALK = '#5b3a1e';
type Part = { mesh: Mesh; look: Material };
const PARTS: Record<string, () => Part[]> = {
  apple: () => [{ mesh: stem(0.32, 0.035, -12, 0.55), look: skin(0, STALK, STALK, STALK, 0.2) }, { mesh: blades([{ w: 0.2, bend: 0.3, at: place(0.03, 0.72, 0, 20, 30, -62, 0.42) }]), look: skin(0, LEAF, LEAF, LEAF, 0.45, true) }],
  orange: () => [{ mesh: blades(Array.from({ length: 5 }, (_, k) => ({ w: 0.3, bend: 0.1, at: place(0, 0.9, 0, 0, k * 72, 0, 1).mul(place(0, 0, 0, -80, 0, 0, 0.13)) }))), look: skin(0, '#4d7a26', '#4d7a26', '#4d7a26', 0.3, true) }],
  watermelon: () => [],
  pear: () => [{ mesh: stem(0.36, 0.032, 14, 0.86), look: skin(0, STALK, STALK, STALK, 0.2) }],
  lemon: () => [],
  kiwi: () => [],
  pineapple: () => [{ mesh: blades(Array.from({ length: 13 }, (_, k) => ({ w: 0.11, bend: 0.35, at: place(0, 0.9, 0, 0, k * 137.5, 0, 1).mul(place(0, 0, 0, -(8 + (k % 4) * 11), 0, 0, 0.55 + (k % 3) * 0.2)) }))), look: skin(0, '#3c8a3a', '#3c8a3a', '#3c8a3a', 0.4, true) }],
  strawberry: () => [{ mesh: blades(Array.from({ length: 7 }, (_, k) => ({ w: 0.22, bend: -0.15, at: place(0, 0.8, 0, 0, k * 51.4, 0, 1).mul(place(0, 0, 0, -68, 0, 0, 0.42)) }))), look: skin(0, '#2f8f2f', '#2f8f2f', '#2f8f2f', 0.4, true) }, { mesh: stem(0.2, 0.03, 6, 0.8), look: skin(0, '#3f7f2a', '#3f7f2a', '#3f7f2a', 0.3) }],
};
const SKINS: Record<string, [number, string, string, string, number]> = {
  apple: [1, '#d0182a', '#b9cf3a', '#6b3a12', 0.85],
  orange: [2, '#ff8c0a', '#ff8c0a', '#c46a12', 0.6],
  watermelon: [3, '#1b5a22', '#62a83c', '#62a83c', 0.7],
  pear: [4, '#a9c934', '#e8c43a', '#7a5a20', 0.55],
  lemon: [2, '#ffe02a', '#ffe02a', '#b8c24a', 0.65],
  kiwi: [6, '#6e4c26', '#9a7444', '#5a3c1c', 0.15],
  pineapple: [7, '#d99a1c', '#8a6a18', '#5a7a1e', 0.35],
  strawberry: [8, '#e0102e', '#ffd84a', '#ff9aa6', 0.9],
};
// The bomb, made like the fruit: black iron, a brass cap and a rope fuse. Slice adds its glow, spark and smoke.
// `tip`: how far above its centre the fuse ends, as a share of `size`.
export const BOMB_TIP = 0.66;
export function makeBomb(size: number) {
  const k = size / 2, e = new Entity('bomb'), inner = new Entity('fruit');
  const parts: Part[] = [
    { mesh: body((y, r, a) => [Math.cos(a) * r, y, Math.sin(a) * r]), look: skin(9, '#14151b', '#ff2a14', '#3a3d46', 1) },
    { mesh: stem(0.16, 0.26, 0, 0.88), look: skin(0, '#b08a3a', '#b08a3a', '#b08a3a', 0.9) },
    { mesh: stem(0.42, 0.055, 18, 1.0), look: skin(0, '#c9b38a', '#c9b38a', '#c9b38a', 0.15) },
  ];
  inner.addComponent('render', { meshInstances: parts.map((part) => new MeshInstance(part.mesh, part.look)), castShadows: false, receiveShadows: false });
  inner.setLocalScale(k, k, k);
  e.addChild(inner);
  return own(e);
}
// A fruit to clone: its body is the entity's first mesh instance. `size`: its longest side, in stage units.
export function makeFruit(name: string, size: number) {
  const [style, a, b, c, gloss] = SKINS[name], mesh = body(SHAPES[name]), look = skin(style, a, b, c, gloss);
  const k = size / 2 / Math.max(1, 0.93); // the shapes are about two units tall
  const e = new Entity(name), inner = new Entity('fruit');
  inner.addComponent('render', { meshInstances: [new MeshInstance(mesh, look), ...PARTS[name]().map((part) => new MeshInstance(part.mesh, part.look))], castShadows: false, receiveShadows: false });
  inner.setLocalScale(k, k, k);
  e.addChild(inner);
  return own(e);
}
// Make a fruit cuttable: the skin shader already discards by uClip; this adds the lining (the body's back faces) that
// `inside` paints as the cut face. (engine.ts `clippable` does the same for loaded models with standard materials.)
export function cuttable(e: Entity, inside: Material) {
  const bodyOf = (e.findComponents('render') as unknown as { meshInstances: MeshInstance[] }[])[0].meshInstances[0], liner = new Entity('lining');
  const back = new MeshInstance(bodyOf.mesh, inside, bodyOf.node);
  liner.addComponent('render', { meshInstances: [back], castShadows: false, receiveShadows: false });
  e.addChild(liner);
  back.setParameter('uClip', [0, 0, 0, 1]);
}
