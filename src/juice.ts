// Slice's look at the moment of the cut: the inside of a fruit, and the juice that flies out of it.
//
// The cut face. A cut half is the whole model clipped by a plane; what shows through the cut is the model's own
// inside (its back faces). This material paints that inside as if it were the flat face of the cut: for each pixel it
// finds where the view ray meets the cut plane, and draws rind, pith, flesh and seeds there, in the plane's own
// coordinates. How deep the shell lies behind the plane says how near the outline a pixel is, so the rind follows the
// fruit's real outline whatever its shape.
//
// The juice. Three things, each one draw call: beads of juice thrown along the swing (round, glossy, falling), a
// splash on the wall that lands where the beads went and soaks away in a couple of seconds, and a white-hot line
// across the fruit for the instant of the cut.
import { BLEND_ADDITIVEALPHA, BLEND_NORMAL, BUFFER_DYNAMIC, CULLFACE_FRONT, CULLFACE_NONE, Color, Entity, Mesh, MeshInstance, SEMANTIC_ATTR12, SEMANTIC_ATTR13, SEMANTIC_ATTR14, SEMANTIC_POSITION, SEMANTIC_TEXCOORD0, ShaderMaterial, TYPE_FLOAT32, VertexBuffer, VertexFormat, type GraphNode } from 'playcanvas';
import { app, own, ribbon } from './engine.ts';

const linear = (hex: string) => { const c = new Color().fromString(hex); return [c.r, c.g, c.b].map((s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)); };

// What the inside of each fruit looks like. `style`: 1 pips (apple, pear) · 2 segments (citrus) · 3 seeds in a ring
// (watermelon) · 4 a core (pineapple) · 5 a pale heart and pips at the edge (strawberry) · 6 rays and a ring of seeds (kiwi).
export type Inside = { flesh: string; rind: string; pith: string; seed: string; juice: string; style: number; rindW: number; pithW: number };
export function fleshLook(o: Inside) {
  const m = new ShaderMaterial({
    uniqueName: 'slice-flesh',
    attributes: { vertex_position: SEMANTIC_POSITION },
    vertexGLSL: `attribute vec3 vertex_position; uniform mat4 matrix_model; uniform mat4 matrix_viewProjection; varying vec3 vW;
      void main(void) { vec4 w = matrix_model * vec4(vertex_position, 1.0); vW = w.xyz; gl_Position = matrix_viewProjection * w; }`,
    fragmentGLSL: `#include "gammaPS"
      varying vec3 vW; uniform vec4 uClip; uniform vec3 uCenter; uniform vec3 uAxis; uniform float uR;
      uniform vec3 uFlesh; uniform vec3 uRind; uniform vec3 uPith; uniform vec3 uSeed; uniform vec2 uBands; uniform float uStyle;
      float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
      float seed(vec2 uv, vec2 at, vec2 dir, vec2 size) { vec2 q = uv - at; q = vec2(dot(q, dir), dot(q, vec2(-dir.y, dir.x))); q.y *= 1.0 + 0.9 * smoothstep(-size.x, size.x, q.x); return smoothstep(1.0, 0.8, length(q / size)); }
      void main(void) {
        float d = dot(vW, uClip.xyz) + uClip.w;
        if (d < 0.0) discard;
        vec3 n = uClip.xyz;
        float zp = abs(n.z) > 0.08 ? -(n.x * vW.x + n.y * vW.y + uClip.w) / n.z : vW.z;
        vec3 q = vec3(vW.xy, zp) - uCenter, b = normalize(cross(n, uAxis) + vec3(1e-5));
        vec2 uv = vec2(dot(q, uAxis), dot(q, b)) / uR; float rr = length(uv), ang = atan(uv.y, uv.x);
        float edge = d * d / (2.0 * uR) / uR ; // how far in from the outline, in radii
        vec3 c = uFlesh * (1.12 - 0.28 * smoothstep(0.0, 1.05, rr));
        if (uStyle == 1.0) {c = mix(c, uFlesh * 0.9 + uSeed * 0.04, smoothstep(0.36, 0.33, rr) * 0.6); // the core
        for (int k = 0; k < 5; k++) { float a = float(k) * 1.2566 + 0.3; vec2 dir = vec2(cos(a), sin(a)); c = mix(c, uSeed, seed(uv, dir * 0.19, dir, vec2(0.11, 0.055))); }}
        if (uStyle == 2.0) {float seg = abs(fract(ang / 6.2832 * 10.0) - 0.5) * 2.0; c *= 0.92 + 0.16 * smoothstep(0.2, 0.9, seg);
        c = mix(c, uPith, smoothstep(0.92, 1.0, seg) * smoothstep(0.08, 0.2, rr)); c = mix(c, uPith, smoothstep(0.1, 0.07, rr));
        c += uFlesh * 0.12 * smoothstep(0.6, 1.0, hash(floor(vec2(rr * 14.0, ang * 9.0)))); } // the little juice sacs
        if (uStyle == 3.0) {c = mix(c, uFlesh * 1.12, smoothstep(0.6, 0.2, rr) * 0.5);
        for (int k = 0; k < 9; k++) { float a = float(k) * 0.6981 + 0.2 + 0.25 * sin(float(k) * 3.7); vec2 dir = vec2(cos(a), sin(a)); c = mix(c, uSeed, seed(uv, dir * (0.5 + 0.08 * sin(float(k) * 5.1)), dir, vec2(0.085, 0.045))); }}
        if (uStyle == 4.0) {c = mix(c, uPith, smoothstep(0.24, 0.2, rr)); c *= 0.93 + 0.1 * smoothstep(0.3, 0.9, abs(fract(ang / 6.2832 * 16.0) - 0.5) * 2.0);}
        if (uStyle == 5.0) {c = mix(c, uPith, smoothstep(0.5, 0.32, length(uv * vec2(0.62, 1.0)))); c = mix(c, uFlesh * 1.15, smoothstep(0.2, 0.08, abs(rr - 0.62)) * 0.25);
        vec2 cell = floor(vec2(ang * 3.0, rr * 9.0)); c = mix(c, uSeed, step(0.55, hash(cell)) * smoothstep(0.8, 0.86, rr) * smoothstep(0.07, 0.03, length(fract(vec2(ang * 3.0, rr * 9.0)) - 0.5)));}
        if (uStyle == 6.0) { c *= 0.88 + 0.22 * noise(vec2(ang * 22.0, rr * 3.0)); c = mix(c, uFlesh * 1.25 + 0.06, smoothstep(0.5, 0.3, rr) * 0.35); // kiwi: rays from a pale heart, a ring of black seeds
          float cell = floor(ang * 5.25 + 0.5 * floor(rr * 18.0)); vec2 dir = vec2(cos((cell + 0.5) / 5.25), sin((cell + 0.5) / 5.25));
          c = mix(c, uSeed, step(0.25, hash(vec2(cell, floor(rr * 18.0)))) * seed(uv, dir * (0.36 + 0.06 * hash(vec2(cell, 3.0))), dir, vec2(0.06, 0.028)));
          c = mix(c, uPith, smoothstep(0.2, 0.15, length(uv * vec2(1.0, 1.3)))); }
                c = mix(c, uPith, smoothstep(uBands.x + uBands.y + 0.01, uBands.x + uBands.y - 0.01, edge) * step(0.001, uBands.y));
        // Depth and wet: the flesh sinks into shadow just inside the rind, the face is lit as a slightly lumpy, glossy
        // surface (so it catches a highlight as it turns), and the rind is a real band of skin with a lit lip.
        if (uStyle == 4.0) c *= 0.8 + 0.3 * noise(vec2(ang * 40.0, rr * 5.0)); // pineapple: wet fibres running out from the core
        float inRind = smoothstep(uBands.x + 0.012, uBands.x - 0.012, edge), lip = uBands.x + uBands.y, inFlesh = smoothstep(lip - 0.01, lip + 0.01, edge);
        vec3 N = -n; vec2 bump = vec2(noise(uv * 5.0), noise(uv * 5.0 + 7.3)) - 0.5 + 0.15 * (vec2(noise(uv * 23.0), noise(uv * 23.0 + 3.1)) - 0.5);
        N = normalize(N + (uAxis * bump.x + b * bump.y) * 0.6 * inFlesh);
        vec3 L = normalize(vec3(-0.45, 0.7, 0.6)), Hh = normalize(L + vec3(0.0, 0.0, 1.0));
        c *= 0.7 + 0.42 * max(dot(N, L), 0.0);
        c *= mix(1.0, mix(0.5, 1.0, smoothstep(lip, lip + 0.25, edge)), inFlesh); // the flesh sinks into shadow under the skin's lip
        c *= 1.0 + 0.1 * smoothstep(0.75, 0.0, rr) * inFlesh; // light through the middle
        float sh = max(dot(N, Hh), 0.0), sheen = smoothstep(0.75, 0.15, length(uv - vec2(-0.3, 0.32) * 1.0)) * 0.12; // wet: glints and a soft sheen
        c += vec3(1.0, 0.98, 0.92) * (pow(sh, 40.0) * 0.45 + sheen) * (1.0 - inRind);
        c = min(c, uFlesh * 1.12 + 0.06 + vec3(pow(sh, 40.0) * 0.45)); // lit, never glowing: the flesh keeps its colour
        vec3 skin = uRind * (0.5 + 0.5 * smoothstep(0.0, uBands.x, edge));
        skin += vec3(1.0) * 0.35 * smoothstep(uBands.x * 0.5, uBands.x, edge) * smoothstep(uBands.x * 1.2, uBands.x, edge) * (0.4 + 0.6 * max(dot(-n, L), 0.0)); // the lit lip of the cut skin
        c = mix(c, skin, inRind);
        c *= mix(0.3, 1.0, smoothstep(0.0, uBands.x * 0.3, edge)); // a dark line where the cut meets the shell
        gl_FragColor = vec4(gammaCorrectOutput(c), 1.0);
      }`,
  });
  m.cull = CULLFACE_FRONT;
  m.setParameter('uFlesh', linear(o.flesh)); m.setParameter('uRind', linear(o.rind)); m.setParameter('uPith', linear(o.pith)); m.setParameter('uSeed', linear(o.seed)); m.setParameter('uBands', [o.rindW, o.pithW]); m.setParameter('uStyle', o.style);
  m.setParameter('uCenter', [0, 0, 0]); m.setParameter('uAxis', [1, 0, 0]); m.setParameter('uR', 1);
  m.update();
  return own(m);
}
// Each half's own centre and axis for its lining (a mesh instance keeps the very array it is given, so one per half).
export function faceOf(obj: Entity, r: number) {
  const center = new Float32Array(3), axis = new Float32Array([1, 0, 0]);
  const parts = (obj.findComponents('render') as unknown as { entity: Entity; meshInstances: MeshInstance[] }[]).filter((c) => c.entity.name === 'lining').flatMap((c) => c.meshInstances);
  for (const mi of parts) { mi.setParameter('uCenter', center); mi.setParameter('uAxis', axis); mi.setParameter('uR', r); }
  return { set(x: number, y: number, ax: number, ay: number) { center[0] = x; center[1] = y; axis[0] = ax; axis[1] = ay; } };
}

// ---- sprites: many small flat things in one draw, each with a place, a size, a turn, a stretch and a colour ------------
// One shader for all four (`mode` picks the look), so the round compiles it once.
const SPRITE = [
  `float l = length(vAt); vec3 c = vColor.rgb * (1.1 - 0.45 * smoothstep(0.45, 1.0, l)) + vec3(1.0) * smoothstep(0.38, 0.05, length(vAt - vec2(-0.32, 0.36))) * 0.85; gl_FragColor = vec4(gammaCorrectOutput(c), vColor.a * smoothstep(1.0, 0.86, l));`, // a bead
  // a splash soaking into the wood: see-through in the middle, a darker tide-line where it pools at the edge, mottled,
  // and wet (a sheen) while it is fresh
  `float l = length(vAt * vec2(1.0, 1.2)), n = noise(vAt * 4.0 + vSeed * 31.0) * 0.6 + noise(vAt * 11.0 + vSeed * 17.0) * 0.4, rim = smoothstep(0.3, 0.8, l + n * 0.25);
   vec3 c = vColor.rgb * mix(1.05, 0.55, rim) * (0.85 + 0.3 * n); float a = vColor.a * mix(0.66, 0.95, rim) * (0.8 + 0.4 * n);
   float sheen = smoothstep(0.16, 0.0, length(vAt - vec2(-0.18, 0.2) + 0.08 * vec2(n))) + 0.6 * smoothstep(0.07, 0.0, length(vAt - vec2(0.22, -0.05) - 0.1 * n));
   c += vec3(1.0) * sheen * 0.55 * smoothstep(0.5, 0.9, vColor.a); gl_FragColor = vec4(gammaCorrectOutput(c), min(1.0, a + sheen * 0.3 * vColor.a));`,
  `float across = 1.0 - abs(vAt.y * 2.0), along = 1.0 - abs(vAt.x * 2.0); float core = smoothstep(0.0, 0.7, across) * smoothstep(0.0, 0.5, along); gl_FragColor = vec4(gammaCorrectOutput(mix(vColor.rgb, vec3(1.0), core)), core * vColor.a);`, // the line of the cut
  // a run of juice down the wall: a thin trickle that swells into a bead at its foot (the quad's top is where it starts)
  `float y = 0.5 - vAt.y, w = 0.16 + 0.14 * y, body = smoothstep(w, w * 0.6, abs(vAt.x)) * step(vAt.y, 0.5), bead = smoothstep(0.5, 0.36, length(vec2(vAt.x, (vAt.y + 0.36) * 2.6)));
   float a = max(body, bead) * vColor.a * 0.8; vec3 c = vColor.rgb * (0.7 + 0.35 * smoothstep(0.3, 0.0, abs(vAt.x + 0.08))); gl_FragColor = vec4(gammaCorrectOutput(c), a);`,
  // a glow: soft and round, white-hot in the middle (a bomb's danger halo, a fuse spark, a blast)
  `float l = length(vAt) * 2.0, a = smoothstep(1.0, 0.0, l); vec3 c = mix(vColor.rgb, vec3(1.0, 0.97, 0.85), smoothstep(0.3, 0.0, l) * 0.9); gl_FragColor = vec4(gammaCorrectOutput(c), a * vColor.a);`,
  // a puff of smoke: soft, lumpy and grey
  `float l = length(vAt) * 2.0, n = noise(vAt * 5.0 + vSeed * 23.0); float a = smoothstep(1.0, 0.3, l + (n - 0.5) * 0.5) * vColor.a * (0.7 + 0.3 * n); gl_FragColor = vec4(gammaCorrectOutput(vColor.rgb * (0.8 + 0.3 * n)), a);`,
];
function sprites(parent: GraphNode, mesh: Mesh, count: number, mode: number, additive: boolean) {
  const m = new ShaderMaterial({
    uniqueName: 'slice-sprite',
    attributes: { vertex_position: SEMANTIC_POSITION, aPlace: SEMANTIC_ATTR12, aColor: SEMANTIC_ATTR13, aTurn: SEMANTIC_ATTR14 },
    vertexGLSL: `attribute vec3 vertex_position; attribute vec4 aPlace; attribute vec4 aColor; attribute vec4 aTurn;
      uniform mat4 matrix_model; uniform mat4 matrix_viewProjection; varying vec4 vColor; varying vec2 vAt; varying float vSeed;
      void main(void) { vColor = aColor; vSeed = fract(aPlace.z * 7.13); vAt = vertex_position.xy; vec2 p = vertex_position.xy * aTurn.zw * aPlace.w; p = vec2(p.x * aTurn.x - p.y * aTurn.y, p.x * aTurn.y + p.y * aTurn.x);
        gl_Position = matrix_viewProjection * matrix_model * vec4(vec3(p, 0.0) + aPlace.xyz, 1.0); }`,
    fragmentGLSL: `#include "gammaPS"
      varying vec4 vColor; varying vec2 vAt; varying float vSeed; uniform float uMode;
      float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
      void main(void) { if (uMode < 0.5) { ${SPRITE[0]} } else if (uMode < 1.5) { ${SPRITE[1]} } else if (uMode < 2.5) { ${SPRITE[2]} } else if (uMode < 3.5) { ${SPRITE[3]} } else if (uMode < 4.5) { ${SPRITE[4]} } else { ${SPRITE[5]} } }`,
  });
  m.setParameter('uMode', mode); m.blendType = additive ? BLEND_ADDITIVEALPHA : BLEND_NORMAL; m.depthWrite = false; m.cull = CULLFACE_NONE; m.update();
  own(m);
  const format = new VertexFormat(app.graphicsDevice, [{ semantic: SEMANTIC_ATTR12, components: 4, type: TYPE_FLOAT32 }, { semantic: SEMANTIC_ATTR13, components: 4, type: TYPE_FLOAT32 }, { semantic: SEMANTIC_ATTR14, components: 4, type: TYPE_FLOAT32 }]);
  const data = new Float32Array(count * 12), buffer = own(new VertexBuffer(app.graphicsDevice, format, count, { usage: BUFFER_DYNAMIC, data: data.buffer as ArrayBuffer }));
  const mi = new MeshInstance(mesh, m);
  mi.setInstancing(buffer);
  const e = new Entity();
  e.addComponent('render', { meshInstances: [mi], castShadows: false, receiveShadows: false });
  parent.addChild(e);
  return {
    set(i: number, x: number, y: number, z: number, size: number, angle: number, sx: number, sy: number, rgb: number[], alpha: number) {
      data.set([x, y, z, size, rgb[0], rgb[1], rgb[2], alpha, Math.cos(angle), Math.sin(angle), sx, sy], i * 12);
    },
    hide(i: number) { data[i * 12 + 3] = 0; },
    commit() { buffer.setData(data.buffer as ArrayBuffer); },
  };
}
function meshOf(positions: number[], indices: number[]) {
  const m = new Mesh(app.graphicsDevice);
  m.setPositions(positions); m.setIndices(indices); m.update();
  return own(m);
}
const disc = (segments: number) => { const p = [0, 0, 0], idx: number[] = []; for (let k = 0; k <= segments; k++) { const a = (k / segments) * Math.PI * 2; p.push(Math.cos(a), Math.sin(a), 0); if (k) idx.push(0, k, k + 1); } return meshOf(p, idx); };
// A splash: a wobbly body thrown forward (+x), with spikes and runs out of it, mostly forward.
const splash = () => {
  const N = 72, p = [0, 0, 0], idx: number[] = [], spikes = Array.from({ length: 9 }, (_, k) => ({ a: (k / 9) * Math.PI * 2 + Math.sin(k * 7.3) * 0.25, len: 0.35 + 0.45 * Math.abs(Math.sin(k * 3.1)) }));
  for (let k = 0; k <= N; k++) {
    const a = (k / N) * Math.PI * 2;
    let r = 0.62 + 0.06 * Math.sin(a * 5 + 1) + 0.04 * Math.sin(a * 11);
    for (const s of spikes) { const dA = Math.atan2(Math.sin(a - s.a), Math.cos(a - s.a)); r += s.len * Math.max(0, 1 - Math.abs(dA) / 0.13) ** 2 * (Math.cos(s.a) > 0 ? 1.4 : 0.8); }
    p.push(Math.cos(a) * r * 1.0, Math.sin(a) * r * 0.82, 0);
    if (k) idx.push(0, k, k + 1);
  }
  return meshOf(p, idx);
};

// Juice colours are the flesh at its most vivid; the wall is warm and dark, so they are never pale.
export function juice(parent: GraphNode) {
  const BEADS = 220, SPLATS = 36, LINES = 6, RUNS = 48;
  const beads = sprites(parent, disc(16), BEADS, 0, false);
  const splats = sprites(parent, splash(), SPLATS, 1, false);
  const square = meshOf([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], [0, 1, 2, 0, 2, 3]);
  const runs = sprites(parent, square, RUNS, 3, false), lines = sprites(parent, square, LINES, 2, true);
  const bead = Array.from({ length: BEADS }, () => ({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, size: 0, rgb: [1, 1, 1] }));
  const splat = Array.from({ length: SPLATS }, () => ({ life: 0, x: 0, y: 0, size: 0, angle: 0, stretch: 1, seed: 0, rgb: [1, 1, 1] }));
  const run = Array.from({ length: RUNS }, () => ({ life: 0, x: 0, y: 0, len: 0, width: 0, rgb: [1, 1, 1] }));
  const line = Array.from({ length: LINES }, () => ({ life: 0, x: 0, y: 0, angle: 0, len: 0 }));
  // Bombs: a red danger halo behind each one, a white-hot spark on its fuse throwing sparks and a trail of smoke.
  const GLOWS = 40, SMOKES = 60;
  const glows = sprites(parent, square, GLOWS, 4, true), marks = sprites(parent, square, 16, 4, true), smokes = sprites(parent, square, SMOKES, 5, false);
  const glow = Array.from({ length: GLOWS }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, size: 0, grow: 0, rgb: [1, 1, 1] }));
  const smoke = Array.from({ length: SMOKES }, () => ({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, size: 0, seed: 0 }));
  const halos: number[][] = [];
  let ng = 0, nk = 0, t = 0;
  const RED = linear('#ff2414'), HOT = linear('#ffb347'), GREY = linear('#8f8883'), WHITE = [1, 0.95, 0.85];
  const fling = (x: number, y: number, z: number, vx: number, vy: number, size: number, grow: number, max: number, rgb: number[]) => Object.assign(glow[(ng = (ng + 1) % GLOWS)], { life: 1, max, x, y, z, vx, vy, size, grow, rgb });
  const puff = (x: number, y: number, vx: number, vy: number, size: number, max: number) => Object.assign(smoke[(nk = (nk + 1) % SMOKES)], { life: 1, max, x, y, vx, vy, size, seed: Math.random() });
  // Call every frame for each live bomb: its centre, its radius and the tip of its fuse.
  const bomb = (x: number, y: number, r: number, tx: number, ty: number, dt: number) => {
    halos.push([x, y, r, tx, ty]);
    if (Math.random() < dt * 40) { const a = Math.random() * 6.28, v = 1.5 + Math.random() * 2.5; fling(tx, ty, 0.7, Math.cos(a) * v, Math.sin(a) * v + 1.5, 0.12 + Math.random() * 0.1, 0, 0.25 + Math.random() * 0.2, HOT); }
    if (Math.random() < dt * 22) puff(tx, ty, (Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.5, 0.22 + Math.random() * 0.12, 0.7 + Math.random() * 0.4);
  };
  // A bomb going off: a white-hot flash, a red fireball, sparks every way and a cloud of smoke.
  const blast = (x: number, y: number, r: number) => {
    fling(x, y, 1.5, 0, 0, r * 3.2, r * 5, 0.35, HOT); fling(x, y, 1.4, 0, 0, r * 4.5, r * 6, 0.55, RED);
    for (let k = 0; k < 22; k++) { const a = Math.random() * 6.28, v = 4 + Math.random() * 8; fling(x, y, 1.3, Math.cos(a) * v, Math.sin(a) * v, 0.18 + Math.random() * 0.16, 0, 0.3 + Math.random() * 0.35, k % 3 ? HOT : RED); }
    for (let k = 0; k < 12; k++) { const a = Math.random() * 6.28, v = 0.6 + Math.random() * 1.6; puff(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, Math.cos(a) * v, Math.sin(a) * v + 0.6, r * (0.7 + Math.random() * 0.6), 1.2 + Math.random() * 0.6); }
  };
  let nb = 0, ns = 0, nl = 0, nr = 0;
  // A cut at (x, y) by a swing heading (ax, ay); `big` for a hard cut.
  const cut = (x: number, y: number, ax: number, ay: number, hex: string, big: boolean, r: number) => {
    const rgb = linear(hex), heading = Math.atan2(ay, ax);
    Object.assign(line[(nl = (nl + 1) % LINES)], { life: 1, x, y, angle: heading, len: r * (big ? 4.2 : 3.4) });
    fling(x, y, 1.25, 0, 0, r * (big ? 1.6 : 1.1), r * 1.5, 0.14, WHITE); // a flash where the blade went through
    for (let k = 0; k < (big ? 34 : 22); k++) { // thrown mostly along the swing, some sprayed out to the sides with the halves
      const b = bead[(nb = (nb + 1) % BEADS)], side = Math.random() < 0.3, a = heading + (side ? (Math.random() < 0.5 ? 1 : -1) * (1.2 + Math.random() * 0.6) : (Math.random() - 0.5) * 0.9), v = (big ? 7 : 5) * (0.35 + Math.random() * 0.9);
      Object.assign(b, { life: 1, max: 0.45 + Math.random() * 0.45, x: x + (Math.random() - 0.5) * r * 0.6, y: y + (Math.random() - 0.5) * r * 0.6, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 1.5, size: (0.05 + Math.random() * 0.09) * (k < 6 ? 1.6 : 1), rgb });
    }
    const n = big ? 3 : 2; // the main splash just past the fruit, then smaller ones further along the swing
    for (let k = 0; k < n; k++) {
      const s = splat[(ns = (ns + 1) % SPLATS)], far = k ? r * (0.9 + k * 0.6 + Math.random() * 0.4) : r * 0.25;
      Object.assign(s, { life: 1, x: x + Math.cos(heading) * far + (Math.random() - 0.5) * 0.3, y: y + Math.sin(heading) * far + (Math.random() - 0.5) * 0.3, size: k ? r * (0.35 + Math.random() * 0.2) : r * (big ? 1.25 : 1.05), angle: heading + (k ? Math.random() * 6.28 : (Math.random() - 0.5) * 0.4), stretch: k ? 1 : 1.25, seed: Math.random(), rgb });
      for (let j = 0; j < (k ? 1 : 2); j++) Object.assign(run[(nr = (nr + 1) % RUNS)], { life: 1, x: s.x + (Math.random() - 0.5) * s.size * 0.9, y: s.y - Math.random() * s.size * 0.25, len: s.size * (0.5 + Math.random() * 0.9), width: 0.11 + Math.random() * 0.07, rgb });
    }
  };
  const update = (dt: number) => {
    bead.forEach((b, i) => {
      if (b.life <= 0) return beads.hide(i);
      b.life -= dt / b.max; b.vy -= 13 * dt; b.vx *= 1 - dt * 0.8; b.x += b.vx * dt; b.y += b.vy * dt;
      const k = Math.max(0, b.life), sp = Math.hypot(b.vx, b.vy);
      beads.set(i, b.x, b.y, 0.6, b.size * (0.4 + 0.6 * k), Math.atan2(b.vy, b.vx), 1 + Math.min(1.2, sp * 0.06), 1, b.rgb, Math.min(1, k * 3));
    });
    splat.forEach((s, i) => {
      if (s.life <= 0) return splats.hide(i);
      s.life -= dt / 2.2;
      const k = Math.max(0, s.life), grow = 0.35 + ((1 - k) * 2.2) / 0.1; // in at once (a slap), then soaking away
      splats.set(i, s.x, s.y - (1 - k) * 0.12, -19 + s.seed * 0.4, s.size * Math.min(1, grow), s.angle, s.stretch, 1, s.rgb, 0.9 * Math.min(1, k * 2.4));
    });
    run.forEach((r, i) => { // runs down the wall, slowing as it goes, and dries with its splash
      if (r.life <= 0) return runs.hide(i);
      r.life -= dt / 2.1;
      const k = Math.max(0, r.life), long = r.len * (1 - (1 - Math.min(1, (1 - k) * 1.6)) ** 2);
      runs.set(i, r.x, r.y - long / 2, -19.3, 1, 0, r.width, Math.max(0.01, long), r.rgb, 0.9 * Math.min(1, k * 2.4));
    });
    line.forEach((l, i) => {
      if (l.life <= 0) return lines.hide(i);
      l.life -= dt / 0.16;
      const k = Math.max(0, l.life);
      lines.set(i, l.x, l.y, 1.2, 1, l.angle, l.len * (1.15 - 0.15 * k), 0.16 * k + 0.02, [1, 0.95, 0.85], k);
    });
    t += dt;
    for (let i = 0; i < 16; i++) marks.hide(i); // halos and fuse sparks, drawn fresh each frame for the bombs that asked
    halos.slice(0, 8).forEach(([x, y, r, tx, ty], i) => {
      const beat = 0.5 + 0.5 * Math.sin(t * 14);
      marks.set(i * 2, x, y, -0.6, r * (4.4 + 0.5 * beat), 0, 1, 1, RED, 0.7 + 0.25 * beat);
      marks.set(i * 2 + 1, tx, ty, 0.8, 0.8 + 0.4 * Math.random(), Math.random() * 6.28, 1, 1, HOT, 1);
    });
    halos.length = 0;
    glow.forEach((g, slot) => {
      if (g.life <= 0) return glows.hide(slot);
      g.life -= dt / g.max; g.vy -= 6 * dt; g.x += g.vx * dt; g.y += g.vy * dt; g.vx *= 1 - dt * 2; g.vy *= 1 - dt * 2;
      const k = Math.max(0, g.life);
      glows.set(slot, g.x, g.y, g.z, g.size + g.grow * (1 - k), Math.atan2(g.vy, g.vx), 1 + Math.min(2, Math.hypot(g.vx, g.vy) * 0.15), 1, g.rgb, k);
    });
    smoke.forEach((p, i) => {
      if (p.life <= 0) return smokes.hide(i);
      p.life -= dt / p.max; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - dt; p.vy *= 1 - dt * 0.5;
      const k = Math.max(0, p.life);
      smokes.set(i, p.x, p.y, -0.4 + p.seed * 0.2, p.size * (1 + (1 - k) * 1.8), p.seed * 6.28, 1, 1, GREY, 0.55 * k);
    });
    beads.commit(); splats.commit(); runs.commit(); lines.commit(); glows.commit(); marks.commit(); smokes.commit();
  };
  return { cut, update, bomb, blast };
}

// The blade: what a fast hand leaves behind. A bright, tapered slash along the last ~150 ms of the swing, white-hot
// down its middle with a glow in the player's colour at its edges. It is as wide as the swing is fast and is gone
// almost as soon as the hand stops, so a big swing looks like a sword stroke and a still hand is just its bead.
const BLADE = 24, BLADE_TIME = 0.2;
type Hand = { p: number; x: number; y: number; speed: number; on: boolean };
export function blades(parent: GraphNode, colors: string[]) {
  const looks = colors.map((hex) => {
    const m = new ShaderMaterial({
      uniqueName: 'slice-blade',
      attributes: { vertex_position: SEMANTIC_POSITION, vertex_texCoord0: SEMANTIC_TEXCOORD0 },
      vertexGLSL: `attribute vec3 vertex_position; attribute vec2 vertex_texCoord0; uniform mat4 matrix_model; uniform mat4 matrix_viewProjection; varying vec2 vAlong;
        void main(void) { vAlong = vertex_texCoord0; gl_Position = matrix_viewProjection * matrix_model * vec4(vertex_position, 1.0); }`,
      fragmentGLSL: `#include "gammaPS"
        varying vec2 vAlong; uniform vec3 uGlow; uniform float uOn;
        void main(void) {
          float t = vAlong.x, edge = 1.0 - abs(vAlong.y * 2.0 - 1.0);
          float core = smoothstep(0.3, 0.8, edge), glow = smoothstep(0.0, 0.3, edge);
          vec3 c = mix(uGlow * 1.6 + 0.25, vec3(1.0), core * (1.0 - 0.6 * t));
          gl_FragColor = vec4(gammaCorrectOutput(c), glow * (1.0 - t * t) * uOn); }`,
    });
    m.blendType = BLEND_ADDITIVEALPHA; m.depthWrite = false; m.cull = CULLFACE_NONE;
    m.setParameter('uGlow', linear(hex)); m.setParameter('uOn', 0); m.update();
    return own(m);
  });
  const all = looks.map((look) => ({ look, strip: ribbon(parent, BLADE, look), path: [] as { x: number; y: number; t: number }[], power: 0 }));
  let now = 0;
  const update = (dt: number, hands: Hand[]) => {
    now += dt;
    hands.forEach((h, i) => {
      const b = all[i]; if (!b) return;
      if (!h.on) { b.path.length = 0; b.power = 0; b.look.setParameter('uOn', 0); return; }
      b.path.unshift({ x: h.x, y: h.y, t: now });
      while (b.path.length > 2 && now - b.path[b.path.length - 1].t > BLADE_TIME * 1.5) b.path.pop();
      // How bright and wide: rises at once with a fast hand, falls away over a tenth of a second when it slows.
      const want = Math.min(1, Math.max(0, (h.speed - 1.2) / 8));
      b.power = want > b.power ? want : Math.max(want, b.power - dt * 4);
      b.look.setParameter('uOn', Math.min(1, b.power * 2.5));
      const pos = b.strip.positions, W = 0.14 + 0.34 * b.power;
      let j = 0;
      for (let k = 0; k < BLADE; k++) { // resample the path at even steps back in time, head first
        const age = (k / (BLADE - 1)) * BLADE_TIME * (0.55 + 0.45 * b.power), at = now - age;
        while (j < b.path.length - 2 && b.path[j + 1].t > at) j++;
        const p = b.path[j], q = b.path[Math.min(j + 1, b.path.length - 1)], f = p.t === q.t ? 0 : Math.min(1, Math.max(0, (p.t - at) / (p.t - q.t)));
        const x = p.x + (q.x - p.x) * f, y = p.y + (q.y - p.y) * f;
        pos[k * 6] = x; pos[k * 6 + 1] = y;
      }
      for (let k = 0; k < BLADE; k++) { // then give it width across its own direction: a point at the hand, widest just behind, tapering to nothing
        const a = Math.max(k - 1, 0) * 6, c = Math.min(k + 1, BLADE - 1) * 6, dx = pos[c] - pos[a], dy = pos[c + 1] - pos[a + 1], len = Math.hypot(dx, dy) || 1;
        const t = k / (BLADE - 1), w = W * Math.min(1, 0.35 + t * 6) * (1 - t) ** 0.9, x = pos[k * 6], y = pos[k * 6 + 1], nx = (-dy / len) * w, ny = (dx / len) * w;
        pos.set([x + nx, y + ny, 0.95, x - nx, y - ny, 0.95], k * 6);
      }
      b.strip.commit();
    });
  };
  return { update };
}
