// The musician's side of Chord Duel: their road is a note highway, and a real-looking piano stands at the front of it.
// One thing carries the whole cue. Cubes with note names come down the road out of the gap to run through, spread to the
// very keys to press, and land on them at the moment to play; a sign above them names the chord and the move. A ribbon
// of light ties keys, cubes and gap together. Yellow, pink and blue ask (a lane, a jump, a duck); green only ever means done.
import { BLEND_ADDITIVEALPHA, BLEND_NORMAL, CULLFACE_NONE, FILTER_LINEAR, FILTER_LINEAR_MIPMAP_LINEAR, ADDRESS_CLAMP_TO_EDGE, Mesh, PIXELFORMAT_RGBA8, SEMANTIC_POSITION, SEMANTIC_TEXCOORD0, ShaderMaterial, Texture, type Entity, type MeshInstance, type StandardMaterial } from 'playcanvas';
import { ACTIONS, LANE_OF, SIZES, cueOf, type Action, type Cue, type Row } from './duel.ts';
import { BENT, app, color, glowLook, lamps, wave, fade, lit, node, own, ribbon, shapes, show, type Scene } from './engine.ts';
import { bursts } from './kit.ts';
import { impacts } from './impact.ts';

// Seconds before the obstacle when the cubes land on the keys: time enough to get there, and the middle of what a hop forgives.
// Two beats for a lane, one for a hop, at the band's 100 a minute (a check holds them to it), so notes land on the beat as their obstacles do.
export const LEAD: Record<Action, number> = { left: 1.2, home: 1.2, right: 1.2, jump: 0.6, duck: 0.6 };
export const APART = 0.6; // seconds between the two notes of a pair
export const ASK: Record<Action, string> = { left: '#ffd83d', home: '#ffd83d', right: '#ffd83d', jump: '#ff5fa8', duck: '#4fd8ff' };
const DONE = '#3dff8f', WRONG = '#ff5a4d', WIDE = 6.0, KEYS_Z = 2.0, KEYS_Y = 0.62, KEY_LONG = 1.6, TILT = 11, FOLD = 13; // FOLD: from this far away things are drawn larger than they are, to be read
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'], BLACK = [1, 3, 6, 8, 10];
const isBlack = (note: number) => BLACK.includes(note % 12);
const rgb = (hex: string) => { const c = color(hex); return new Float32Array([c.r, c.g, c.b].map((v) => v ** 2.2)); };
const clamp = (v: number) => Math.max(0, Math.min(1, v)), smooth = (v: number) => { const k = clamp(v); return k * k * (3 - 2 * k); };

// ---- print: words and arrows drawn once on a 2D canvas, shown on a flat card ----
// Everything here bends with the road ahead (see `bend` in engine.ts), like the rest of the world.
const vertexGLSL = `attribute vec3 vertex_position; attribute vec2 vertex_texCoord0; uniform mat4 matrix_model; uniform mat4 matrix_viewProjection; varying vec2 vUv; ${BENT}
  void main(void) { vUv = vertex_texCoord0; gl_Position = matrix_viewProjection * vec4(bent((matrix_model * vec4(vertex_position, 1.0)).xyz), 1.0); }`;
const attributes = { vertex_position: SEMANTIC_POSITION, vertex_texCoord0: SEMANTIC_TEXCOORD0 };
const printLook = () => {
  const m = new ShaderMaterial({ uniqueName: 'romp-print', attributes, vertexGLSL, fragmentGLSL: `#include "gammaPS"
    varying vec2 vUv; uniform sampler2D uPrint; uniform float uAlpha; uniform vec3 uWash; uniform float uMix;
    void main(void) { vec4 t = texture2D(uPrint, vUv); if (t.a * uAlpha < 0.01) discard; gl_FragColor = vec4(gammaCorrectOutput(mix(pow(t.rgb, vec3(2.2)), uWash, uMix)), t.a * uAlpha); }` });
  m.blendType = BLEND_NORMAL; m.cull = CULLFACE_NONE; m.depthWrite = false;
  m.setParameter('uAlpha', 1); m.setParameter('uMix', 0); m.setParameter('uWash', rgb(DONE)); m.update();
  return own(m);
};
const card = () => {
  const m = new Mesh(app.graphicsDevice);
  m.setPositions([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]); m.setNormals([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]); m.setUvs(0, [0, 1, 1, 1, 1, 0, 0, 0]); m.setIndices([0, 1, 2, 0, 2, 3]); m.update();
  return own(m);
};
function print(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new Texture(app.graphicsDevice, { name: 'print', width: w, height: h, format: PIXELFORMAT_RGBA8, mipmaps: true, minFilter: FILTER_LINEAR_MIPMAP_LINEAR, magFilter: FILTER_LINEAR, addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE, anisotropy: 4 });
  t.setSource(canvas);
  return own(t);
}
const font = (px: number) => `700 ${px}px Fredoka, system-ui, sans-serif`;
const write = (c: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, room: number) => {
  c.font = font(px); const k = Math.min(1, room / c.measureText(text).width); c.font = font(px * k); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x, y + px * k * 0.05);
};
const arrow = (c: CanvasRenderingContext2D, action: Action, x: number, y: number, r: number) => {
  c.save(); c.translate(x, y); c.rotate({ left: -90, home: 0, right: 90, jump: 0, duck: 180 }[action] * Math.PI / 180); c.beginPath();
  if (action === 'home') { c.arc(0, 0, r * 0.62, 0, 7); c.lineWidth = r * 0.34; c.stroke(); c.beginPath(); c.arc(0, 0, r * 0.2, 0, 7); c.fill(); }
  else { c.moveTo(0, -r); c.lineTo(r * 0.95, 0.05 * r); c.lineTo(r * 0.36, 0.05 * r); c.lineTo(r * 0.36, r * 0.9); c.lineTo(-r * 0.36, r * 0.9); c.lineTo(-r * 0.36, 0.05 * r); c.lineTo(-r * 0.95, 0.05 * r); c.closePath(); c.lineJoin = 'round'; c.lineWidth = r * 0.16; c.stroke(); c.fill(); }
  c.restore();
};
const MOVE: Record<Action, string> = { left: 'LEFT', home: 'MIDDLE', right: 'RIGHT', jump: 'JUMP', duck: 'DUCK' };

// ---- a chunky tile with rounded corners and a bevel, one unit each way ----
function tile() {
  const R = 0.2, N = 6, ring = (inset: number, z: number) => Array.from({ length: 4 * (N + 1) }, (_, i) => { const q = Math.floor(i / (N + 1)), a = (q + (i % (N + 1)) / N) * Math.PI / 2, sx = [1, -1, -1, 1][q], sy = [1, 1, -1, -1][q]; return [sx * (0.5 - R) + Math.cos(a) * (R - inset), sy * (0.5 - R) + Math.sin(a) * (R - inset), z, Math.cos(a), Math.sin(a)]; });
  const p: number[] = [], n: number[] = [], idx: number[] = [], rings = [ring(0, -0.5), ring(0, 0.34), ring(0.07, 0.5)], len = rings[0].length;
  const push = (v: number[], nx: number, ny: number, nz: number) => { p.push(v[0], v[1], v[2]); n.push(nx, ny, nz); return p.length / 3 - 1; };
  for (const [a, b, nz] of [[0, 1, 0], [1, 2, 0.9]] as const) { const at = p.length / 3, l = Math.hypot(1, nz); for (const r of [rings[a], rings[b]]) r.forEach((v) => push(v, v[3] / l, v[4] / l, nz / l)); for (let i = 0; i < len; i++) { const j = (i + 1) % len; idx.push(at + i, at + j, at + len + i, at + j, at + len + j, at + len + i); } }
  const mid = push([0, 0, 0.5], 0, 0, 1), at = mid + 1; rings[2].forEach((v) => push(v, 0, 0, 1)); for (let i = 0; i < len; i++) idx.push(mid, at + i, at + ((i + 1) % len));
  const m = new Mesh(app.graphicsDevice); m.setPositions(p); m.setNormals(n); m.setIndices(idx); m.update();
  return own(m);
}

// The road under the notes: dark glass, so the cubes are the brightest thing on it, with bars that roll by and lit edges.
function glass(half: number, lane: number) {
  const m = own(new ShaderMaterial({ uniqueName: 'romp-glass', attributes: { vertex_position: SEMANTIC_POSITION },
    vertexGLSL: `attribute vec3 vertex_position; uniform mat4 matrix_model; uniform mat4 matrix_viewProjection; varying vec3 vAt; varying float vZ; ${BENT}
      void main(void) { vAt = vertex_position; vec4 w = matrix_model * vec4(vertex_position, 1.0); vZ = w.z; gl_Position = matrix_viewProjection * vec4(bent(w.xyz), 1.0); }`,
    fragmentGLSL: `#include "gammaPS"
      varying vec3 vAt; varying float vZ; uniform float uDrive; uniform float uBeat; uniform float uLane; uniform float uHalf; uniform vec3 uEdge; uniform float uOpen; uniform vec3 uTint; uniform float uLit;
      void main(void) {
        float far = clamp((-vZ - 34.0) / 34.0, 0.0, 1.0), soft = 0.015 + max(0.0, 8.0 - vZ) * 0.0032, z = vZ - uDrive;
        float bar = smoothstep(0.10 + soft * 2.0, 0.0, abs(fract(z / uBeat + 0.5) - 0.5) * uBeat), line = smoothstep(0.035 + soft, 0.035 - soft, abs(abs(vAt.x) - uLane * 0.5)), edge = smoothstep(0.10 + soft, 0.10 - soft, uHalf - abs(vAt.x)), halo = exp(-(uHalf - abs(vAt.x)) * 2.6);
        float lane = smoothstep(uLane * 0.5, uLane * 0.5 - 0.5, abs(vAt.x - uOpen * uLane)); // the lane to be in, washed in the colour of the cue
        vec3 c = vec3(0.018, 0.012, 0.055) + vec3(0.05, 0.04, 0.14) * bar + vec3(0.16, 0.14, 0.36) * line + uEdge * (edge * 0.95 + halo * 0.16) + uTint * lane * uLit * (0.42 + 0.18 * bar);
        gl_FragColor = vec4(gammaCorrectOutput(c), 0.93 * (1.0 - far));
      }` }));
  m.blendType = BLEND_NORMAL; m.depthWrite = false; m.cull = CULLFACE_NONE;
  m.setParameter('uDrive', 0); m.setParameter('uBeat', 7.8); m.setParameter('uLane', lane); m.setParameter('uHalf', half); m.setParameter('uEdge', rgb('#34d399')); m.setParameter('uOpen', 0); m.setParameter('uTint', rgb(ASK.home)); m.setParameter('uLit', 0); m.update();
  return m;
}
const beamLook = () => {
  const m = new ShaderMaterial({ uniqueName: 'romp-beam', attributes, vertexGLSL, fragmentGLSL: `#include "gammaPS"
    varying vec2 vUv; uniform vec3 uTint; uniform float uPower; uniform float uFlow;
    void main(void) { float across = abs(vUv.y * 2.0 - 1.0), core = smoothstep(0.5, 0.0, across), halo = pow(1.0 - across, 2.0), run = smoothstep(0.25, 0.0, abs(fract(vUv.x * 5.0 - uFlow) - 0.5)); gl_FragColor = vec4(gammaCorrectOutput(uTint * (0.8 + run) + vec3(core * 0.25)), (halo * 0.42 + core * (0.25 + 0.5 * run)) * uPower * smoothstep(1.0, 0.8, vUv.x)); }` });
  m.blendType = BLEND_ADDITIVEALPHA; m.depthWrite = false; m.cull = CULLFACE_NONE; m.setParameter('uTint', rgb(ASK.home)); m.setParameter('uPower', 0); m.setParameter('uFlow', 0); m.update();
  return own(m);
};
const looks = (e: Entity) => (e.render as unknown as { meshInstances: MeshInstance[] }).meshInstances[0];

export type Coming = { row: Row & { done?: boolean }; z: number }; // an obstacle on its way to the musician's runner
export type Highway = ReturnType<typeof highway>;
export function highway(scene: Scene, o: { x: number; lane: number; skill: number; roam: boolean; key: number }) {
  const sparks = bursts(scene.root), bang = impacts(scene.root), root = node(scene.root, undefined, undefined, [o.x, 0, 0]), half = o.lane * 1.65, glassLook = glass(half, o.lane);
  const EDGE = rgb('#34d399'), edge = new Float32Array(3), edgeAt = (f: number) => { for (let i = 0; i < 3; i++) edge[i] = EDGE[i] * (1 + f * 2.5); return edge; }; // the road's rim flares on a hit
  const road = node(root, shapes.strip(half * 2, 80, 80), glassLook, [0, 0.035, -36]); // in strips, so it can bend
  const face = card(), cube = tile(), block = shapes.box(1, 1, 1);
  const paint = (hex: string, glow = 0.55) => lit(hex, { emissive: hex, glow, fog: false }), keyPaint = (hex: string) => lit(hex, { emissive: hex, glow: 0.3, fog: false });
  const ink = { white: lit('#fffdf5', { emissive: '#6d6a80', glow: 0.5, fog: false }), black: lit('#1b1530', { emissive: '#0c0818', glow: 1, fog: false }), done: paint(DONE, 0.8), wrong: paint(WRONG), hot: paint('#ffffff', 1.1), case: lit('#2a1c57', { emissive: '#1a1040', glow: 0.7, fog: false }), felt: paint('#34d399', 1.1) };
  const ball = shapes.sphere(0.24, 12), bulb = paint('#ffd08a', 1.5), haloLook = glowLook('#ffb45e', 1.1);
  const asks: Record<string, StandardMaterial> = Object.fromEntries([...new Set(Object.values(ASK))].map((hex) => [hex, paint(hex)]));
  const keyAsks: Record<string, StandardMaterial> = Object.fromEntries([...new Set(Object.values(ASK))].map((hex) => [hex, keyPaint(hex)]));
  // The notes are drawn last, over carts and runner alike: what to play is never hidden. (`drawBucket`: higher is drawn earlier.)
  const onTop = (m: StandardMaterial) => { m.blendType = BLEND_NORMAL; m.opacity = 0.999; m.depthTest = false; m.depthWrite = false; m.update(); return m; }, hot = onTop(paint('#ffffff', 1.1)), noteDone = onTop(paint(DONE, 0.8));
  Object.values(asks).forEach(onTop); looks(road).drawBucket = 200;
  for (const m of [hot, noteDone, ...Object.values(ink), ...Object.values(asks), ...Object.values(keyAsks)]) node(root, cube, m, [0, -30, 0]); // each is drawn once before "Go"

  // Street lamps down the strip between the two roads, two beats apart: each passes the runners on a beat, and they swell with it.
  const row = Array.from({ length: 6 }, () => { const e = node(scene.root); node(e, block, ink.case, [0, 0.75, 0]).setLocalScale(0.12, 1.5, 0.12); node(e, block, ink.case, [0, 0.1, 0]).setLocalScale(0.5, 0.2, 0.5); node(e, ball, bulb, [0, 1.65, 0]); return { e, halo: node(e, shapes.quad(2, 2), haloLook, [0, 1.65, 0.1]) }; });

  // ---- the piano ----
  const board = node(root, undefined, undefined, [0, KEYS_Y, KEYS_Z]); board.setLocalEulerAngles(TILT, 0, 0);
  const bed = o.skill === 0 ? 2 * 2.8 + 0.36 : WIDE + 0.36; // as wide as the keys it holds
  node(board, block, ink.case, [0, -0.26, KEY_LONG / 2 + 0.02]).setLocalScale(bed, 0.3, KEY_LONG + 0.3);
  node(board, block, ink.case, [0, 0.0, -0.16]).setLocalScale(bed, 0.56, 0.24);
  node(board, block, ink.felt, [0, 0.285, -0.16]).setLocalScale(bed - 0.16, 0.04, 0.1);
  for (const s of [-1, 1]) node(board, block, ink.case, [s * (bed / 2 - 0.09), 0.02, KEY_LONG / 2 - 0.05]).setLocalScale(0.18, 0.5, KEY_LONG + 0.25); // cheeks either side
  const letters = new Map<string, Texture>(), letterOf = (name: string, dark: boolean) => {
    const id = name + dark; if (!letters.has(id)) letters.set(id, print(128, 128, (c) => { c.fillStyle = dark ? '#1a0f3d' : '#e9e4ff'; write(c, name, 64, 64, 104, 118); }));
    return letters.get(id)!;
  };
  type Key = { note: number; black: boolean; e: Entity; body: Entity; label: Entity; look: MeshInstance; x: number; w: number; down: number; flash: number };
  let keys: Key[] = [], now = '';
  const pool: Entity[] = [];
  const labelled = (parent: Entity) => node(parent, face, printLook());
  const write3 = (e: Entity, t: Texture) => (looks(e).material as ShaderMaterial).setParameter('uPrint', t);
  for (let i = 0; i < 30; i++) { const e = node(board), body = node(e, block, ink.white), label = labelled(e); label.setLocalEulerAngles(-90, 0, 0); write3(label, letterOf('C', true)); body.name = 'body'; pool.push(e); }
  // The stretch of keys this key and this skill need, the home note in the middle when there is only one to play.
  const lay = (key: number, size: number) => {
    const id = `${key} ${size}`; if (id === now) return; now = id;
    const all = ACTIONS.flatMap((a) => cueOf(o.skill, key, size, a).hand), tonic = cueOf(0, key, 0, 'home').hand[0], single = o.skill === 0;
    let lo = Math.min(...all), hi = Math.max(...all); if (isBlack(lo)) lo--; if (isBlack(hi)) hi++; if (single) { lo -= 2; hi += 2; if (isBlack(lo)) lo--; if (isBlack(hi)) hi++; }
    const list = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i), count = list.filter((n) => !isBlack(n)).length, w = single ? o.lane : WIDE / count;
    let at = 0; const spots = list.map((note) => { const black = isBlack(note), x = black ? at * w : (at++ + 0.5) * w; return { note, black, x, w: black ? w * (single ? 0.5 : 0.62) : w }; });
    const shift = single ? spots.find((s) => s.note === tonic)!.x : (count * w) / 2;
    pool.forEach((e) => show(e, false));
    const edge = (black: boolean) => (single ? (black ? 2.8 : 2.42) : WIDE / 2); // the keys in play whole, no slivers of the next white ones
    keys = spots.map((s) => ({ ...s, l: Math.max(-edge(s.black), s.x - shift - s.w / 2), r: Math.min(edge(s.black), s.x - shift + s.w / 2) })).filter((s) => s.r - s.l > 0.15).map((s, i) => {
      const e = pool[i], body = e.children[0] as Entity, label = e.children[1] as Entity, x = (s.l + s.r) / 2, w = s.r - s.l, long = s.black ? KEY_LONG * 0.6 : KEY_LONG, size = Math.min(s.black ? 0.62 : 0.95, w * 0.9);
      show(e, true); e.setLocalPosition(x, s.black ? 0.14 : 0, 0); e.setLocalEulerAngles(0, 0, 0);
      body.setLocalPosition(0, 0, long / 2); body.setLocalScale(w - (s.black ? 0.06 : 0.1), s.black ? 0.46 : 0.4, long); // thick keys with gaps between: a real key bed, not a picture of one
      label.setLocalPosition(0, s.black ? 0.24 : 0.21, long - size * 0.56); label.setLocalScale(size, size, 1); show(label, w > 0.2);
      write3(label, letterOf(nameOf(s.note, key, size), !s.black));
      looks(body).material = s.black ? ink.black : ink.white;
      return { note: s.note, black: s.black, e, body, label, look: looks(body), x, w, down: 0, flash: 0 };
    });
  };
  // Spelled the way the chords of this key are.
  const nameOf = (note: number, key: number, _size: number) => { for (const a of ACTIONS) { const c = cueOf(o.skill, key, 0, a), i = c.hand.indexOf(note), said = o.skill === 1 ? c.name.split(' ') : o.skill === 0 ? [c.name] : c.notes.replace(/.* \+ /, '').split(' '); if (i >= 0) { const n = said[o.skill === 5 ? i - 1 : i] ?? said[0]; if (n) return n; } } return NAMES[note % 12]; };
  const keyFor = (note: number) => keys.find((k) => k.note === note) ?? keys.find((k) => k.note % 12 === note % 12);

  // ---- what comes down the road ----
  const signs = new Map<string, Texture>(), signOf = (action: Action, cue: Cue) => {
    const name = o.skill <= 1 ? '' : cue.name, id = `${action} ${name}`;
    if (!signs.has(id)) signs.set(id, print(512, 208, (c) => {
      const hex = ASK[action]; c.fillStyle = '#160b38'; c.beginPath(); c.roundRect(6, 6, 500, 196, 64); c.fill(); c.lineWidth = 12; c.strokeStyle = hex; c.stroke();
      c.fillStyle = c.strokeStyle = hex; arrow(c, action, 104, 104, 58); if (name) { c.fillStyle = '#fff'; write(c, name, 326, 106, 168, 300); } else write(c, MOVE[action], 326, 106, 118, 300);
    }));
    return signs.get(id)!;
  };
  // Played: the sign itself turns into the grade, so the praise sits where the eye already is.
  const grades = new Map(['Perfect!', 'Good!', 'Ready!'].map((w) => [w, print(512, 208, (c) => {
    c.fillStyle = DONE; c.beginPath(); c.roundRect(6, 6, 500, 196, 64); c.fill(); c.lineWidth = 12; c.strokeStyle = '#ffffff'; c.stroke();
    c.fillStyle = '#0b3d1f'; write(c, w, 256, 106, 132, 440);
  })]));
  for (const k of o.roam ? Array.from({ length: 9 }, (_, i) => i) : [o.key]) for (const a of ACTIONS) { const c = cueOf(o.skill, k, 0, a); signOf(a, c); for (const note of c.hand) letterOf(nameOf(note, k, 0), true); }
  const trains = [0, 1].map(() => {
    const sign = labelled(root); write3(sign, letterOf('C', true)); looks(sign).drawBucket = 90; (looks(sign).material as ShaderMaterial).depthTest = false;
    const cubes = Array.from({ length: 5 }, () => { const e = node(root), body = node(e, cube, hot), label = labelled(e); label.setLocalPosition(0, 0, 0.53); looks(body).drawBucket = 100; looks(label).drawBucket = 99; (looks(label).material as ShaderMaterial).depthTest = false; write3(label, letterOf('C', true)); const look = beamLook(), beam = ribbon(root, 22, look); looks(beam.entity).drawBucket = 150; return { e, body, label, beam, look, x: 0, y: 0, z: 0 }; });
    return { sign, cubes, row: undefined as Coming['row'] | undefined, cue: undefined as Cue | undefined, hit: -1, from: cubes.map(() => [0, 0, 0]), first: -1 };
  });
  const rings = Array.from({ length: 2 }, () => { const e = node(root, shapes.ring(0.82, 1, 40), paint('#ffffff', 1)); (looks(e).material as StandardMaterial).opacity = 0.99; (looks(e).material as StandardMaterial).blendType = BLEND_ADDITIVEALPHA; looks(e).material.update(); e.setLocalEulerAngles(-90, 0, 0); return { e, t: 9 }; });
  const state = { t: 0, lit: 0, open: 0, sizes: SIZES.length, kick: 0, flash: 0, wave: 9, tint: DONE, x: 0 };
  // The runner with the body gets the same kind of sign, over their head: which way to go, big, then green once they are there.
  const coach = labelled(root), words = new Map<string, Texture>(ACTIONS.flatMap((a) => [false, true].map((ok) => [`${a} ${ok}`, print(512, 208, (c) => { c.fillStyle = ok ? DONE : '#160b38'; c.beginPath(); c.roundRect(6, 6, 500, 196, 64); c.fill(); c.lineWidth = 12; c.strokeStyle = ok ? '#ffffff' : ASK[a]; c.stroke(); c.fillStyle = c.strokeStyle = ok ? '#0b3d1f' : ASK[a]; arrow(c, a, 104, 104, 58); write(c, MOVE[a], 326, 106, 118, 300); })] as const))); write3(coach, words.get('home false')!); (looks(coach).material as ShaderMaterial).depthTest = false; looks(coach).drawBucket = 90;
  let coached = '';
  // Light that runs from a struck key up the road, under the runner, and fades: the note goes where the runner goes.
  const pillars = Array.from({ length: 6 }, () => { const e = node(root, block, paint(DONE, 1)); const m = looks(e).material as StandardMaterial; m.opacity = 0.99; m.blendType = BLEND_ADDITIVEALPHA; m.update(); show(e, false); return { e, t: 9, w: 1 }; });

  lay(o.key, 0);
  return {
    // `coming`: the obstacles ahead, nearest first. `runner`: where the musician's runner is, across its own road.
    update(dt: number, coming: Coming[], held: Set<number>, speed: number, band: { at: number; beat: number }, runner: { x: number; y: number }, ready: boolean) {
      state.t += dt;
      // The bars on the road are the beats: each reaches the keys as its beat sounds, with the notes riding on them. The rim breathes in time.
      const phase = band.at - Math.floor(band.at), pulse = (1 - phase) ** 3, metres = speed * band.beat; glassLook.setParameter('uBeat', metres); glassLook.setParameter('uDrive', KEYS_Z - 0.35 + phase * metres);
      const gap = metres * 2, near = (band.at / 2 - Math.floor(band.at / 2)) * gap, now0 = coming[0];
      row.forEach(({ e, halo }, i) => { e.setLocalPosition(0, 0, near - i * gap); show(e, near - i * gap < 5.5); const s = 1.9 + pulse * 0.7; halo.setLocalScale(s, s, 1); });
      lamps(1, near, gap, 0.85 + pulse * 0.45, now0 && ready ? (now0.row.done ? DONE : ASK[now0.row.action]) : '#34d399', o.x);
      const first = coming[0]; if (first) lay(first.row.key, first.row.size);
      const down = new Set([...held].map((n) => keyFor(n)).filter((k) => !!k)), want = new Map<Key, { hex: string; heat: number; done: boolean }>();
      // A row keeps its train as it moves up from "next" to "now".
      for (const t of trains) if (t.row && !coming.some((c) => c.row === t.row)) t.row = undefined;
      coming.slice(0, 2).forEach((c) => { if (trains.some((t) => t.row === c.row)) return; const t = trains.find((x) => !x.row)!; if (!t) return; t.row = c.row; t.hit = t.first = -1; t.cue = cueOf(o.skill, c.row.key, c.row.size, c.row.action); write3(t.sign, signOf(c.row.action, t.cue)); t.cubes.forEach((q, i) => { const note = t.cue!.hand[i]; if (note !== undefined) write3(q.label, letterOf(nameOf(note, c.row.key, c.row.size), true)); }); });
      for (const t of trains) {
        const c = coming.find((x) => x.row === t.row), on = !!c && ready; show(t.sign, on);
        if (!c || !on || !t.cue) { t.cubes.forEach((q) => { show(q.e, false); show(q.beam.entity, false); }); continue; }
        const isNow = c === first, { action } = c.row, hex = ASK[action], hop = LANE_OF[action] === undefined, gap = hop ? Math.round(runner.x / o.lane) * o.lane : LANE_OF[action]! * o.lane, due = -c.z / speed - LEAD[action], hand = t.cue.hand, n = hand.length;
        if (c.row.done && t.hit < 0) { t.hit = 0; t.cubes.forEach((q, i) => (t.from[i] = [q.x, q.y, q.z])); } else if (!c.row.done && t.hit >= 0) t.hit = -1;
        if (t.hit >= 0) { t.hit += dt; if (t.hit >= 0.07 && t.hit - dt < 0.07) { // the notes reach the runner: it bursts, the road flares and the camera punches in
          sparks.burst(o.x + runner.x, 1.2 + runner.y, 0.2, DONE, 26, 8); sparks.burst(o.x + runner.x, 1.4 + runner.y, 0.2, hex, 12, 6); state.kick = 1; state.flash = 1; state.wave = 0; state.tint = hex; state.x = o.x + runner.x; bang.sparks(o.x + runner.x, 1.2 + runner.y, 0.2, hex, 34, 1); bang.sparks(o.x + runner.x, 0.9 + runner.y, 0.2, DONE, 14, 0.8);
          const r = rings.sort((a, b) => b.t - a.t)[0]; r.t = 0; r.e.setLocalPosition(runner.x, 0.09, 0); } }
        const heat = isNow ? smooth(1 - Math.abs(due) / 0.45) : 0, late = due < 0, beat = late && isNow ? 0.5 + 0.5 * Math.sin(state.t * 22) : 0;
        let mx = 0, top = 0, zz = 0;
        // Where each note is across the road: from the gap, side by side, to its own key, and never overlapping on the way.
        const places = hand.map((note, i) => { const key = keyFor(note), mine = due + (o.skill === 1 ? (1 - i) * -APART : 0), z = Math.min(KEYS_Z - 0.35, KEYS_Z - 0.35 - mine * speed), far = Math.max(1, (9 - z) / FOLD), w = key ? Math.min(1.25, key.w * (key.black ? 1.5 : 0.94)) : 1, kx = key?.x ?? 0; return { x: kx + (gap + (i - (n - 1) / 2) * w * 1.06 * far - kx) * smooth((-z - 13) / 22), wide: w * far }; });
        if (o.skill !== 1) { const mid = places.reduce((a, q) => a + q.x, 0) / n, order = [...places].sort((a, b) => a.x - b.x); for (let i = 1; i < n; i++) order[i].x = Math.max(order[i].x, order[i - 1].x + (order[i].wide + order[i - 1].wide) * 0.54); const off = due < 0.35 ? 0 : order.reduce((a, q) => a + q.x, 0) / n - mid; for (const q of order) q.x -= off; }
        t.cubes.forEach((q, i) => {
          const key = hand[i] === undefined ? undefined : keyFor(hand[i]); show(q.beam.entity, !!key && isNow);
          if (!key) { show(q.e, false); return; }
          const wait = o.skill === 1 ? (1 - i) * -APART : 0, mine = due + wait, pressed = down.has(key); // the first of a pair lands first
          if (o.skill === 1 && isNow && pressed && i === 0) t.first = state.t;
          const good = t.hit >= 0 || (isNow && pressed && mine < 2) || (o.skill === 1 && i === 0 && t.first >= 0 && state.t - t.first < 2);
          if (isNow) want.set(key, { hex, heat: smooth(1 - Math.abs(mine) / 0.45), done: t.hit >= 0 });
          const z = Math.min(KEYS_Z - 0.35, KEYS_Z - 0.35 - mine * speed), far = Math.max(1, (9 - z) / FOLD), w = Math.min(1.25, key.w * (key.black ? 1.5 : 0.94)), h = Math.max(w, Math.min(1.05, w * 1.35));
          const x = places[i].x, y = 0.1 + (h / 2) * far + smooth((z + 5) / 5) * KEYS_Y * 1.1 + (mine < 0 && isNow ? Math.abs(Math.sin(state.t * 9)) * 0.14 : 0);
          if (t.hit >= 0) { // played: the notes break, there and then, and the runner goes
            if (t.hit === dt) { const f = t.from[i], big = Math.min(1.5, Math.max(1, (9 - f[2]) / FOLD)); bang.shatter(o.x + f[0], f[1], f[2], hex, 9, w * 0.62 * big, 0.9); bang.sparks(o.x + f[0], f[1], f[2], hex, 12, 0.9); }
            show(q.e, false);
          } else { show(q.e, mine > -2.5); Object.assign(q, { x, y, z }); q.e.setLocalPosition(x, y, z); const s = far * (1 + heat * 0.1); q.e.setLocalScale(w * s, h * s, 0.45 * s); }
          const look = good ? noteDone : asks[hex]; if (looks(q.body).material !== look) looks(q.body).material = look;
          q.label.setLocalScale(Math.min(0.98, (h / w) * 0.98), Math.min(0.98, w / h), 1);
          mx += (t.hit >= 0 ? gap : x) / n; top = Math.max(top, y + (h / 2) * far); zz += z / n;
          // The ribbon: from the key, under the cube, to the gap in the obstacle.
          if (isNow) {
            const p = q.beam.positions, end = Math.min(-1, c.z + 0.6), begin = KEYS_Z - 0.3, bw = Math.min(0.55, key.w * 0.5);
            for (let k = 0; k < 22; k++) { const u = k / 21, bz = begin + (end - begin) * u, sp = smooth((-bz - 13) / 22), reach = smooth((bz - end) / -12 + 1), bx = key.x + (gap + (i - (n - 1) / 2) * 0.34 - key.x) * Math.max(sp, smooth(1 - (bz - end) / 14)), thick = bw * (1 + Math.max(0, -bz) / 40) * (1 - reach * 0.0); p.set([bx - thick, 0.07 + (u < 0.06 ? KEYS_Y * (1 - u / 0.06) : 0), bz, bx + thick, 0.07 + (u < 0.06 ? KEYS_Y * (1 - u / 0.06) : 0), bz], k * 6); }
            q.beam.commit(); q.look.setParameter('uTint', rgb3(good ? DONE : hex)); q.look.setParameter('uPower', t.hit >= 0 ? 1 : 0.45 + heat * 0.5); q.look.setParameter('uFlow', state.t * (t.hit >= 0 ? 4 : 1.2));
          }
        });
        // The sign rides above the cubes, over the runner's head by the time it is near; played, it springs up green and is gone.
        // One sign at a time: the next shows once this one is played.
        const far = Math.max(1, (9 - zz) / (FOLD * 0.8)), near = smooth((zz + 16) / 12), gone = clamp((t.hit - 0.25) / 0.2), size = (isNow ? 1 : 0.72) * far * (1 + beat * 0.07 + (t.hit >= 0 ? Math.sin(clamp(t.hit / 0.25) * Math.PI) * 0.35 : 0)) * (1 - gone);
        show(t.sign, size > 0.01 && due > -2.5 && (isNow || !!first?.row.done)); t.sign.setLocalScale(2.45 * size, 1 * size, 1); t.sign.setLocalPosition(Math.max(-0.5, Math.min(0.5, mx)), top + 0.62 * size * (1 - near) + near * Math.max(0.62, 3.25 - top), zz + (zz > -1 ? -1 - zz : 0) + 0.4);
        const m = looks(t.sign).material as ShaderMaterial; m.setParameter('uMix', 0); m.setParameter('uAlpha', isNow ? 1 : 0.8);
      }
      // The lane to be in is washed in the cue's colour, then green.
      const lane = first && LANE_OF[first.row.action]; state.lit += ((first && lane !== undefined && ready ? 1 : 0) - state.lit) * Math.min(1, dt * 9);
      if (first && lane !== undefined) { glassLook.setParameter('uOpen', lane); glassLook.setParameter('uTint', rgb3(first.row.done ? DONE : ASK[first.row.action])); }
      state.kick = Math.max(0, state.kick - dt * 5); state.flash = Math.max(0, state.flash - dt * 3);
      glassLook.setParameter('uLit', state.lit * (first?.row.done ? 1.5 : 1) + state.flash * 0.8); glassLook.setParameter('uEdge', edgeAt(Math.max(state.flash, pulse * 0.3)));
      for (const q of pillars) { q.t += dt; if (show(q.e, q.t < 0.5)) { const k = q.t / 0.5, long = 1 + Math.sqrt(k) * 18, tail = k * k * 14; q.e.setLocalScale(q.w * (1 - k * 0.4), 0.03, long - tail); q.e.setLocalPosition(q.e.getLocalPosition().x, 0.075, KEYS_Z - 0.6 - tail - (long - tail) / 2); fade(q.e, 1 - k * k); } }
      for (const k of keys) {
        const w = want.get(k), on = down.has(k); k.down += ((on ? 1 : 0) - k.down) * Math.min(1, dt * 30); k.flash = Math.max(0, k.flash - dt * 4);
        const look = on ? (w || k.flash > 0 ? ink.done : ink.wrong) : w && !w.done ? (w.heat > 0.55 && Math.sin(state.t * 26) > 0 ? ink.hot : keyAsks[w.hex]) : k.black ? ink.black : ink.white;
        if (k.look.material !== look) { k.look.material = look; (looks(k.label).material as ShaderMaterial).setParameter('uMix', 0); }
        const name = look === ink.black; if ((k as Key & { dark?: boolean }).dark !== !name) { (k as Key & { dark?: boolean }).dark = !name; write3(k.label, letterOf(nameOf(k.note, first?.row.key ?? o.key, 0), !name)); }
        k.e.setLocalEulerAngles(k.down * 5, 0, 0);
      }
      sparks.update(dt); bang.update(dt, speed);
      state.wave += dt; wave(state.x, 0, state.wave * 58, Math.max(0, 1 - state.wave / 1.1) * 2.2, state.tint); // up the street and over the houses
      for (const r of rings) { r.t += dt; if (show(r.e, r.t < 0.45)) { const s = 0.6 + r.t * 9; r.e.setLocalScale(s, s, 1); fade(r.e, 1 - r.t / 0.45); } }
    },
    // A beaten obstacle is knocked out of the way: carts to either side, a hurdle kicked on up the road, a barrier thrown over.
    knock(kind: 'barrels' | 'beam' | 'crates', parts: Entity[], x: number, z: number, hex: string) {
      for (const e of parts) {
        const at = e.getPosition().clone(), side = kind === 'crates' ? Math.sign(at.x - x) || 1 : Math.random() < 0.5 ? -1 : 1, inward = side * x < 0;
        bang.knock(e, kind === 'crates' ? side * (inward ? 4.5 : 9) : side * 1.5, kind === 'crates' ? (inward ? 11 : 8) : kind === 'beam' ? 10 : 8.5, kind === 'crates' ? -7 : -15);
        if (kind === 'crates') { // planks off the body, strips of awning, and the fruit
          bang.shatter(at.x - side * 0.6, 1.0, z, hex, 5, 0.6, 1, 1); bang.shatter(at.x - side * 0.4, 2.8, z, '#f8fafc', 2, 0.7, 0.8, 2); bang.shatter(at.x - side * 0.4, 2.8, z, '#ef4444', 2, 0.7, 0.8, 2);
          for (const f of ['#ef4444', '#f97316', '#facc15', '#84cc16']) bang.shatter(at.x - side * 0.5, 1.8, z, f, 2, 0.34, 1); bang.sparks(at.x - side * 0.7, 1.2, z + 1, '#ffd9a0', 12); }
        else { for (const k of [-1, 0, 1]) bang.shatter(x + k * 1.5, kind === 'beam' ? 2.4 : 0.6, z, k ? '#f8fafc' : hex, 4, 0.5, 0.9, 1); bang.sparks(x, kind === 'beam' ? 2.4 : 0.6, z, '#ffd9a0', 20); }
      }
    },
    // What the runner with the body should do next (undefined: nothing near), and whether they are doing it.
    coach(action: Action | undefined, x: number, up: number, near: number, right: boolean) {
      if (!show(coach, !!action)) { coached = ''; return; }
      const id = `${action} ${right}`; if (id !== coached) write3(coach, words.get((coached = id))!);
      const k = 1.15 + 0.12 * near * Math.sin(state.t * 10.5); coach.setLocalScale(2.45 * k, k, 1); coach.setLocalPosition(x - o.x, 3.15 + up, 0);
    },
    // A cue was played right: keys flash and sparks fly from them, and a ring spreads from under the runner.
    hit(row: Row, x: number, grade = 'Good!') {
      const t = trains.find((q) => q.row === row); if (t) write3(t.sign, grades.get(grade) ?? grades.get('Good!')!);
      const cue = cueOf(o.skill, row.key, row.size, row.action);
      for (const note of cue.hand) { const k = keyFor(note); if (k) { k.flash = 1; sparks.burst(o.x + k.x, KEYS_Y + 0.5, KEYS_Z, DONE, 10, 6); const q = pillars.sort((a, b) => b.t - a.t)[0]; q.t = 0; q.w = Math.min(0.9, k.w * 0.55); q.e.setLocalPosition(k.x, 0.075, KEYS_Z); } }
      const r = rings.sort((a, b) => b.t - a.t)[0]; r.t = 0; r.e.setLocalPosition(x, 0.09, 0);
    },
    // How hard the camera should punch in right now (1 the moment the notes reach the runner, then 0).
    kick: () => state.kick,
  };
}
const tints = new Map<string, Float32Array>(), rgb3 = (hex: string) => tints.get(hex) ?? (tints.set(hex, rgb(hex)), tints.get(hex)!);
