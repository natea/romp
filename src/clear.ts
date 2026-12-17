// The clear corridor: nothing the world puts beside, over or along the road may come close to the camera's lens.
// Scenery only ever slides straight toward the camera, so each of its points draws a line at one (x, y) — and that line
// leaves the picture at one distance from the lens. The rule is about that distance: a wall, a tree or a gate must be out of
// the picture while it is still CLEAR metres away; a thin pole or a string of lamps may stay until SLIM. Whatever places
// scenery asks `roomAt` how far out to stand, and `audit` checks every corner of what was really built (see world.ts).
export const CLEAR = 6, SLIM = 3.2;
export type Lens = { x: [number, number]; y: [number, number]; z: number; down: number; fov: number }; // x, y: as far as it ever sways; down: its pitch; fov: at its widest, upright, in degrees
export const lensOf = (v: { position: [number, number, number]; lookAt?: [number, number, number]; fov: number }, sway = 0, rise = 0, widen = 0): Lens => {
  const [x, y, z] = v.position, at = v.lookAt ?? [x, y, z - 1];
  return { x: [x - sway, x + sway], y: [y, y + rise], z, down: Math.atan2(y - at[1], z - at[2]), fov: v.fov + widen };
};
// How far from the lens the line at (x, y) is when it leaves the picture (the smallest distance at which it can be seen).
export function nearest(lens: Lens, x: number, y: number, aspect = 16 / 9) {
  const t = Math.tan((lens.fov * Math.PI) / 360), s = Math.sin(lens.down), c = Math.cos(lens.down);
  let least = Infinity;
  for (const cx of lens.x) for (const cy of lens.y) {
    const u = Math.abs(x - cx), v = y - cy;
    // In the picture: u <= t·aspect·deep and |v·c + f·s| <= t·deep, where deep = f·c − v·s and f is how far ahead it is. Each is a line in f.
    const side = (u / (t * aspect) + v * s) / c, low = (-v * c + t * v * s) / (t * c + s), high = t * c > s ? (v * c + t * v * s) / (t * c - s) : Infinity;
    least = Math.min(least, Math.max(0, Math.max(side, low, high) * c - v * s));
  }
  return least;
}
// How far out, on the side `side`, something as tall as `top` has to stand to keep `room` metres from the lens.
export function roomAt(lens: Lens, side: number, top: number, room = CLEAR) {
  for (let x = 0; x < 40; x += 0.1) { let ok = true; for (let y = 0; y <= top && ok; y += 0.5) ok = nearest(lens, side * x, y) >= room; if (ok) return x; }
  return 40;
}
// How high something across the road has to hang.
export const overheadAt = (lens: Lens, room = CLEAR) => { for (let y = lens.y[1]; y < 40; y += 0.1) if (nearest(lens, lens.x[0], y) >= room && nearest(lens, 0, y) >= room && nearest(lens, lens.x[1], y) >= room) return y; return 40; };
// Every corner of a built thing (x, y, z, x, y, z…; `dx` is where it stands). Returns the worst offender, or nothing.
export function audit(lens: Lens, points: ArrayLike<number>, room = CLEAR, over?: { half: number; low: number }) {
  let worst: { x: number; y: number; near: number } | undefined; const seen = new Set<number>();
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i], y = points[i + 1], k = Math.round(x * 20) * 10000 + Math.round(y * 20); if (seen.has(k)) continue; seen.add(k);
    const near = over && Math.abs(x) < over.half && y > over.low ? 0 : nearest(lens, x, y); // `over`: where nothing may hang at all (behind a duel's race bar)
    if (near < room - 0.05 && (!worst || near < worst.near)) worst = { x, y, near };
  }
  return worst;
}
