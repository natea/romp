// Jump and duck rules, replayed offline on a people.mjs run's raw shoulders and hips (raw.json), so a rule can be tried
// on every clip in seconds instead of minutes per clip, and on exactly the same frames. Mirrors pose.ts: the standing
// height (standingY), the One-Euro filter on lift, isAir / isLow. `rule` picks a variant; 'live' is what pose.ts does.
//   node tools/gauntlet/people.mjs score squats clean --out DIR --rules tools/gauntlet/rules.mjs --rule live
const T = { jump: 0.3, crouch: -0.6, riseFast: 2.5, dropFast: 2, liftCalm: 3.5, liftQuick: 6, speedCut: 2.5, minVis: 0.5 };
class Euro {
  x = NaN; dx = 0;
  next(v, dt) {
    if (Number.isNaN(this.x)) return (this.x = v);
    const a = (c) => { const r = 2 * Math.PI * c * dt; return r / (r + 1); };
    this.dx += a(T.speedCut) * ((v - this.x) / dt - this.dx);
    return (this.x += a(T.liftCalm + T.liftQuick * Math.abs(this.dx)) * (v - this.x));
  }
}
const standingY = (seen, now) => { while (seen.length && now - seen[0][0] > 5000) seen.shift(); const ys = seen.map((s) => s[1]).sort((a, b) => a - b); return ys[Math.floor((ys.length - 1) * 0.3)]; };
// One body height followed like pose.ts follows the shoulders: lift in shoulder-widths above where they usually stand.
function follower() {
  const st = { y: NaN, seen: [] }, F = new Euro();
  return {
    reset() { st.y = NaN; st.seen.length = 0; F.x = NaN; F.dx = 0; },
    next(y, sw, now, dt) {
      st.seen.push([now, y]);
      const usual = standingY(st.seen, now);
      st.y = Number.isNaN(st.y) ? y : st.y + (usual - st.y) * Math.min(1, dt * 3);
      const lift = F.next((st.y - y) / sw, dt);
      return [lift, F.dx];
    },
  };
}
export default function replay(data, n, rule = 'live') {
  const airAt = [];
  for (let p = 0; p < n; p++) {
    const sh = follower(), hip = follower(); let last = 0;
    for (const r of data.readings) {
      const [t, , seat] = r; if (seat >= 0 && seat !== p) continue;
      const pl = r[4 + p], [on, , , , sw] = pl, b = pl.slice(5); // b: [x11,y11,v11, x12,y12,v12, x23,y23,v23, x24,y24,v24]
      const dt = Math.min(0.2, Math.max(1e-3, (t - last) / 1000)); last = t;
      if (!on || b.length < 12) { sh.reset(); hip.reset(); continue; }
      let [lift, v] = sh.next((b[1] + b[4]) / 2, sw, t, dt);
      const hipsSeen = b[8] >= T.minVis && b[11] >= T.minVis;
      const [hl, hv] = hipsSeen ? hip.next((b[7] + b[10]) / 2, sw, t, dt) : (hip.reset(), [NaN, NaN]);
      const tilt = Math.abs(b[1] - b[4]) / sw;
      if (rule.startsWith('mix') && hipsSeen && !Number.isNaN(hl)) { // body height: shoulders and hips together (arms and bends move only the shoulders)
        const w = parseFloat(rule.slice(4)) || 0.5; lift = lift * (1 - w) + hl * w; v = v * (1 - w) + hv * w;
      }
      let air = lift > T.jump || (lift > T.jump * 0.4 && v > T.riseFast), low = lift < T.crouch || (lift < T.crouch * 0.4 && v < -T.dropFast);
      if (rule === 'hips') { // the quick (intent) half of each rule needs the hips to go the same way, where they can be seen
        air = lift > T.jump || (lift > T.jump * 0.4 && v > T.riseFast && !(hv < 0.5));
        low = lift < T.crouch || (lift < T.crouch * 0.4 && v < -T.dropFast && !(hv > -0.5));
      }
      if (rule === 'tilt') { // …or the shoulders must be level: a sideways bend tips them
        air = lift > T.jump || (lift > T.jump * 0.4 && v > T.riseFast && tilt < 0.25);
        low = lift < T.crouch || (lift < T.crouch * 0.4 && v < -T.dropFast && tilt < 0.25);
      }
      if (rule.includes('g:')) { // g:<jump share>:<riseFast>:<duck share>:<dropFast>[:tilt] — the live rules with other numbers
        const [a, rise, c, drop, tl = 9] = rule.slice(rule.indexOf('g:') + 2).split(':').map(Number);
        air = lift > T.jump || (lift > T.jump * a && v > rise && tilt < tl);
        low = lift < T.crouch || (lift < T.crouch * c && v < -drop && tilt < tl);
      }
      const guard = +(rule.match(/land:(\d+)/)?.[1] ?? 0); // landing: no quick-duck for this many ms after being in the air (only a full crouch counts)
      if (air) airAt[p] = t; else if (guard && low && lift >= T.crouch && t - (airAt[p] ?? -1e9) < guard) low = false;
      pl[1] = air ? 1 : low ? -1 : 0; pl[2] = 0; pl.push(+lift.toFixed(3), +v.toFixed(3), +(hl ?? NaN).toFixed?.(3), +(hv ?? NaN).toFixed?.(3), +tilt.toFixed(3));
    }
  }
  Object.assign(data.tuning, { jump: 0.5, crouch: -0.5, riseFast: 99, dropFast: 99 });
}
