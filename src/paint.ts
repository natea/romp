// Painting things in code: boxes, walls and roofs merged into one mesh, coloured per corner, with one shared picture sheet
// for what a colour alone cannot say — windows with curtains and light behind them, doors, shop fronts, bricks, tiles, signs.
// The sheet is drawn here with a canvas, once a session. Three layers: the colour; how much the corner colour dyes it (a wall
// takes the house's colour, a window frame does not); and what shines at night.
import { ADDRESS_CLAMP_TO_EDGE, CHUNKAPI_2_8, FILTER_LINEAR, FILTER_LINEAR_MIPMAP_LINEAR, Mesh, PIXELFORMAT_RGBA8, SHADERLANGUAGE_GLSL, StandardMaterial, Texture } from 'playcanvas';
import { app, color, keep, own } from './engine.ts';

export type RGB = [number, number, number];
type V = [number, number, number];
export const hex = (h: string): RGB => { const c = color(h); return [c.r, c.g, c.b]; };
export const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const byte = (s: number) => Math.round(Math.max(0, Math.min(1, s)) * 255);

// ---- the sheet -------------------------------------------------------------------------------------------------------
const S = 2048, CW = 256, CH = 416; // cells: one bay of a house front, 1.7 m wide and one floor high
export type Cell = [number, number, number, number]; // u0, v0 (top), u1, v1 (foot)
const cut = (x: number, y: number, w: number, h: number, in_ = 3): Cell => [(x + in_) / S, (y + in_) / S, (x + w - in_) / S, (y + h - in_) / S];
const bay = (col: number, row: number, wide = 1) => cut(col * CW, row * CH, CW * wide, CH);
// Windows come in rows 0 (plaster) and 1 (brick), the same eight in each; row 2 is the ground floor; row 3 is stuff to build with.
export const WIN = { sash: 0, shutters: 1, arch: 2, wide: 3, french: 4, round: 5, blank: 6, ivy: 7 };
export const cellOf = (kind: keyof typeof WIN, brick = false) => bay(WIN[kind], brick ? 1 : 0);
export const GROUND = { door: bay(0, 2), glassDoor: bay(1, 2), shop: bay(2, 2, 2), cafe: bay(4, 2, 2), stable: bay(6, 2), poster: bay(7, 2) };
export const STUFF = { tiles: bay(0, 3), cobbles: bay(1, 3), planks: bay(2, 3), stone: bay(3, 3), plain: cut(4 * CW + 20, 3 * CH + 20, 60, 60), lamp: cut(4 * CW + 120, 3 * CH + 20, 60, 60), wall: bay(WIN.blank, 0), brick: bay(WIN.blank, 1), stripes: bay(5, 3), leaves: bay(6, 3), crate: bay(7, 3) };
const SIGNS = [['BAKERY', '#7c2d12', '#ffe8b0'], ['TOYS', '#1d4ed8', '#fff3a3'], ['CAFÉ', '#14532d', '#ffe8b0'], ['BOOKS', '#4c1d95', '#ffd9f0'], ['FLOWERS', '#be185d', '#ffffff'], ['MUSIC', '#111827', '#fde047'], ['SWEETS', '#db2777', '#fff7c2'], ['FISH', '#0e7490', '#ffffff'], ['KITES', '#c2410c', '#ffffff'], ['PIZZA', '#b91c1c', '#fff3a3'], ['HATS', '#312e81', '#fbcfe8'], ['FRUIT', '#3f6212', '#fff3a3']];
export const signs: Cell[] = SIGNS.map((_, i) => cut((i % 4) * 512, 4 * CH + Math.floor(i / 4) * 128, 512, 128));

type Fill = string | CanvasGradient;
type Ctx = CanvasRenderingContext2D;
function drawSheet() {
  const layer = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c.getContext('2d', { willReadFrequently: true })!; };
  const C = layer(), T = layer(), G = layer();
  for (const [g, f] of [[C, '#fff'], [T, '#fff'], [G, '#000']] as [Ctx, string][]) { g.fillStyle = f; g.fillRect(0, 0, S, S); }
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // the same sheet every time
  // One shape on all three layers. dye: how much the house's colour shows through (0 = the paint as drawn); glow: what it shines with.
  const on = (path: (g: Ctx) => void, fill: Fill, dye = 0, glow: Fill = '#000') => { for (const [g, f] of [[C, fill], [T, `rgb(${dye * 255},${dye * 255},${dye * 255})`], [G, glow]] as [Ctx, Fill][]) { g.fillStyle = f; g.beginPath(); path(g); g.fill(); } };
  const box = (x: number, y: number, w: number, h: number, fill: Fill, dye = 0, glow: Fill = '#000', r = 0) => on((g) => (r ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h)), fill, dye, glow);
  const shadeOn = (x: number, y: number, w: number, h: number, a: number, b: number, across = false) => { const q = across ? C.createLinearGradient(x, 0, x + w, 0) : C.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, `rgba(20,10,50,${a})`); q.addColorStop(1, `rgba(20,10,50,${b})`); C.fillStyle = q; C.fillRect(x, y, w, h); };
  const down = (y: number, h: number, ...cs: string[]) => { const q = C.createLinearGradient(0, y, 0, y + h); cs.forEach((c, i) => q.addColorStop(i / (cs.length - 1), c)); return q; };
  const warm = (x: number, y: number, w: number, h: number, k = 1) => { const q = C.createRadialGradient(x + w / 2, y + h * 0.4, 4, x + w / 2, y + h * 0.5, Math.max(w, h) * 0.75), f = (r: number, g: number, b: number) => `rgb(${r * k},${g * k},${b * k})`; q.addColorStop(0, f(255, 226, 120)); q.addColorStop(0.45, f(255, 178, 48)); q.addColorStop(1, f(214, 92, 14)); return q; };
  const glassFill = (y: number, h: number) => down(y, h, '#17305a', '#2d5f95', '#7db4d8');

  // Walls. Plaster: blotchy, a few patches where it has come away. Brick: courses with light mortar, no two bricks alike.
  const plaster = (x: number, y: number, w = CW) => {
    box(x, y, w, CH, '#f4f1ea', 1);
    for (let i = 0; i < 34; i++) { C.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '120,90,90'},${0.03 + R() * 0.05})`; C.beginPath(); C.ellipse(x + R() * w, y + R() * CH, 18 + R() * 46, 10 + R() * 26, R() * 3, 0, 7); C.save(); C.restore(); C.fill(); }
  };
  const brick = (x: number, y: number, w = CW) => {
    box(x, y, w, CH, '#fbeee2', 1);
    const h = 26, l = 64;
    for (let r = 0; r * h < CH; r++) for (let k = -1; k * l < w + l; k++) { const bx = x + k * l + (r % 2 ? l / 2 : 0), v = 205 + R() * 46, x0 = Math.max(x, bx + 2), x1 = Math.min(x + w, bx + l - 2); if (x1 <= x0) continue; C.fillStyle = `rgb(${v},${v * 0.94},${v * 0.92})`; C.fillRect(x0, y + r * h + 2, x1 - x0, h - 4); C.fillStyle = 'rgba(255,255,255,0.16)'; C.fillRect(x0, y + r * h + 2, x1 - x0, 4); }
  };
  // Every floor: a moulding along its foot that casts a thin shadow, and shade under the one above.
  const floorLine = (x: number, y: number, w = CW) => { shadeOn(x, y, w, 46, 0.3, 0); box(x, y + CH - 20, w, 20, '#ffffff', 0.35); shadeOn(x, y + CH - 7, w, 7, 0.1, 0.35); };
  // A window: a stone surround, a deep reveal in shade, glass that holds the sky, a room lit behind curtains.
  const window_ = (x: number, y: number, w: number, h: number, o: { arch?: boolean; bars?: [number, number]; curtain?: string; frame?: string; sill?: boolean } = {}) => {
    const shape = (m: number) => (g: Ctx) => { if (o.arch) { const r = w / 2 + m; g.moveTo(x - m, y + h + m); g.lineTo(x - m, y + w / 2); g.arc(x + w / 2, y + w / 2, r, Math.PI, 0); g.lineTo(x + w + m, y + h + m); g.closePath(); } else g.roundRect(x - m, y - m, w + 2 * m, h + 2 * m, 5); };
    on((g) => { g.save(); g.translate(5, 8); shape(20)(g); g.restore(); }, 'rgba(40,20,60,0.35)', 1);
    on(shape(19), '#fffaf0', 0.22); on(shape(8), '#3b2440'); on(shape(3), o.frame ?? '#fffdf7');
    const inner = (g: Ctx) => { if (o.arch) { const r = w / 2 - 6; g.moveTo(x + 6, y + h - 6); g.lineTo(x + 6, y + w / 2); g.arc(x + w / 2, y + w / 2, r, Math.PI, 0); g.lineTo(x + w - 6, y + h - 6); g.closePath(); } else g.rect(x + 6, y + 6, w - 12, h - 12); };
    on(inner, glassFill(y, h), 0, warm(x, y, w, h));
    for (const g of [C, G]) { // curtains, drawn back; and the sky caught in the glass
      g.save(); g.beginPath(); inner(g); g.clip();
      const cu = o.curtain ?? '#f5d0c5'; g.globalAlpha = g === C ? 0.75 : 0.45; g.fillStyle = g === C ? cu : '#7a2c08';
      for (const s of [0, 1]) { g.beginPath(); const e = s ? x + w : x; const d = s ? -1 : 1; g.moveTo(e, y); g.lineTo(e + d * w * 0.46, y); g.quadraticCurveTo(e + d * w * 0.36, y + h * 0.5, e + d * w * 0.14, y + h * 0.62); g.lineTo(e + d * w * 0.2, y + h); g.lineTo(e, y + h); g.fill(); }
      g.globalAlpha = 1; if (g === C) { g.fillStyle = 'rgba(255,255,255,0.28)'; g.beginPath(); g.moveTo(x + w * 0.1, y + h); g.lineTo(x + w * 0.62, y); g.lineTo(x + w * 0.86, y); g.lineTo(x + w * 0.34, y + h); g.fill(); }
      g.restore();
    }
    const [nx, ny] = o.bars ?? [2, 2], f = o.frame ?? '#fffdf7';
    for (let k = 1; k < nx; k++) box(x + (k * w) / nx - 4, y + (o.arch ? 8 : 4), 8, h - 8, f); for (let k = 1; k < ny; k++) box(x + 4, y + (o.arch ? w / 2 + (k - 1) * ((h - w / 2) / (ny - 1 || 1)) : (k * h) / ny) - 4, w - 8, 8, f);
    shadeOn(x + 2, y + (o.arch ? w * 0.3 : 2), w - 4, h * 0.22, 0.45, 0);
    if (o.sill !== false) { box(x - 30, y + h + 14, w + 60, 18, '#ffffff', 0.15, '#000', 4); shadeOn(x - 26, y + h + 32, w + 52, 16, 0.4, 0); }
  };
  const shutters = (x: number, y: number, w: number, h: number) => { for (const sx of [x - 62, x + w + 14]) { box(sx + 4, y + 2, 48, h + 4, 'rgba(40,20,60,0.35)', 1); box(sx, y - 6, 48, h + 12, '#2f7d78', 0, '#000', 4); for (let k = 0; k < 11; k++) { box(sx + 6, y + 4 + (k * (h - 6)) / 11, 36, (h - 6) / 11 - 4, '#49a39c'); box(sx + 6, y + 4 + (k * (h - 6)) / 11 + (h - 6) / 11 - 8, 36, 4, '#1f5a57'); } } };
  for (const row of [0, 1]) {
    const y = row * CH, wall = row ? brick : plaster;
    for (let c = 0; c < 8; c++) { wall(c * CW, y); }
    window_(0 * CW + 66, y + 88, 124, 218, { bars: [2, 3] });
    window_(1 * CW + 76, y + 92, 104, 206, { bars: [2, 3], curtain: '#fde68a' }); shutters(1 * CW + 76, y + 92, 104, 206);
    window_(2 * CW + 62, y + 70, 132, 240, { arch: true, bars: [2, 3], curtain: '#bfdbfe' });
    window_(3 * CW + 34, y + 100, 188, 190, { bars: [3, 2], curtain: '#fecdd3' });
    window_(4 * CW + 58, y + 62, 140, 316, { bars: [2, 4], curtain: '#ffffff', sill: false });
    { const x = 5 * CW + 128, cy = y + 190; on((g) => g.arc(x + 4, cy + 8, 92, 0, 7), 'rgba(40,20,60,0.35)', 1); on((g) => g.arc(x, cy, 90, 0, 7), '#fffaf0', 0.22); on((g) => g.arc(x, cy, 74, 0, 7), '#3b2440'); on((g) => g.arc(x, cy, 68, 0, 7), glassFill(cy - 68, 136), 0, warm(x - 68, cy - 68, 136, 136)); for (const a of [0, 1, 2]) { for (const [g, f] of [[C, '#fffdf7'], [G, '#000']] as [Ctx, string][]) { g.save(); g.translate(x, cy); g.rotate((a * Math.PI) / 3); g.fillStyle = f; g.fillRect(-70, -4, 140, 8); g.restore(); } } }
    for (let i = 0; i < 260; i++) { const x = 7 * CW + 128 + (R() - 0.5) * 220 * (0.35 + R()), yy = y + CH - 20 - Math.pow(R(), 1.4) * 360, r = 8 + R() * 13; if (x - r < 7 * CW || x + r > 8 * CW) continue; on((g) => g.ellipse(x, yy, r, r * 0.75, R() * 3, 0, 7), ['#2f6b2c', '#3f8f36', '#62b545', '#24552a'][i % 4]); } // ivy
    for (let c = 0; c < 8; c++) floorLine(c * CW, y);
  }
  // The ground floor: rusticated stone at the foot, doors, and shop fronts two bays wide with their goods in the window.
  const G0 = 2 * CH, base = (x: number, w = CW) => { plaster(x, G0, w); for (let r = 0; r < 4; r++) for (let k = 0; k * 85 < w; k++) { const bx = x + k * 85 + (r % 2 ? 0 : -42); const a = Math.max(x, bx + 3), b = Math.min(x + w, bx + 82); if (b > a) box(a, G0 + CH - 118 + r * 30, b - a, 26, ['#d8cfc4', '#c9beb3', '#e3dbd0'][Math.floor(R() * 3)], 0.4); } };
  const steps = (x: number, w: number) => { box(x - 14, G0 + CH - 26, w + 28, 26, '#e8e0d4'); shadeOn(x - 14, G0 + CH - 8, w + 28, 8, 0.2, 0.4); };
  for (let c = 0; c < 8; c++) base(c * CW);
  { // a panelled door under an arched light, a lamp each side
    const x = 62, w = 132, y = G0 + 62; on((g) => { g.moveTo(x - 20, G0 + CH); g.lineTo(x - 20, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2 + 20, Math.PI, 0); g.lineTo(x + w + 20, G0 + CH); }, '#fffaf0', 0.2); on((g) => { g.moveTo(x, G0 + CH); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, G0 + CH); }, '#3b2440');
    on((g) => { g.moveTo(x + 10, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2 - 10, Math.PI, 0); g.closePath(); }, glassFill(y, 70), 0, warm(x, y, w, 80)); box(x + 8, y + w / 2 + 8, w - 16, CH - 62 - w / 2 - 30, '#a3371f'); box(x + w / 2 - 2, y + w / 2 + 8, 4, 240, '#5f1c10');
    for (const px of [x + 18, x + w / 2 + 8]) for (const [py, ph] of [[y + 88, 80], [y + 184, 92]]) { box(px, py, 40, ph, '#6e2413', 0, '#000', 4); box(px + 5, py + 5, 30, ph - 10, '#c24a2c', 0, '#000', 3); } on((g) => g.arc(x + w / 2 + 12, y + 178, 6, 0, 7), '#ffd86b'); steps(x, w);
    for (const lx of [22, 234]) { box(lx - 9, G0 + 150, 18, 30, '#2b1d3a', 0, '#000', 3); box(lx - 6, G0 + 154, 12, 22, '#ffe08a', 0, '#ffc04a', 3); }
  }
  { const x = CW + 54, w = 148, y = G0 + 80; box(x - 18, y - 18, w + 36, CH - 62, '#fffaf0', 0.2); box(x, y, w, CH - 80, '#1f3d5c'); for (const s of [0, 1]) { const dx = x + 6 + s * (w / 2 - 2); box(dx, y + 8, w / 2 - 10, CH - 116, '#2c6aa0'); box(dx + 8, y + 18, w / 2 - 26, 170, glassFill(y, 180), 0, warm(dx, y, w / 2, 180)); box(dx + 8, y + 204, w / 2 - 26, 74, '#1f4f7a', 0, '#000', 4); } steps(x, w); }
  const shop = (col: number, frame: string, dark: string, goods: (x: number, y: number) => void) => {
    const x = col * CW + 22, w = 2 * CW - 44, y = G0 + 92; box(x - 10, y - 22, w + 20, CH - 92, dark); box(x, y - 12, w, CH - 112, frame);
    const win = (wx: number, ww: number) => { box(wx - 8, y + 2, ww + 16, 202, dark); box(wx, y + 10, ww, 186, down(y, 190, '#7a3b12', '#c9772a', '#f2b65a'), 0, warm(wx, y + 10, ww, 186, 0.95)); goods(wx, y + 196); shadeOn(wx, y + 10, ww, 40, 0.5, 0); C.fillStyle = 'rgba(255,255,255,0.16)'; C.beginPath(); C.moveTo(wx + ww * 0.1, y + 196); C.lineTo(wx + ww * 0.45, y + 10); C.lineTo(wx + ww * 0.62, y + 10); C.lineTo(wx + ww * 0.27, y + 196); C.fill(); box(wx, y + 216, ww, 66, dark, 0, '#000', 5); box(wx + 8, y + 222, ww - 16, 52, frame, 0, '#000', 4); };
    win(x + 18, 160); win(x + w - 178, 160);
    const dx = x + w / 2 - 44; box(dx - 6, y + 2, 100, 300, dark); box(dx, y + 8, 88, 294, '#8a2b16'); box(dx + 12, y + 20, 64, 168, glassFill(y, 180), 0, warm(dx, y, 88, 190)); box(dx + 12, y + 204, 64, 74, '#5f1c10', 0, '#000', 4); box(dx - 14, G0 + CH - 16, 116, 16, '#e8e0d4');
  };
  const ball = (x: number, y: number, r: number, c: string, glow = '#5a2a08') => { on((g) => g.arc(x, y, r, 0, 7), c, 0, glow); C.fillStyle = 'rgba(255,255,255,0.45)'; C.beginPath(); C.arc(x - r * 0.3, y - r * 0.35, r * 0.3, 0, 7); C.fill(); };
  shop(2, '#1f7a5c', '#0f3d33', (x, y) => { for (const [r, n] of [[0, 5], [1, 4]]) { box(x + 4, y - 8 - r * 74, 152, 8, '#5b2c12'); for (let k = 0; k < n; k++) { const bx = x + 20 + k * (r ? 36 : 30), cs = ['#f6c26b', '#e08a3c', '#fff0c9', '#f472b6', '#8b4a1f']; if (r) box(bx - 13, y - 82 - 34 - (k % 2) * 14, 26, 34 + (k % 2) * 14, cs[k], 0, '#8a4a10', 8); else ball(bx, y - 24, 15, cs[k], '#7a4210'); } } });
  shop(4, '#c2352b', '#5c1020', (x, y) => { for (let k = 0; k < 3; k++) { const bx = x + 32 + k * 48; box(bx - 3, y - 56, 6, 56, '#5b2c12'); box(bx - 20, y - 60, 40, 8, '#ffffff', 0, '#7a4a18', 3); ball(bx - 8, y - 72, 9, ['#60a5fa', '#fde047', '#4ade80'][k], '#4a2a10'); ball(bx, y - 150, 13, '#ffe9a8', '#ffe9a8'); box(bx - 1, y - 186, 2, 26, '#2b1d3a'); } });
  { const x = 6 * CW + 30, w = 196, y = G0 + 96; box(x - 14, y - 14, w + 28, CH - 80, '#fffaf0', 0.2); box(x, y, w, CH - 96, '#3b2440'); for (const s of [0, 1]) { const dx = x + 4 + s * (w / 2); for (let k = 0; k < 4; k++) box(dx + k * 23, y + 4, 21, CH - 104, k % 2 ? '#2d7f9e' : '#3796b5'); box(dx, y + 50, w / 2 - 6, 16, '#1c5870'); box(dx, y + 230, w / 2 - 6, 16, '#1c5870'); } }
  { const x = 7 * CW + 50; for (const [k, c, d] of [[0, '#fde047', '#be123c'], [1, '#38bdf8', '#ffffff']] as [number, string, string][]) { const px = x + k * 84, py = G0 + 130 + k * 14; box(px + 4, py + 6, 70, 100, 'rgba(40,20,60,0.35)', 1); box(px, py, 70, 100, c); on((g) => g.arc(px + 35, py + 40, 20, 0, 7), d); box(px + 12, py + 72, 46, 7, d); box(px + 18, py + 84, 34, 6, d); } }
  for (let c = 0; c < 8; c++) { shadeOn(c * CW, G0, CW, 40, 0.3, 0); box(c * CW, G0 + 24, CW, 14, '#ffffff', 0.3); shadeOn(c * CW, G0 + 38, CW, 22, 0.35, 0); shadeOn(c * CW, G0 + CH - 90, CW, 90, 0, 0.28); }

  // Stuff to build with: roof tiles, cobbles, planks, dressed stone, plain, lamp light, stripes, leaves, a crate side.
  const M = 3 * CH;
  box(0, M, CW, CH, '#8e8378', 1); for (let r = 0; r < 14; r++) for (let k = -1; k < 8; k++) { const w = 36.57, x = k * w + (r % 2 ? w / 2 : 0), y = M + r * (CH / 14), v = 200 + R() * 55; C.save(); C.beginPath(); C.rect(0, M, CW, CH); C.clip(); C.fillStyle = `rgb(${v},${v * 0.95},${v * 0.93})`; C.beginPath(); C.roundRect(x + 1.5, y - 8, w - 3, CH / 14 + 6, [0, 0, 16, 16]); C.fill(); C.fillStyle = 'rgba(40,15,50,0.3)'; C.fillRect(x, y - 3, w, 5); C.restore(); }
  box(CW, M, CW, CH, '#9c8f86', 1); for (let r = 0; r < 13; r++) for (let k = -1; k < 7; k++) { const w = 42.66, x = CW + k * w + (r % 2 ? w / 2 : 0), y = M + r * 32, v = 196 + R() * 59; C.save(); C.beginPath(); C.rect(CW, M, CW, CH); C.clip(); C.fillStyle = `rgb(${v},${v * 0.97},${v * 0.95})`; C.beginPath(); C.roundRect(x + 2.5, y + 2.5, w - 5, 27, 8); C.fill(); C.fillStyle = 'rgba(255,255,255,0.25)'; C.fillRect(x + 8, y + 5, w - 18, 4); C.restore(); }
  for (let k = 0; k < 6; k++) { const v = 205 + R() * 45; box(2 * CW + k * 42.66, M, 42.66, CH, `rgb(${v},${v * 0.94},${v * 0.88})`, 1); C.fillStyle = 'rgba(50,20,20,0.5)'; C.fillRect(2 * CW + k * 42.66, M, 3, CH); for (let j = 0; j < 5; j++) { C.fillStyle = 'rgba(90,50,30,0.16)'; C.fillRect(2 * CW + k * 42.66 + 6 + R() * 28, M + R() * CH * 0.6, 2, 60 + R() * 120); } }
  box(3 * CW, M, CW, CH, '#8b8078', 1); for (let r = 0; r < 8; r++) for (let k = -1; k < 3; k++) { const x = 3 * CW + k * 128 + (r % 2 ? 64 : 0), y = M + r * 52, v = 205 + R() * 48, a = Math.max(3 * CW, x + 3), b = Math.min(4 * CW, x + 125); if (b <= a) continue; C.fillStyle = `rgb(${v},${v * 0.97},${v * 0.93})`; C.fillRect(a, y + 3, b - a, 46); C.fillStyle = 'rgba(255,255,255,0.3)'; C.fillRect(a, y + 3, b - a, 5); C.fillStyle = 'rgba(40,20,50,0.18)'; C.fillRect(a, y + 43, b - a, 6); }
  box(4 * CW + 100, M, 156, CH, '#ffe9b0', 0, '#ffc85a');
  for (let k = 0; k < 8; k++) box(5 * CW + k * 32, M, 32, CH, '#ffffff', k % 2);
  box(6 * CW, M, CW, CH, '#c3cdbd', 1); for (let i = 0; i < 900; i++) { const x = 6 * CW + 14 + R() * (CW - 28), y = M + 12 + R() * (CH - 24), v = 198 + R() * 57; C.save(); C.translate(x, y); C.rotate(R() * 6.3); C.fillStyle = `rgb(${v},${v},${v * 0.92})`; C.beginPath(); C.ellipse(0, 0, 13, 7, 0, 0, 7); C.fill(); C.restore(); }
  { const x = 7 * CW; box(x, M, CW, CH, '#e9d9c6', 1); for (let k = 0; k < 4; k++) { C.fillStyle = 'rgba(60,25,20,0.45)'; C.fillRect(x + k * 64, M, 4, CH); } C.fillStyle = 'rgba(255,255,255,0.5)'; C.fillRect(x, M, CW, 34); C.fillRect(x, M + CH - 34, CW, 34); C.fillRect(x, M, 30, CH); C.fillRect(x + CW - 30, M, 30, CH); C.fillStyle = 'rgba(60,25,20,0.4)'; C.fillRect(x + 30, M + 34, CW - 60, 8); C.fillRect(x + 30, M + 34, 6, CH - 68); }
  SIGNS.forEach(([text, bg, ink], i) => { const x = (i % 4) * 512, y = 4 * CH + Math.floor(i / 4) * 128; box(x, y, 512, 128, '#2b1636'); box(x + 8, y + 8, 496, 112, ink, 0, '#4a3410', 14); box(x + 16, y + 16, 480, 96, bg, 0, '#000', 10); for (const [g, f] of [[C, ink], [G, '#a8741c']] as [Ctx, string][]) { g.fillStyle = f; g.font = '700 84px Fredoka, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x + 256, y + 70, 440); } });

  // Into two textures: colour with its dye in alpha, and the light at half the size.
  const c = C.getImageData(0, 0, S, S), t = T.getImageData(0, 0, S, S).data; for (let i = 0; i < t.length; i += 4) c.data[i + 3] = t[i];
  const half = document.createElement('canvas'); half.width = half.height = S / 2; half.getContext('2d')!.drawImage(G.canvas, 0, 0, S / 2, S / 2);
  const opts = (name: string, n: number) => ({ name, width: n, height: n, format: PIXELFORMAT_RGBA8, mipmaps: true, minFilter: FILTER_LINEAR_MIPMAP_LINEAR, magFilter: FILTER_LINEAR, addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE, anisotropy: 4 });
  const colours = new Texture(app.graphicsDevice, { ...opts('sheet', S), levels: [new Uint8Array(c.data.buffer)] }), lights = new Texture(app.graphicsDevice, opts('sheet-light', S / 2)); lights.setSource(half);
  return { colours, lights };
}
let sheet: ReturnType<typeof drawSheet> | undefined;
const windowsAt = app.graphicsDevice.scope.resolve('uWindows');
export const windows = (k: number) => windowsAt.setValue(k); // how brightly everything that shines does: low by day, full at night
windows(0.3);
// One material for everything painted. A corner's alpha says how much of the sheet's light that bit gives off.
export function painted() {
  sheet ??= keep(drawSheet);
  const m = new StandardMaterial();
  m.useMetalness = false; m.specular = color('#000000'); m.gloss = 0; m.useSkybox = false; m.diffuse = color('#ffffff'); m.emissive = color('#ffffff');
  m.diffuseMap = sheet.colours; m.emissiveMap = sheet.lights; m.diffuseVertexColor = true; (m as unknown as { vertexColorGamma: boolean }).vertexColorGamma = true;
  m.shaderChunksVersion = CHUNKAPI_2_8;
  const chunks = m.getShaderChunks(SHADERLANGUAGE_GLSL);
  chunks.set('diffusePS', `uniform vec3 material_diffuse;
    void getAlbedo() { vec4 s = texture2DBias({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_UV}, textureBias); dAlbedo = {STD_DIFFUSE_TEXTURE_DECODE}(s.rgb) * mix(vec3(1.0), saturate(vVertexColor.rgb), s.a); }`);
  chunks.set('emissivePS', `uniform vec3 material_emissive; uniform float material_emissiveIntensity; uniform float uWindows;
    void getEmission() { dEmission = material_emissive * {STD_EMISSIVE_TEXTURE_DECODE}(texture2DBias({STD_EMISSIVE_TEXTURE_NAME}, {STD_EMISSIVE_TEXTURE_UV}, textureBias).rgb) * vVertexColor.a * uWindows; }`);
  m.update();
  return own(m);
}

// ---- the brush -------------------------------------------------------------------------------------------------------
export class Paint {
  p: number[] = []; n: number[] = []; c: number[] = []; t: number[] = []; i: number[] = [];
  slim = new Set<number>(); // first corner of each thin part (poles, strings of lamps), which may stand nearer the camera
  thin = false;
  private corner(q: number[], nrm: number[], c: RGB, u: number, v: number, glow: number) { if (this.thin) this.slim.add(this.p.length / 3); this.p.push(...q); this.n.push(...nrm); this.c.push(byte(c[0]), byte(c[1]), byte(c[2]), byte(glow)); this.t.push(u, v); }
  // A flat quad from four corners (counter-clockwise seen from the front, starting at the lower left), each its own colour.
  quad(v: number[][], nrm: number[], cols: RGB[], cell: Cell = STUFF.plain, glow = 0) {
    const b = this.p.length / 3, [u0, v0, u1, v1] = cell, uv = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
    v.forEach((q, k) => this.corner(q, nrm, cols[k] ?? cols[0], uv[k][0], uv[k][1], glow));
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  tri(v: number[][], nrm: number[], col: RGB, glow = 0, cell: Cell = STUFF.plain) {
    const b = this.p.length / 3, [u0, v0, u1, v1] = cell;
    v.forEach((q, k) => this.corner(q, nrm, col, k === 2 ? (u0 + u1) / 2 : k ? u1 : u0, k === 2 ? v0 : v1, glow));
    this.i.push(b, b + 1, b + 2);
  }
  // A flat sheet from `o` along `u` (to the right, seen from the front) and `v` (up), cut into nu by nv pieces of the sheet.
  panel(o: V, u: V, v: V, nu: number, nv: number, cell: (i: number, j: number) => Cell, col: (k: number) => RGB, glow: (i: number, j: number) => number = () => 0) {
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1, nrm = n.map((x) => x / l), at = (a: number, b: number) => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) this.quad([at(i / nu, j / nv), at((i + 1) / nu, j / nv), at((i + 1) / nu, (j + 1) / nv), at(i / nu, (j + 1) / nv)], nrm, [col(j / nv), col(j / nv), col((j + 1) / nv), col((j + 1) / nv)], cell(i, j), glow(i, j));
  }
  // A box standing on y0, with no bottom. `foot` is how much darker its walls are at the ground. `cell`: what it is made of.
  box(x: number, y0: number, z: number, w: number, h: number, d: number, col: RGB, foot = 0.35, top?: RGB, cell: Cell = STUFF.plain, glow = 0) {
    const [x0, x1, y1, z0, z1] = [x - w / 2, x + w / 2, y0 + h, z - d / 2, z + d / 2], lo = mix(col, [0, 0, 0], foot), t = top ?? col;
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [lo, lo, col, col], cell, glow);
    this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [lo, lo, col, col], cell, glow);
    this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [lo, lo, col, col], cell, glow);
    this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [lo, lo, col, col], cell, glow);
    this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [t], cell, glow);
  }
  // A round pole, tub or tower: smooth-sided, narrowing from r0 to r1, with a cap.
  round(x: number, y0: number, z: number, r0: number, r1: number, h: number, col: RGB, sides = 10, foot = 0.3, cell: Cell = STUFF.plain, glow = 0) {
    const lo = mix(col, [0, 0, 0], foot), b = this.p.length / 3, sl = (r0 - r1) / h, q = Math.hypot(1, sl);
    for (let k = 0; k <= sides; k++) { const a = (k / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), u = cell[0] + (cell[2] - cell[0]) * ((k * 3) / sides % 1), nrm = [c / q, sl / q, -s / q]; this.corner([x + c * r0, y0, z - s * r0], nrm, lo, u, cell[3], glow); this.corner([x + c * r1, y0 + h, z - s * r1], nrm, col, u, cell[1], glow); if (k < sides) { const j = b + k * 2; this.i.push(j, j + 2, j + 3, j, j + 3, j + 1); } }
    if (r1 > 0.02) { const m = this.p.length / 3; this.corner([x, y0 + h, z], [0, 1, 0], col, STUFF.plain[0], STUFF.plain[1], glow); for (let k = 0; k <= sides; k++) { const a = (k / sides) * Math.PI * 2; this.corner([x + Math.cos(a) * r1, y0 + h, z - Math.sin(a) * r1], [0, 1, 0], col, STUFF.plain[0], STUFF.plain[1], glow); if (k < sides) this.i.push(m, m + 1 + k, m + 2 + k); } }
  }
  // A soft round puff: a ball a little off true, light on top and deep in shade below. Leaves, fruit, flowers, stones.
  blob(x: number, y: number, z: number, r: number, top: RGB, foot: RGB, squash = 0.9, n = 8, cell: Cell = n > 6 ? STUFF.leaves : STUFF.plain) {
    const b = this.p.length / 3, rows = Math.max(3, Math.round(n * 0.6)), [u0, v0, u1, v1] = cell, ph = Math.random() * 6.3;
    for (let j = 0; j <= rows; j++) { const e = (j / rows - 0.5) * Math.PI, ce = Math.cos(e), se = Math.sin(e); for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, w = r * (1 + (n > 6 ? 0.09 * Math.sin(a * 3 + ph + j) * ce : 0)), nx = ce * Math.cos(a), nz = -ce * Math.sin(a), up = se * 0.5 + 0.5; this.corner([x + nx * w, y + se * r * squash, z + nz * w], [nx, se, nz], mix(foot, top, Math.min(1, up * 1.25)), u0 + (u1 - u0) * Math.abs(((i * 2) / n) % 2 - 1), v1 + (v0 - v1) * (j / rows), 0); } }
    for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const k = b + j * (n + 1) + i; this.i.push(k, k + 1, k + n + 2, k, k + n + 2, k + n + 1); }
  }
  // Thin parts: whatever `draw` paints may come nearer the camera than a wall may.
  fine(draw: () => void) { this.thin = true; draw(); this.thin = false; }
  mesh() {
    const m = new Mesh(app.graphicsDevice);
    m.setPositions(this.p); m.setNormals(this.n); m.setColors32(this.c); m.setUvs(0, this.t); m.setIndices(this.i); m.update();
    return own(m);
  }
}
