// What a right note does to the world in Chord Duel: the notes break into big lit chunks, white-hot streaks fly, a wave of
// light rolls up the street (see `wave` in engine.ts), and whatever stood in the way is knocked flying.
// Chunks and streaks are one draw call each, however many hits land at once; nothing is allocated mid-round.
import { BLEND_ADDITIVEALPHA, BUFFER_DYNAMIC, CULLFACE_NONE, Entity, MeshInstance, SEMANTIC_ATTR12, SEMANTIC_ATTR13, SEMANTIC_ATTR14, SEMANTIC_NORMAL, SEMANTIC_POSITION, ShaderMaterial, TYPE_FLOAT32, VertexBuffer, VertexFormat, type GraphNode, type Mesh } from 'playcanvas';
import { BENT, app, color, own, shapes } from './engine.ts';

const linear = (hex: string) => { const c = color(hex); return [c.r ** 2.2, c.g ** 2.2, c.b ** 2.2]; };
function many(parent: GraphNode, mesh: Mesh, count: number, material: ShaderMaterial) {
  const device = app.graphicsDevice, at = (semantic: string) => ({ semantic, components: 4, type: TYPE_FLOAT32 }), data = new Float32Array(count * 12);
  const buffer = own(new VertexBuffer(device, new VertexFormat(device, [at(SEMANTIC_ATTR12), at(SEMANTIC_ATTR13), at(SEMANTIC_ATTR14)]), count, { usage: BUFFER_DYNAMIC, data: data.buffer as ArrayBuffer }));
  const mi = new MeshInstance(mesh, own(material)), e = new Entity(); mi.setInstancing(buffer);
  e.addComponent('render', { meshInstances: [mi], castShadows: false, receiveShadows: false }); parent.addChild(e);
  return { data, commit: () => buffer.setData(data.buffer as ArrayBuffer) };
}
// A block that tumbles: lit from above, its edges glowing hot and cooling as it ages.
const chunkLook = () => {
  const m = new ShaderMaterial({ uniqueName: 'romp-chunk', attributes: { vertex_position: SEMANTIC_POSITION, vertex_normal: SEMANTIC_NORMAL, aPlace: SEMANTIC_ATTR12, aTurn: SEMANTIC_ATTR13, aColor: SEMANTIC_ATTR14 },
    vertexGLSL: `attribute vec3 vertex_position; attribute vec3 vertex_normal; attribute vec4 aPlace; attribute vec4 aTurn; attribute vec4 aColor; uniform mat4 matrix_viewProjection; varying vec3 vN; varying vec3 vAt; varying vec4 vColor; ${BENT}
      vec3 turned(vec3 v) { float c = cos(aTurn.w), s = sin(aTurn.w); return v * c + cross(aTurn.xyz, v) * s + aTurn.xyz * dot(aTurn.xyz, v) * (1.0 - c); }
      void main(void) { vN = turned(vertex_normal); vAt = vertex_position * 2.0; vColor = aColor; float kind = floor(aColor.w * 0.5); vColor.a = aColor.w - kind * 2.0; vec3 form = kind < 0.5 ? vec3(1.0) : kind < 1.5 ? vec3(2.3, 0.22, 0.5) : vec3(1.5, 0.12, 1.2); // a block, a plank, a sheet
        gl_Position = matrix_viewProjection * vec4(bent(turned(vertex_position * form) * aPlace.w + aPlace.xyz), 1.0); }`,
    fragmentGLSL: `#include "gammaPS"
      varying vec3 vN; varying vec3 vAt; varying vec4 vColor;
      void main(void) { vec3 a = abs(vAt); float mid = a.x + a.y + a.z - max(a.x, max(a.y, a.z)) - min(a.x, min(a.y, a.z)), rim = smoothstep(0.66, 0.9, mid), light = 0.45 + 0.65 * max(0.0, dot(normalize(vN), normalize(vec3(-0.3, 0.85, 0.5))));
        gl_FragColor = vec4(gammaCorrectOutput(mix(vColor.rgb * light, vColor.rgb * 1.6 + vec3(0.75), rim * vColor.a)), 1.0); }` });
  m.update(); return m;
};
// A streak of light lying along the way it flies, turned to face the camera: hot in the middle, its own colour at the edge.
const streakLook = () => {
  const m = new ShaderMaterial({ uniqueName: 'romp-streak', attributes: { vertex_position: SEMANTIC_POSITION, aPlace: SEMANTIC_ATTR12, aFly: SEMANTIC_ATTR13, aColor: SEMANTIC_ATTR14 },
    vertexGLSL: `attribute vec3 vertex_position; attribute vec4 aPlace; attribute vec4 aFly; attribute vec4 aColor; uniform mat4 matrix_viewProjection; uniform vec3 view_position; varying vec2 vAt; varying vec4 vColor; ${BENT}
      void main(void) { vAt = vertex_position.xy; vColor = aColor; vec3 along = normalize(aFly.xyz + vec3(1e-4)), side = normalize(cross(along, view_position - aPlace.xyz) + vec3(1e-4)); gl_Position = matrix_viewProjection * vec4(bent(aPlace.xyz + along * vertex_position.y * aFly.w * 0.5 + side * vertex_position.x * aPlace.w), 1.0); }`,
    fragmentGLSL: `#include "gammaPS"
      varying vec2 vAt; varying vec4 vColor;
      void main(void) { float x = 1.0 - abs(vAt.x), y = smoothstep(-1.0, 0.8, vAt.y) * smoothstep(1.0, 0.8, vAt.y); gl_FragColor = vec4(gammaCorrectOutput(vColor.rgb + vec3(0.9) * pow(x, 4.0)), x * x * y * vColor.a); }` });
  m.blendType = BLEND_ADDITIVEALPHA; m.depthWrite = false; m.cull = CULLFACE_NONE; m.update(); return m;
};

const CHUNKS = 150, STREAKS = 170;
type Loose = { e: Entity; t: number; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number };
export function impacts(parent: GraphNode) {
  const chunks = many(parent, shapes.box(1, 1, 1), CHUNKS, chunkLook()), streaks = many(parent, shapes.quad(2, 2), STREAKS, streakLook());
  const C = Array.from({ length: CHUNKS }, () => ({ life: 0, age: 0, kind: 0, s: 0, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, turn: 0, spin: 0 })), S = Array.from({ length: STREAKS }, () => ({ life: 0, full: 1, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0 }));
  let c = 0, s = 0; const loose: Loose[] = [], r = (a: number, b: number) => a + Math.random() * (b - a);
  return {
    // Broken blocks: up and out, tumbling, bouncing once or twice on the road, carried back past the camera by the running.
    shatter(x: number, y: number, z: number, hex: string, count: number, size: number, power = 1, kind = 0) { // kind: 0 blocks, 1 planks, 2 sheets
      const rgb = linear(hex);
      for (let k = 0; k < count; k++) {
        const i = (c = (c + 1) % CHUNKS), o = i * 12, a = Math.random() * Math.PI * 2, ax = r(-1, 1), ay = r(-1, 1), az = r(-1, 1), l = Math.hypot(ax, ay, az) || 1;
        Object.assign(C[i], { life: r(0.8, 1.25), age: 0, kind, s: size * r(0.45, 1), x: x + r(-0.5, 0.5) * size, y: y + r(-0.4, 0.6) * size, z, vx: Math.cos(a) * r(1.5, 5.5) * power, vy: r(3.5, 9) * power, vz: r(-22, -9), turn: r(0, 6), spin: r(6, 16) });
        chunks.data.set([ax / l, ay / l, az / l], o + 4); chunks.data.set(rgb, o + 8);
      }
    },
    sparks(x: number, y: number, z: number, hex: string, count: number, power = 1) {
      const rgb = linear(hex);
      for (let k = 0; k < count; k++) {
        const i = (s = (s + 1) % STREAKS), a = Math.random() * Math.PI * 2, v = r(5, 17) * power, full = r(0.28, 0.6);
        Object.assign(S[i], { life: full, full, x, y, z, vx: Math.cos(a) * v, vy: Math.abs(Math.sin(a)) * v * 0.9 + 1.5, vz: r(-9, 5) }); streaks.data.set(rgb, i * 12 + 8);
      }
    },
    // Something solid sent flying. `e` is taken over: it tumbles away, shrinks to nothing and is destroyed.
    knock(e: Entity, vx: number, vy: number, vz: number) { const at = e.getPosition().clone(); e.reparent(parent); e.setLocalPosition(at); loose.push({ e, t: 0, vx, vy, vz, rx: r(-320, -160), ry: r(-160, 160), rz: -Math.sign(vx) * r(160, 320) }); },
    update(dt: number, speed: number) {
      C.forEach((q, i) => {
        const o = i * 12; if (q.life > 0) { q.life -= dt; q.age += dt; q.vy -= 22 * dt; q.vz += (speed - q.vz) * Math.min(1, dt * 2.2); q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.turn += q.spin * dt; if (q.y < q.s * 0.4 && q.vy < 0) { q.y = q.s * 0.4; q.vy *= -0.45; q.vx *= 0.7; q.spin *= 0.6; } }
        chunks.data[o] = q.x; chunks.data[o + 1] = q.y; chunks.data[o + 2] = q.z; chunks.data[o + 3] = q.s * Math.max(0, Math.min(1, q.life * 4)); chunks.data[o + 7] = q.turn; chunks.data[o + 11] = q.kind * 2 + Math.max(q.kind ? 0.05 : 0.25, (q.kind ? 0.5 : 1) - q.age);
      });
      S.forEach((q, i) => {
        const o = i * 12, d = streaks.data; if (q.life > 0) { q.life -= dt; q.vy -= 14 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; }
        const k = Math.max(0, q.life / q.full); d[o] = q.x; d[o + 1] = q.y; d[o + 2] = q.z; d[o + 3] = 0.05 * Math.min(1, k * 3); d[o + 4] = q.vx; d[o + 5] = q.vy; d[o + 6] = q.vz; d[o + 7] = k ? Math.hypot(q.vx, q.vy, q.vz) * 0.085 : 0; d[o + 11] = Math.min(1, k * 2);
      });
      chunks.commit(); streaks.commit();
      for (let i = loose.length - 1; i >= 0; i--) {
        const q = loose[i], p = q.e.getLocalPosition(), k = Math.min(1, (1.05 - (q.t += dt)) * 4); if (k <= 0) { q.e.destroy(); loose.splice(i, 1); continue; }
        q.vy -= 17 * dt; q.e.setLocalPosition(p.x + q.vx * dt, p.y + q.vy * dt, p.z + q.vz * dt); q.e.rotate(q.rx * dt, q.ry * dt, q.rz * dt); q.e.setLocalScale(k, k, k);
      }
    },
  };
}
