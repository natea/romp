// The world behind the menus: the games' own runners, road, fruit and a giant piano, live. Built once, kept for the whole
// session, and switched off whenever a game has the canvas. One camera fills the screen; three more look through windows:
// any element with data-view="jump" (say) shows that little scene exactly where the element is, frame by frame,
// so the DOM lays the cards out and moves them, and the picture inside is always alive. Nothing here touches React.
import {
  CameraFrame, Color, Entity, Mesh, MeshInstance, ShaderMaterial, StandardMaterial, Texture, Vec3, Vec4, ADDRESS_REPEAT, BLEND_ADDITIVEALPHA, BLEND_NORMAL, CULLFACE_NONE, FILTER_LINEAR, FILTER_LINEAR_MIPMAP_LINEAR,
  GAMMA_SRGB, PIXELFORMAT_RGBA8, SEMANTIC_POSITION, SHADOW_PCF3_32F, TONEMAP_LINEAR,
  type AnimTrack, type Asset, type ContainerResource,
} from 'playcanvas';
import { app, boundsOf, clippable, instantiate, keep, mount, setClip, shapes, unmount } from './engine.ts';
import { bursts as makeBursts } from './kit.ts';
import { PLAYER_COLORS, effects, pace } from './pace.ts';

export type Shot = 'title' | 'sky' | 'podium' | 'swap';
export type Mood = { shot: Shot; winner?: number; two?: boolean; cheer?: boolean }; // winner: 0, 1, or -1 for a draw or a team
const CAST = [...PLAYER_COLORS, '#ff8a3d'];
const device = app.graphicsDevice, A = '/assets/kit/', N = '/assets/nature/', F = '/assets/food/';
const lin = (hex: string) => { const c = new Color().fromString(hex); return [c.r, c.g, c.b].map((s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)); };
const ease = (k: number) => k * k * (3 - 2 * k), clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// ---- materials and small builders ---------------------------------------------------------------------------------------
const paint = (hex: string, glow = 0, gloss = 0.35) => {
  const m = new StandardMaterial();
  m.useMetalness = false; m.useSkybox = false; m.useFog = false; m.diffuse = new Color().fromString(hex); m.specular = new Color(0.12, 0.12, 0.14); m.gloss = gloss;
  if (glow) { m.emissive = new Color().fromString(hex); m.emissiveIntensity = glow; }
  m.update();
  return m;
};
const printed = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new Texture(device, { width: w, height: h, format: PIXELFORMAT_RGBA8, mipmaps: true, minFilter: FILTER_LINEAR_MIPMAP_LINEAR, magFilter: FILTER_LINEAR, addressU: ADDRESS_REPEAT, addressV: ADDRESS_REPEAT, anisotropy: 8 });
  t.setSource(c);
  const m = paint('#ffffff'); m.diffuseMap = t; m.specular = new Color(0, 0, 0); m.useFog = true; m.update();
  return m;
};
const sheet = (w: number, d: number, across: number, along: number) => { // a floor whose picture repeats, so it can scroll
  const m = new Mesh(device);
  m.setPositions([-w / 2, 0, d / 2, w / 2, 0, d / 2, w / 2, 0, -d / 2, -w / 2, 0, -d / 2]); m.setNormals([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  m.setUvs(0, [0, 0, w / across, 0, w / across, d / along, 0, d / along]); m.setIndices([0, 1, 2, 0, 2, 3]); m.update();
  return m;
};
const solid = (e: Entity, casts = true, catches = true) => { for (const r of e.findComponents('render') as unknown as { castShadows: boolean; receiveShadows: boolean }[]) { r.castShadows = casts; r.receiveShadows = catches; } return e; };
const put = (parent: Entity, mesh: Mesh, look: StandardMaterial | ShaderMaterial, x = 0, y = 0, z = 0, casts = true) => {
  const e = new Entity(); e.addComponent('render', { meshInstances: [new MeshInstance(mesh, look)], castShadows: casts, receiveShadows: true }); e.setLocalPosition(x, y, z); parent.addChild(e); return e;
};
async function model(url: string, size: number, floor = false) {
  const { entity } = await instantiate(url), box = boundsOf(entity), k = size / Math.max(box.halfExtents.x, box.halfExtents.y, box.halfExtents.z) / 2, root = new Entity(), mid = new Entity();
  mid.setLocalPosition(-box.center.x * k, floor ? -(box.center.y - box.halfExtents.y) * k : -box.center.y * k, -box.center.z * k); mid.setLocalScale(k, k, k);
  mid.addChild(entity); root.addChild(mid);
  return solid(root);
}
const copy = (parent: Entity, of: Entity, x = 0, y = 0, z = 0, turn = 0, k = 1) => { const e = of.clone() as Entity; e.setLocalPosition(x, y, z); e.setLocalEulerAngles(0, turn, 0); e.setLocalScale(k, k, k); parent.addChild(e); return e; };

// Colour behind everything: two tones, light spilling from one point, and slow broad rays.
function wash(camera: Entity, top: string, low: string, ray: string, at: [number, number], rays: number) {
  const m = new ShaderMaterial({
    uniqueName: 'romp-wash', attributes: { vertex_position: SEMANTIC_POSITION },
    vertexGLSL: `attribute vec3 vertex_position; uniform mat4 matrix_model; uniform mat4 matrix_viewProjection; varying vec2 vUv;
      void main(void) { vUv = vertex_position.xy + 0.5; gl_Position = matrix_viewProjection * matrix_model * vec4(vertex_position, 1.0); }`,
    fragmentGLSL: `#include "gammaPS"
      varying vec2 vUv; uniform vec3 uTop; uniform vec3 uLow; uniform vec3 uRay; uniform vec4 uAt; uniform float uTime;
      void main(void) { vec2 p = (vUv - uAt.xy) * vec2(uAt.w, 1.0); float d = length(p), a = atan(p.y, p.x);
        vec3 c = mix(uLow, uTop, smoothstep(0.1, 0.95, vUv.y));
        float r = smoothstep(-0.12, 0.12, sin(a * 9.0 + uTime * 0.12)) * uAt.z * smoothstep(0.02, 0.35, d);
        c = mix(c, uRay, clamp(r * 0.55 + 0.75 * exp(-d * 3.2), 0.0, 1.0));
        gl_FragColor = vec4(gammaCorrectOutput(c), 1.0); }`,
  });
  m.depthWrite = false; m.cull = CULLFACE_NONE;
  const tones = (t: string, l: string, r: string) => { m.setParameter('uTop', lin(t)); m.setParameter('uLow', lin(l)); m.setParameter('uRay', lin(r)); };
  tones(top, low, ray); m.setParameter('uAt', [at[0], at[1], rays, 1.6]); m.setParameter('uTime', 0); m.update();
  const quad = put(camera, keep(() => shapes.quad(1, 1)), m, 0, 0, -90, false); quad.render!.receiveShadows = false;
  return { tones, tick(t: number, fov: number, aspect: number) { const h = 2 * 92 * Math.tan((fov * Math.PI) / 360); quad.setLocalScale(h * aspect * 1.05, h * 1.05, 1); m.setParameter('uTime', t); m.setParameter('uAt', [at[0], at[1], rays, aspect]); } };
}

// ---- the cast ----------------------------------------------------------------------------------------------------------
type Clip = 'Running' | 'Jump' | 'Sitting' | 'Dance' | 'Wave' | 'ThumbsUp' | 'Yes' | 'Idle' | 'Punch' | 'Standing';
const ONCE: Clip[] = ['Jump', 'Sitting', 'Wave', 'ThumbsUp', 'Yes', 'Punch', 'Standing'];
// The runners are the game's own two kids (the same models the Run game uses); the piano player is the robot.
const KIDS = ['/assets/people/character-female-c.glb', '/assets/people/character-male-a.glb'];
const KID: Record<Clip, string> = { Running: 'sprint', Jump: 'jump', Sitting: 'crouch', Dance: 'emote-yes', Wave: 'interact-right', ThumbsUp: 'emote-yes', Yes: 'emote-yes', Idle: 'idle', Punch: 'attack-melee-right', Standing: 'idle' };
// The kit's kids have closed-eye arcs and a dot for a mouth: fine in a game seen from behind, blank on a poster.
// So in the menus each wears a face that reads across a room: big open eyes with a catch-light, raised brows, an open
// grin with teeth, rosy cheeks. Parented to the head bone, so it nods and bobs with every stride. (Head-local units.)
const FACES = [{ y: 0.192, z: 0.215, apart: 0.1, mouth: 0.104, eye: 1, cheeks: 0.045, specs: false }, { y: 0.18, z: 0.178, apart: 0.098, mouth: 0.095, eye: 1.08, cheeks: 0.07, specs: true }];
const disc = keep(() => shapes.cylinder(1, 1, 28)), bar = keep(() => shapes.box(1, 1, 1)), rim = keep(() => shapes.ring(0.82, 1, 28));
const grin = new Mesh(device); { const p = [0, 0, 0], idx: number[] = []; for (let k = 0; k <= 16; k++) { const a = Math.PI + (k / 16) * Math.PI; p.push(Math.cos(a), Math.sin(a) * 0.9, 0); if (k) idx.push(0, k, k + 1); } grin.setPositions(p); grin.setNormals(p.map((_, i) => (i % 3 === 2 ? 1 : 0))); grin.setIndices(idx); grin.update(); }
const faceLooks = { white: paint('#ffffff', 0.35, 0.6), ink: paint('#1b1145', 0, 0.9), spark: paint('#ffffff', 1.2, 0), lips: paint('#5a1236', 0.05, 0.6), tongue: paint('#ff6f91', 0.2, 0.5), blush: paint('#ff6f9a', 0.3, 0.2), brow: paint('#2a1a3a', 0, 0.4) };
function face(entity: Entity, f: (typeof FACES)[number]) {
  const head = entity.findByName('head') as Entity, root = new Entity('face'); head.addChild(root); root.setLocalPosition(0, 0, f.z);
  const flat = (mesh: Mesh, look: StandardMaterial, x: number, y: number, z: number, sx: number, sy: number, turn = 0) => { // a disc stands up to face front; a bar is a thin slab
    const e = put(root, mesh, look, x, y, z, false); if (mesh === disc) { e.setLocalEulerAngles(90, 0, 0); e.setLocalScale(sx, 0.004, sy); } else { e.setLocalEulerAngles(0, 0, turn); e.setLocalScale(sx, sy, 0.006); } return e;
  };
  for (const side of [-1, 1]) {
    const x = side * f.apart;
    flat(disc, faceLooks.white, x, f.y, 0.002, 0.048 * f.eye, 0.054 * f.eye);
    flat(disc, faceLooks.ink, x + side * -0.006, f.y - 0.007, 0.006, 0.03 * f.eye, 0.034 * f.eye);
    flat(disc, faceLooks.spark, x + side * -0.006 + 0.011, f.y + 0.007, 0.01, 0.011, 0.011);
    flat(bar, faceLooks.brow, x, f.y + 0.072, 0.004, 0.066, 0.015, side * -14);
    if (f.specs) { const frame = put(root, rim, faceLooks.ink, x, f.y, 0.011, false); frame.setLocalScale(0.062, 0.066, 1); } // his round glasses, drawn crisp over the kit's grey lenses
    flat(disc, faceLooks.blush, side * (f.apart + f.cheeks), f.mouth + 0.018, 0.003, 0.028, 0.018);
  }
  const mouth = put(root, grin, faceLooks.lips, 0, f.mouth + 0.02, 0.006, false); mouth.setLocalScale(0.062, 0.062, 1);
  flat(bar, faceLooks.white, 0, f.mouth + 0.012, 0.008, 0.09, 0.016);
  flat(disc, faceLooks.tongue, 0, f.mouth - 0.022, 0.009, 0.03, 0.016);
}
const contact = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64); r.addColorStop(0, '#666'); r.addColorStop(0.5, '#2e2e2e'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new Texture(device, { width: 64, height: 64, format: PIXELFORMAT_RGBA8, mipmaps: false, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR }); t.setSource(c);
  const m = new StandardMaterial(); m.useLighting = false; m.useSkybox = false; m.diffuse = new Color(0, 0, 0); m.emissive = new Color().fromString('#3b1f6e'); m.opacityMap = t; m.opacityMapChannel = 'r'; m.blendType = BLEND_NORMAL; m.depthWrite = false; m.update(); return m;
})();
const blobMesh = new Mesh(device); blobMesh.setPositions([-0.75, -0.75, 0, 0.75, -0.75, 0, 0.75, 0.75, 0, -0.75, 0.75, 0]); blobMesh.setNormals([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]); blobMesh.setUvs(0, [0, 0, 1, 0, 1, 1, 0, 1]); blobMesh.setIndices([0, 1, 2, 0, 2, 3]); blobMesh.update();
async function actor(parent: Entity, hex: string, kid?: number) {
  const { entity, asset } = await instantiate(kid === undefined ? '/assets/robot.glb' : KIDS[kid % KIDS.length]), root = new Entity(), k = (kid === undefined ? 2.1 : 2.0) / (boundsOf(entity).halfExtents.y * 2);
  entity.setLocalScale(k, k, k);
  const coats = new Map<StandardMaterial, StandardMaterial>();
  if (kid === undefined) for (const r of entity.findComponents('render') as unknown as { meshInstances: MeshInstance[] }[]) for (const mi of r.meshInstances) {
    const was = mi.material as StandardMaterial;
    if (!coats.has(was)) { const m = was.clone() as StandardMaterial; m.useMetalness = false; m.specular = new Color(0.3, 0.3, 0.35); m.gloss = 0.6; if (was.name === 'Main') m.diffuse = new Color().fromString(hex); if (was.name === 'Grey') m.diffuse = new Color(0.93, 0.94, 1); m.update(); coats.set(was, m); }
    mi.material = coats.get(was)!;
  }
  root.addChild(solid(entity)); parent.addChild(root);
  if (kid !== undefined) face(entity, FACES[kid % FACES.length]);
  entity.addComponent('anim', { activate: true });
  const anim = entity.anim!, tracks = (asset.resource as ContainerResource & { animations: Asset[] }).animations.map((a) => a.resource as AnimTrack);
  const clips: Clip[] = ['Running', 'Dance', 'Idle', ...ONCE];
  anim.loadStateGraph({ layers: [{ name: 'base', states: [{ name: 'START' }, ...clips.map((name) => ({ name, speed: 1, loop: !ONCE.includes(name) }))], transitions: [{ from: 'START', to: 'Running', time: 0, priority: 0 }] }], parameters: {} });
  for (const name of clips) anim.assignAnimation(name, tracks.find((t) => t.name === (kid === undefined ? name : KID[name]))!);
  if (kid !== undefined) {
    const blob = put(root, blobMesh, contact, 0, 0.03, 0, false); blob.setLocalEulerAngles(-90, 0, 0); // soft dark ground under the feet
    const ring = put(root, keep(() => shapes.ring(0.5, 0.72, 40)), paint(hex, 0.4), 0, 0.05, 0, false); ring.setLocalEulerAngles(-90, 0, 0);
  }
  let now: Clip = 'Running';
  return { root, act(clip: Clip, blend = 0.15, speed = 1) { anim.speed = speed; if (clip !== now) { anim.baseLayer?.transition(clip, blend); now = clip; } } };
}


type View = { root: Entity; camera: Entity; fov: number; tick: (t: number, dt: number) => void; back: ReturnType<typeof wash> };

// ---- build it all, once --------------------------------------------------------------------------------------------------
async function build() {
  const [tree, pine, oak, bush, flowerR, flowerY, flowerP, rock, barrel, crate, coin, , bomb, robotsReady] = await Promise.all([
    model(A + 'tree.glb', 4.6, true), model(A + 'tree-pine.glb', 5.6, true), model(N + 'tree_oak.glb', 8, true), model(N + 'plant_bushLarge.glb', 1.7, true),
    model(N + 'flower_redA.glb', 0.8, true), model(N + 'flower_yellowA.glb', 0.8, true), model(N + 'flower_purpleA.glb', 0.8, true), model(N + 'rock_largeA.glb', 1.5, true),
    model(A + 'barrel.glb', 1.2, true), model(A + 'crate-strong.glb', 1.5, true), model(A + 'coin-gold.glb', 0.85), model(A + 'star.glb', 1.2), model(A + 'bomb.glb', 2), instantiate('/assets/robot.glb'),
  ]);
  robotsReady.entity.destroy();
  const FRUIT: [string, number, string][] = [['watermelon', 2.5, '#ff5a76'], ['orange', 1.9, '#ffb14a'], ['pineapple', 2.8, '#ffe04d'], ['apple', 1.9, '#fff6c9'], ['strawberry', 1.7, '#ff9aa8'], ['lemon', 1.8, '#fff27a']];
  const fruit = await Promise.all(FRUIT.map(([name, size]) => model(`${F}${name}.glb`, size)));

  const world = new Entity('lobby'); world.enabled = false; app.root.addChild(world);
  const light = (x: number, y: number, z: number, hex: string, intensity: number, shadows: boolean) => {
    const e = new Entity(); e.addComponent('light', { type: 'directional', color: new Color().fromString(hex), intensity, castShadows: shadows, ...(shadows ? { shadowType: SHADOW_PCF3_32F, shadowResolution: 2048, shadowDistance: 34, shadowBias: 0.2, normalOffsetBias: 0.06, shadowIntensity: 0.75 } : {}) });
    e.setPosition(x, y, z); e.lookAt(0, 0, 0); e.rotateLocal(90, 0, 0); world.addChild(e);
  };
  // Key art lighting: a warm sun over the right shoulder, and two coloured lights from behind that draw a pink and a
  // cyan edge down every character and prop, so they stand off the background instead of sitting in it.
  light(5, 9, 7, '#ffe6c2', 1.55, true); light(-7, 3.5, -8, '#ff4fc3', 1.25, false); light(8, 3, -7, '#3fe0ff', 1.05, false);

  // The ground's pictures: mown grass with flecks, and the game's three lanes with a striped kerb.
  const GRASS = 12, ROAD = 6.4, TILE = 6.4;
  const grass = printed(512, 512, (g) => { g.fillStyle = '#6fce3f'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#62c136'; g.fillRect(0, 0, 512, 256); for (let i = 0; i < 260; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,160,.22)' : 'rgba(20,110,40,.2)'; g.beginPath(); g.ellipse(Math.random() * 512, Math.random() * 512, 3, 9, Math.random() - 0.5, 0, 7); g.fill(); } });
  const road = printed(512, 512, (g) => {
    g.fillStyle = '#5b5f86'; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 700; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(20,10,60,.08)'; g.fillRect(Math.random() * 512, Math.random() * 512, 5, 5); }
    for (const x of [0, 472]) for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? '#ff4d6d' : '#ffffff'; g.fillRect(x, k * 128, 40, 128); }
    g.fillStyle = '#ffffff'; for (const x of [178, 324]) g.fillRect(x, 60, 10, 250);
  });
  const grassMesh = sheet(150, 110, GRASS, GRASS), roadMesh = sheet(ROAD, 110, ROAD, TILE);
  const puffLook = paint('#ffffff', 0.35, 0), puffMesh = keep(() => shapes.sphere(1, 20));
  const cloud = (parent: Entity, x: number, y: number, z: number, k: number) => { const e = new Entity(); e.setLocalPosition(x, y, z); e.setLocalScale(k, k, k); parent.addChild(e); for (const [px, py, s] of [[0, 0, 1.5], [-1.6, -0.35, 1.05], [1.7, -0.3, 1.15], [0.7, 0.6, 1.05], [-3, -0.65, 0.6], [3.1, -0.6, 0.65]]) put(e, puffMesh, puffLook, px, py, 0, false).setLocalScale(s, s * 0.85, s * 0.7); return e; };

  // Each little scene stands far from the others, with its own camera.
  let spot = 0;
  const place = () => { const root = new Entity(); root.setLocalPosition(400 * spot++, 0, 0); world.addChild(root); return root; };
  const eye = (root: Entity, from: [number, number, number], to: [number, number, number], fov: number, priority: number) => {
    const e = new Entity(); e.addComponent('camera', { fov, nearClip: 0.1, farClip: 140, priority, gammaCorrection: GAMMA_SRGB, toneMapping: TONEMAP_LINEAR, clearColor: new Color(0.3, 0.7, 1, 1) });
    root.addChild(e); e.setLocalPosition(...from); e.lookAt(root.getPosition().clone().add(new Vec3(...to)));
    return e;
  };

  // A stretch of road that streams past a runner who runs towards us. `pass` moves everything that stands beside it.
  function route(root: Entity, thick: number, seed = 0) {
    put(root, grassMesh, grass, 0, 0, 0, false); put(root, roadMesh, road, 0, 0.02, 0, false);
    const R = (i: number) => { const s = Math.sin((i + seed) * 127.1) * 43758.5; return s - Math.floor(s); }, span = 74;
    const things = Array.from({ length: thick }, (_, i) => {
      const side = i % 2 ? 1 : -1, big = i % 3 === 0, of = big ? [tree, pine, oak, pine][Math.floor(R(i) * 4)] : [bush, flowerR, flowerY, flowerP, rock, flowerY, flowerR][Math.floor(R(i) * 7)];
      const x = side * (big ? 6.2 + R(i + 50) * 9 : 3.9 + R(i + 70) * 4.5), e = copy(root, of, x, 0, 0, R(i + 9) * 360, 0.85 + R(i + 30) * 0.4);
      return { e, x, z: -50 + ((i + R(i + 5) * 0.7) / thick) * span };
    });
    return (run: number) => { for (const th of things) { const z = ((((th.z - run + 50) % span) + span) % span) - 50; th.e.setLocalPosition(th.x, 0, z); } };
  }
  const slide = (run: number) => { grass.diffuseMapOffset.set(0, (-run / GRASS) % 1); road.diffuseMapOffset.set(0, (-run / TILE) % 1); grass.update(); road.update(); };
  const SPEED = 9;

  const burstsOf = (root: Entity) => keep(() => makeBursts(root));
  // ---- the big picture: three runners coming down the road ----
  const main = place(), camera = eye(main, [0, 2, 8], [0, 1.5, 0], 38, 0), back = wash(camera, '#3a1fc4', '#ff8ccf', '#ffe7a3', [0.62, 0.6], 0.5);
  const passMain = route(main, 84), clouds = [[-16, 15, -40, 2.1], [9, 19, -46, 2.8], [30, 13, -44, 2.2], [-38, 21, -50, 3], [50, 22, -52, 3], [-6, 29, -48, 2.4], [22, 32, -50, 2.6]].map(([x, y, z, k]) => ({ e: cloud(main, x, y, z, k), x, y, z }));
  const band = await Promise.all(CAST.map((hex, i) => actor(main, hex, i < 2 ? i : undefined))), titleCoins = Array.from({ length: 8 }, () => copy(main, coin));
  const AT = [[-1.55, 0.5], [0.15, -0.3], [-3.1, -2.6]];
  // A party along the road: bunting strung across it every few metres, streaming overhead as the kids run, and confetti
  // drifting down through the light. It fills the sky with colour and says how fast they are going.
  const flagMesh = new Mesh(device); flagMesh.setPositions([-0.34, 0, 0, 0.34, 0, 0, 0, -0.72, 0]); flagMesh.setNormals([0, 0, 1, 0, 0, 1, 0, 0, 1]); flagMesh.setIndices([0, 2, 1]); flagMesh.update();
  const flagLooks = ['#ff4f9a', '#ffd23d', '#3de1ff', '#7dff5a', '#ff8a3d', '#b36bff'].map((hex) => { const m = paint(hex, 0.45, 0.2); m.cull = CULLFACE_NONE; m.update(); return m; });
  const cord = keep(() => shapes.box(1, 0.08, 0.08)), cordLook = paint('#fff6e0', 0.3);
  const garlands = Array.from({ length: 5 }, (_, g) => {
    const e = new Entity(); main.addChild(e); const span = 13, sag = 0.9;
    for (let k = 0; k < 8; k++) { const u0 = k / 8 - 0.5, u1 = u0 + 1 / 8, y0 = 4.6 - sag * (1 - (2 * u0) ** 2), y1 = 4.6 - sag * (1 - (2 * u1) ** 2), c = put(e, cord, cordLook, ((u0 + u1) / 2) * span, (y0 + y1) / 2 + 0.02, 0, false); c.setLocalScale(Math.hypot(span / 8, y1 - y0), 1, 1); c.setLocalEulerAngles(0, 0, (Math.atan2(y1 - y0, span / 8) * 180) / Math.PI); } // the cord sags between its posts
    for (let k = 0; k < 17; k++) { const u = k / 16 - 0.5, f = put(e, flagMesh, flagLooks[(k + g) % 6], u * span, 4.6 - sag * (1 - (2 * u) ** 2), 0, false); f.setLocalEulerAngles(0, 0, (k % 2 ? 4 : -4)); }
    return e;
  });
  // Confetti is paper: lit, two-sided, tumbling, so each piece flashes as it turns to the light.
  const paper = keep(() => shapes.box(0.2, 0.12, 0.012)), drift = Array.from({ length: 56 }, (_, i) => ({ e: put(main, paper, flagLooks[i % 6], 0, 0, 0, false), x: (Math.random() - 0.5) * 12, y: Math.random() * 7, z: -3 + Math.random() * 6, v: 0.5 + Math.random() * 0.7, w: Math.random() * 6, s: 120 + Math.random() * 240 }));
  const dust = burstsOf(main);
  // ---- the podium, on its own lawn ----
  const lawn = place(); put(lawn, grassMesh, grass, 0, 0, 0, false);
  for (let i = 0; i < 26; i++) { const a = Math.PI * (0.02 + (i / 25) * 0.96), r = 13 + (i % 4) * 3.2; copy(lawn, [oak, pine, tree, pine][i % 4], Math.cos(a) * r * 1.5, 0, -Math.sin(a) * r + 2, i * 77, 1 + (i % 3) * 0.15); }
  for (let i = 0; i < 30; i++) copy(lawn, [flowerR, flowerY, flowerP, bush][i % 4], Math.sin(i * 12.9) * 11, 0, -1.5 - ((i * 37) % 60) / 10, i * 50, 1.1);
  for (const [x, y, z, k] of [[-18, 13, -38, 2], [13, 16, -42, 2.5], [32, 11, -40, 2]]) cloud(lawn, x, y, z, k);
  const drum = (hex: string, h: number, r: number) => { const g = new Entity(); lawn.addChild(g); put(g, keep(() => shapes.cylinder(r, h, 48)), paint('#ffffff', 0.05), 0, h / 2, 0); put(g, keep(() => shapes.cylinder(r * 1.07, h * 0.3, 48)), paint(hex, 0.12), 0, h * 0.5, 0); put(g, keep(() => shapes.cylinder(r * 1.04, 0.12, 48)), paint('#ffd23d', 0.2), 0, h, 0); return g; };
  const steps = [drum(CAST[0], 1, 1.35), drum(CAST[1], 1, 1.35)], winners = await Promise.all([0, 1].map((i) => actor(lawn, CAST[i], i)));

  // ---- the windows ----
  const views: Record<string, View> = {};
  async function track(name: string, kind: 'run' | 'lean' | 'jump' | 'duck', from: [number, number, number], to: [number, number, number], fov: number, hex = CAST[0]) {
    const root = place(), cam = eye(root, from, to, fov, 1), sky = wash(cam, '#2b95ff', '#b8f1ff', '#fff6cf', [0.5, 0.45], 0.2), pass = route(root, 44, spot * 11), who = await actor(root, hex, CAST.indexOf(hex) === 1 ? 1 : 0), bits = burstsOf(root);
    const wall = [-1, 0, 1].map((l) => copy(root, barrel, l * 1.75, 0, 0)), stack = [-1, 0, 1].flatMap((l) => [0, 1].map((y) => ({ l, e: copy(root, crate, l * 1.85, y * 1.42, 0) }))), coins = Array.from({ length: 6 }, () => copy(root, coin));
    const beam = new Entity(); root.addChild(beam); put(beam, keep(() => shapes.box(6.2, 0.55, 0.55)), paint('#23d9ff', 0.55), 0, 1.95, 0); for (const s of [-1, 1]) put(beam, keep(() => shapes.box(0.4, 2.2, 0.4)), paint('#3d3a66'), s * 3, 1.1, 0);
    const PERIOD = 2.6; let x = 0, was = 0;
    views[name] = { root, camera: cam, fov, back: sky, tick(t, dt) {
      const lap = Math.floor(t / PERIOD), z = 15 - (t % PERIOD) * SPEED * 1.28, what = kind === 'run' ? (['jump', 'lean'] as const)[lap % 2] : kind, open = [1, -1, 0, -1, 1, 0][lap % 6];
      pass(t * SPEED);
      const up = ease(clamp((from[2] - 0.6 - z) / 1.4)), here = up > 0.01; // obstacles spring out of the road once they are past the lens, never sweep through it
      wall.forEach((e, i) => { e.enabled = here && what === 'jump'; e.setLocalPosition((i - 1) * 1.75, 0, z); e.setLocalScale(1, up, 1); });
      beam.enabled = here && what === 'duck'; beam.setLocalPosition(0, 0, z); beam.setLocalScale(1, up, 1);
      stack.forEach(({ l, e }, i) => { e.enabled = here && what === 'lean' && l !== open; e.setLocalPosition(l * 1.85, (i % 2) * 1.42 * up, z); e.setLocalScale(1, up, 1); });
      const lane = what === 'lean' && z < 10.5 && z > -2.5 ? open : 0, vx = (lane * 1.85 - x) * Math.min(1, dt * 7); x += vx;
      const lift = what === 'jump' ? Math.max(0, 1 - (z / 3.4) ** 2) : 0, low = what === 'duck' ? ease(clamp((3.6 - Math.abs(z)) / 1.1)) : 0;
      who.act(lift > 0 ? 'Jump' : low > 0.3 ? 'Sitting' : 'Running', 0.1, lift > 0 || low > 0.3 ? 1 : 1.05);
      who.root.setLocalPosition(x, lift * 1.75, 0); who.root.setLocalEulerAngles(0, (vx / Math.max(dt, 0.001)) * 3, (-vx / Math.max(dt, 0.001)) * 3.4); who.root.setLocalScale(1 + low * 0.1, 1 - low * 0.12, 1);
      coins.forEach((c, i) => { const cz = z + 5.5 + i * 1.5; c.enabled = (kind === 'run' || kind === 'lean') && cz > 0.3; c.setLocalPosition(what === 'lean' ? open * 1.85 : -1.85, 1.1, cz); c.setLocalEulerAngles(0, t * 260 + i * 25, 0); });
      if (was > 0 && lift === 0 && what === 'jump') bits.burst(x, 0.1, 0.3, '#fff3d0', 12, 3); was = lift;
      bits.update(dt);
    } };
  }
  // Fruit thrown up and cut for real: the same two clipped halves as in the game.
  const blade = new Mesh(device); { const p: number[] = [], idx: number[] = []; for (let k = 0; k <= 12; k++) { const u = k / 12, w = Math.sin(Math.PI * u) ** 0.8 * 0.09; p.push(u - 0.5, w, 0, u - 0.5, -w, 0); if (k) idx.push(2 * k - 2, 2 * k - 1, 2 * k, 2 * k - 1, 2 * k + 1, 2 * k); } blade.setPositions(p); blade.setNormals(p.map((_, i) => (i % 3 === 2 ? 1 : 0))); blade.setIndices(idx); blade.update(); }
  function toss(name: string, shots: { f: number; x: number; y: number; at: number }[], period: number, angle: number, sweep: number, tones: [string, string, string], withBomb = false) {
    const root = place(), fov = 36, cam = eye(root, [0, 0, 11], [0, 0, 0], fov, 1), sky = wash(cam, ...tones, [0.5, 0.5], 0.6), bits = burstsOf(root);
    const look = new StandardMaterial(); look.useLighting = false; look.useSkybox = false; look.useFog = false; look.diffuse = new Color(0, 0, 0); look.emissive = new Color(1, 1, 1); look.cull = CULLFACE_NONE; look.opacity = 0.95; look.blendType = BLEND_NORMAL; look.update();
    const edge = put(root, blade, look, 0, 0, 2.2, false);
    const danger = withBomb ? copy(root, bomb) : null;
    const all = shots.map((s) => ({ ...s, whole: copy(root, fruit[s.f]), done: -1, halves: [1, -1].map((side) => { const e = copy(root, fruit[s.f]); keep(() => clippable(e, FRUIT[s.f][2])); return { e, side }; }) }));
    const n = [-Math.sin(angle), Math.cos(angle)], deg = 180 / Math.PI;
    views[name] = { root, camera: cam, fov, back: sky, tick(t, dt) {
      const lap = Math.floor(t / period), o = root.getPosition(); let swing = 9;
      for (const s of all) {
        const u = t - lap * period - s.at, rise = 0.75, cut = u - rise, y = s.y - 2.6 * Math.max(0, 1 - u / rise) ** 2, pop = ease(clamp(u / 0.22)), spin = 25 + u * 70; // up to its place, then cut
        if (Math.abs(cut) < Math.abs(swing)) swing = cut;
        s.whole.enabled = u > 0 && cut < 0; s.whole.setLocalPosition(s.x, y, 0); s.whole.setLocalEulerAngles(18, spin, 12); s.whole.setLocalScale(pop, pop, pop);
        for (const { e, side } of s.halves) {
          e.enabled = cut >= 0 && cut < 1.6; if (!e.enabled) continue;
          const roll = side * cut * -95, hx = s.x + side * n[0] * cut * 2.6, hy = s.y + side * n[1] * (0.12 + cut * 2.4) - 6.5 * cut * cut, a = roll / deg, nx = side * (n[0] * Math.cos(a) - n[1] * Math.sin(a)), ny = side * (n[0] * Math.sin(a) + n[1] * Math.cos(a));
          e.setLocalEulerAngles(18, 25 + rise * 70, 12); e.rotate(0, 0, roll); e.setLocalPosition(hx, hy, 0);
          setClip(e, nx, ny, 0, -(nx * (o.x + hx) + ny * (o.y + hy)));
        }
        if (cut >= 0 && s.done !== lap) { s.done = lap; if (cut < 0.2) bits.burst(s.x, s.y, 1, FRUIT[s.f][2], 22, 7); }
      }
      const k = clamp((swing + 0.06) / 0.2); edge.enabled = all.length > 0 && k > 0 && k < 1; const near = all.reduce<(typeof all)[number] | undefined>((b, s) => (!b || Math.abs(t - lap * period - s.at - 0.75) < Math.abs(t - lap * period - b.at - 0.75) ? s : b), undefined) ?? { x: 0, y: 0 };
      edge.setLocalPosition(sweep > 8 ? 0 : near.x, sweep > 8 ? near.y : near.y, 2.2); edge.setLocalEulerAngles(0, 0, angle * deg); edge.setLocalScale(sweep * Math.sin(k * 1.9), 3.4 * (1 - k * 0.8), 1);
      if (danger) { danger.setLocalPosition(0, Math.sin(t * 2.2) * 0.25 - 0.1, 0); danger.setLocalEulerAngles(10, Math.sin(t * 1.4) * 30, Math.sin(t * 3) * 8); const p = 1.5 + Math.sin(t * 9) * 0.05; danger.setLocalScale(p, p, p); if (Math.random() < dt * 22) bits.burst(0.35, 1.75, 0.8, Math.random() < 0.5 ? '#ffd23d' : '#ff7a2d', 2, 3); }
      bits.update(dt);
    } };
  }
  // A piano you could stand on. Whoever plays it hops from key to key; the key goes down and lights.
  const glowRamp = new Texture(device, { width: 4, height: 64, format: PIXELFORMAT_RGBA8, mipmaps: false, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR });
  { const c = document.createElement('canvas'); c.width = 4; c.height = 64; const g = c.getContext('2d')!, grad = g.createLinearGradient(0, 0, 0, 64); grad.addColorStop(0, '#fff'); grad.addColorStop(0.35, '#999'); grad.addColorStop(1, '#000'); g.fillStyle = grad; g.fillRect(0, 0, 4, 64); glowRamp.setSource(c); }
  const beamMesh = new Mesh(device); beamMesh.setPositions([-0.72, 0, 0, 0.72, 0, 0, 0.72, 4.2, 0, -0.72, 4.2, 0]); beamMesh.setNormals([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]); beamMesh.setUvs(0, [0, 0, 1, 0, 1, 1, 0, 1]); beamMesh.setIndices([0, 1, 2, 0, 2, 3]); beamMesh.update();
  const ivory = paint('#fffdf6', 0.1, 0.7), ebony = paint('#2a2150', 0, 0.8), litKey = paint('#ffe14d', 1.1, 0.6), whiteKey = keep(() => shapes.box(1.42, 0.7, 5)), blackKey = keep(() => shapes.box(0.85, 0.6, 2.9));
  async function piano(name: string, cast: { hex: string; from: number; to: number }[], tones: [string, string, string], from: [number, number, number], to: [number, number, number], fov: number) {
    const root = place(), cam = eye(root, from, to, fov, 1), sky = wash(cam, ...tones, [0.5, 0.55], 0.65), bits = burstsOf(root);
    put(root, keep(() => shapes.cylinder(11, 0.4, 64)), paint('#24145c', 0.15, 0.85), 0, -0.95, -1, false); put(root, keep(() => shapes.cylinder(11.3, 0.2, 64)), paint('#ff5cc8', 0.8), 0, -1.05, -1, false);
    // A pressed key glows: it lights up, and light rises off it in a soft column, as if the note itself shone.
    const beamLook = new StandardMaterial(); beamLook.useLighting = false; beamLook.useSkybox = false; beamLook.useFog = false; beamLook.diffuse = new Color(0, 0, 0); beamLook.emissive = new Color().fromString('#ffc43d'); beamLook.emissiveIntensity = 2.4; beamLook.opacityMap = glowRamp; beamLook.opacityMapChannel = 'r'; beamLook.blendType = BLEND_ADDITIVEALPHA; beamLook.depthWrite = false; beamLook.cull = CULLFACE_NONE; beamLook.update();
    const keys = Array.from({ length: 11 }, (_, i) => { const beam = put(root, beamMesh, beamLook, (i - 5) * 1.5, 0, 0.6, false); beam.render!.receiveShadows = false; return { e: put(root, whiteKey, ivory, (i - 5) * 1.5, -0.35, 0), beam, down: 0 }; });
    [0, 1, 3, 4, 5, 7, 8].forEach((i) => put(root, blackKey, ebony, (i - 4.5) * 1.5, 0.15, -1.15));
    const players = await Promise.all(cast.map(async (c) => ({ ...c, who: await actor(root, c.hex), key: c.from })));
    const HOP = 0.62;
    views[name] = { root, camera: cam, fov, back: sky, tick(t, dt) {
      players.forEach((p, i) => {
        const beat = t / HOP + i * 0.5, b = Math.floor(beat), u = beat - b, range = p.to - p.from, spotAt = (k: number) => { const m = ((k * 2 + i) % (range * 2 + 1) + range * 2 + 1) % (range * 2 + 1); return p.from + (m > range ? range * 2 + 1 - m : m); };
        const a = spotAt(b), z = spotAt(b + 1), k = ease(clamp(u * 1.35)), hop = Math.sin(Math.PI * clamp(u * 1.35)) * 1.15, x = ((a + (z - a) * k) - 5) * 1.5;
        p.who.act('Running', 0.1, 1.2); p.who.root.setLocalPosition(x, (hop > 0.02 ? hop : -0.14) + 0, 1.35); p.who.root.setLocalEulerAngles(0, (players.length > 1 ? (i ? -55 : 55) : 0) + (z - a) * 22, (a - z) * 5 * Math.sin(Math.PI * k));
        const at = u > 0.74 ? z : a; if (at !== p.key) { p.key = at; bits.burst(((at - 5) * 1.5), 0.3, 2, ['#ffd93d', '#ff5c9a', '#3de1ff', '#7dff7a'][at % 4], 9, 4.5); }
      });
      keys.forEach((k, i) => { const on = players.some((p) => p.key === i); k.down += ((on ? 1 : 0) - k.down) * Math.min(1, dt * 22); k.e.setLocalPosition((i - 5) * 1.5, -0.35 - k.down * 0.18, 0); k.e.render!.meshInstances[0].material = on ? litKey : ivory; k.beam.enabled = k.down > 0.02; k.beam.setLocalScale(1, 0.4 + k.down * 0.6, 1); k.beam.render!.meshInstances[0].setParameter('material_opacity', k.down * 0.9); });
      bits.update(dt);
    } };
  }
  await Promise.all([
    track('run', 'run', [5.6, 2.3, 3.6], [0, 1.25, 0.4], 36), track('lean', 'lean', [0, 4.2, 8.8], [0, 0.8, 0.8], 38), track('jump', 'jump', [5.2, 2.2, 6], [0, 1.5, 0.2], 40), track('duck', 'duck', [4.6, 1.7, 6], [0, 1.15, 0.2], 37),
    piano('duel', [{ hex: CAST[0], from: 3, to: 4 }, { hex: CAST[1], from: 6, to: 7 }], ['#3a1a9e', '#b04bff', '#ff9be0'], [0, 3.4, 10.5], [0, 1.15, 0], 42),
    piano('keys', [{ hex: CAST[1], from: 3, to: 7 }], ['#1f9e8f', '#7af0b8', '#f4ffd0'], [0, 3.2, 9], [0, 0.9, 0], 36),
  ]);
  const GREEN: [string, string, string] = ['#0fa37f', '#6ff0a0', '#eaffb0'], SUN: [string, string, string] = ['#ff8a1f', '#ffd04a', '#fff3b0'], RED: [string, string, string] = ['#5a1650', '#c22a56', '#ff7a5c'];
  toss('slice', [{ f: 0, x: -1, y: 1.4, at: 0 }, { f: 1, x: 1.2, y: 0.9, at: 0.45 }, { f: 2, x: 0.1, y: 0.4, at: 0.9 }, { f: 5, x: -1.2, y: 0.2, at: 1.35 }, { f: 3, x: 1.1, y: 1.7, at: 1.8 }, { f: 4, x: 0.1, y: 1.9, at: 2.25 }], 2.7, 0.5, 6.5, GREEN);
  toss('cut', [{ f: 0, x: 0, y: 0.3, at: 0 }], 2, 0.6, 7, GREEN);
  toss('combo', [{ f: 1, x: -1.95, y: 0, at: 0 }, { f: 4, x: 0, y: 0, at: 0.04 }, { f: 3, x: 1.95, y: 0, at: 0.08 }], 2.2, 0, 9.5, SUN);
  toss('bomb', [], 2, 0, 1, RED, true);

  // ---- every frame ----
  let mood: Mood = { shot: 'title' }, since = 0, t = 0, on = false, frame: CameraFrame | undefined;
  const from = new Vec3(), aim = new Vec3(), goal = new Vec3(), look = new Vec3(), cheers = burstsOf(lawn);
  const SHOTS: Record<Shot, { in: Entity; from: number[]; to: number[]; fov: number }> = {
    title: { in: main, from: [1.15, 1.0, 7.4], to: [1.15, 1.35, 0], fov: 38 }, sky: { in: main, from: [0.4, 3.5, 9], to: [0.4, 9.5, -8], fov: 46 },
    podium: { in: lawn, from: [1.7, 2.1, 9.2], to: [1.7, 2.35, 0], fov: 34 }, swap: { in: lawn, from: [0, 2.2, 10.5], to: [0, 1.1, 0], fov: 34 },
  };
  let fresh = true; // the first frame after the menus appear starts on the shot, it does not fly in from wherever the camera was
  const cut = () => { const s = SHOTS[mood.shot], was = fresh; fresh = false; if (camera.parent !== s.in) { s.in.addChild(camera); return true; } return was; };
  app.on('update', (dt: number) => {
    if (!on) return;
    dt = Math.min(dt, 0.05); t += dt; since += dt;
    slide(t * SPEED);
    const s = SHOTS[mood.shot], wide = mood.two && mood.shot === 'podium', jumped = cut(), k = jumped ? 1 : 1 - Math.exp(-dt * 4.5);
    goal.set(s.from[0], s.from[1], s.from[2]); look.set(s.to[0], s.to[1], s.to[2]); if (wide) { goal.set(0, 2.2, 11.5); look.set(0, 1.95, 0); }
    goal.x += Math.sin(t * 0.35) * 0.25; from.lerp(from, goal, k); aim.lerp(aim, look, k);
    camera.setLocalPosition(from); camera.lookAt(aim.clone().add(s.in.getPosition())); camera.camera!.fov = s.fov; back.tick(t, s.fov, app.graphicsDevice.width / app.graphicsDevice.height);
    main.enabled = s.in === main; lawn.enabled = s.in === lawn;
    if (main.enabled) {
      passMain(t * SPEED);
      clouds.forEach((c, i) => c.e.setLocalPosition(((c.x + t * (0.5 + i * 0.07) + 55) % 110) - 55, c.y, c.z));
      // A sprint, all out. (Leaping barrels, seen from the front, read as floating.)
      band.forEach((a, i) => {
        const stride = (t * 2.9 + i * 0.5) % 1;
        a.root.enabled = i < 2; a.root.setLocalPosition(AT[i][0], Math.abs(Math.sin(stride * Math.PI)) * 0.06, AT[i][1]); a.root.setLocalEulerAngles(9, 20 + i * 6, Math.sin(t * 5.8 + i) * 2.5); a.act('Running', 0.1, 1.15);
        if (i < 2 && ((stride < 0.5) !== (((t - dt) * 2.9 + i * 0.5) % 1 < 0.5))) dust.burst(AT[i][0] + (stride < 0.5 ? 0.25 : -0.25), 0.05, AT[i][1] - 0.2, '#ffc9de', 3, 1.6);
      });
      garlands.forEach((g, i) => (g.enabled = mood.shot === 'title') && g.setLocalPosition(0.4, 0, (((i * 9 - t * SPEED) % 45) + 45) % 45 - 38));
      drift.forEach((d) => { d.y -= d.v * dt; if (d.y < -0.2) { d.y = 7; d.x = (Math.random() - 0.5) * 12; } d.e.enabled = mood.shot === 'title'; d.e.setLocalPosition(d.x + Math.sin(t * 1.7 + d.w) * 0.35, d.y, d.z); d.e.setLocalEulerAngles(t * d.s + d.w * 40, t * d.s * 0.7, d.w * 30); });
      dust.update(dt);
      titleCoins.forEach((c, i) => { const cz = 9 - ((t * SPEED + i * 2.2) % 30); c.enabled = true; c.setLocalPosition(-3.5, 1, cz - 3); c.setLocalEulerAngles(0, t * 240 + i * 30, 0); });
    }
    if (lawn.enabled) {
      const two = !!mood.two, w = mood.winner ?? -1;
      winners.forEach((a, i) => {
        const here = two || i === 0, first = !two || w === i || w < 0, h = mood.shot === 'swap' ? 0.35 : first ? 1 : 0.5, x = two ? (i ? 1.9 : -1.9) : -0.55;
        a.root.enabled = steps[i].enabled = here; steps[i].setLocalPosition(x, 0, 0); steps[i].setLocalScale(1, h, 1);
        const drop = Math.max(0, 1 - since / 0.45); a.root.setLocalPosition(x, h + 0.05 + drop * drop * 6, 0); a.root.setLocalEulerAngles(0, two ? (i ? -14 : 14) : 18, 0);
        a.act(drop > 0 ? 'Jump' : mood.shot === 'swap' ? 'Wave' : first ? (mood.cheer || two ? 'Dance' : 'ThumbsUp') : 'Yes', 0.2, 1);
      });
      if (mood.cheer && since > 0.4 && Math.random() < dt * 5) cheers.burst((Math.random() - 0.5) * 9, 3 + Math.random() * 2.5, -1, ['#ffd23d', '#ff5c9a', '#3de1ff', '#7dff7a'][Math.floor(Math.random() * 4)], 16, 5);
      cheers.update(dt);
    }
    // Windows: whichever scenes are on the page now, each exactly inside its element.
    const W = innerWidth, H = innerHeight, seen = new Set<string>();
    document.querySelectorAll<HTMLElement>('[data-view]').forEach((el) => {
      const v = views[el.dataset.view!], r = el.getBoundingClientRect(); if (!v || r.width < 8 || seen.has(el.dataset.view!)) return;
      seen.add(el.dataset.view!);
      const aspect = r.width / r.height, cam = v.camera.camera!;
      cam.rect = new Vec4(r.left / W, 1 - r.bottom / H, r.width / W, r.height / H); cam.scissorRect = cam.rect;
      cam.fov = (2 * Math.atan(Math.tan((v.fov * Math.PI) / 360) / Math.min(1, aspect)) * 180) / Math.PI; v.back.tick(t, cam.fov, aspect);
    });
    for (const name in views) { const v = views[name], show = seen.has(name); if (v.root.enabled !== show) v.root.enabled = show; if (show) v.tick(t, dt); }
  });
  for (const name in views) views[name].root.enabled = false;
  return {
    show(host: HTMLElement) {
      mount(host); world.enabled = on = fresh = true;
      app.scene.ambientLight = new Color(0.4, 0.36, 0.58); const f = app.scene.fog; f.type = 'linear'; f.color = new Color(1, 0.62, 0.82); f.start = 24; f.end = 85; app.autoRender = true;
      // Bloom on the big picture, so what glows really glows (not on a device that already had to go lean).
      if (effects.on && !pace.lean) { if (!frame) { frame = new CameraFrame(app, camera.camera as never); frame.rendering.toneMapping = TONEMAP_LINEAR; frame.rendering.samples = 4; frame.bloom.intensity = 0.045; frame.bloom.blurLevel = 6; frame.vignette.intensity = 0.3; frame.vignette.inner = 0.6; frame.vignette.outer = 1.4; } frame.enabled = true; frame.update(); }
    },
    hide() { if (!on) return; on = world.enabled = false; app.autoRender = false; if (frame) { frame.enabled = false; frame.update(); } unmount(); },
    set(next: Mood) { if (next.shot !== mood.shot || next.winner !== mood.winner) since = 0; mood = next; },
  };
}
let built: ReturnType<typeof build> | undefined;
export const lobby = () => (built ??= build());
