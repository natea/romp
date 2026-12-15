// The tracking lane's measuring rig: real footage of moving people is played to the real game as its webcam, and every
// tracker reading and every frame of the game is timed against what the people in the footage actually did.
//   node tools/gauntlet/people.mjs prep <clip> [variant]            → .gauntlet/refs/people/y4m/<clip>-<variant>.y4m
//   node tools/gauntlet/people.mjs run <clip> [variant] [--secs 60] [--n 1|2] [--out DIR] [--url URL]
//   … --feed video: the clip plays in a hidden <video> that is the camera (Chrome's file camera stalls on a busy machine)
//   node tools/gauntlet/people.mjs score <clip> [variant] --out DIR      → the same numbers again from a run's raw.json
// Variants of the same footage, so the labels hold for all of them: clean · dim (a dark, noisy, smeared room) ·
// near (too close: legs cut off at the knees) · fast (1.5× as quick) · small (half size: a child) · backlit (a bright window behind them) · away (the room is empty for 5 s in the middle, then they are back).
// Every frame carries its own number in a 12-bit stamp in the top-left corner; the page reads it back from the <video>,
// so each reading is tied to the exact frame it came from. Labels (by eye) are in people.json next to this file.
// The footage stays in .gauntlet/refs/people/, local only. Serves ./dist unless --url is given: `bun run build` first.
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
const MAIN = execFileSync('git', ['worktree', 'list', '--porcelain']).toString().split('\n')[0].slice(9), HERE = dirname(new URL(import.meta.url).pathname);
const PEOPLE = join(MAIN, '.gauntlet/refs/people'), LABELS = JSON.parse(readFileSync(join(HERE, 'people.json'))).clips;
const [cmd, clip = 'squats', ...rest] = process.argv.slice(2), opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i < 0 ? d : rest[i + 1]; };
const variant = rest[0] && !rest[0].startsWith('--') ? rest[0] : 'clean', sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const y4m = join(PEOPLE, 'y4m', `${clip}-${variant}.y4m`);
// The labels for this variant: the same moves, at the variant's own pace (fast plays the footage 1.5× as quick).
const SPEED = { fast: 1.5 }[variant] ?? 1;
const labels = () => { const L = LABELS[clip], k = (f) => Math.round(f / SPEED); return { ...L, frames: k(L.frames), moves: (L.moves ?? []).map((m) => ({ ...m, span: m.span?.map(k), squats: m.squats?.map(k), jumps: m.jumps?.map((j) => j.map(k)) })) }; };

const VARIANTS = {
  clean: '',
  dim: "lutyuv=y='val*0.3+8':u='128+(val-128)*0.55':v='128+(val-128)*0.55',noise=c0s=16:c0f=t+u:c1s=6:c1f=t+u,tmix=frames=2,",
  near: 'crop=iw*0.7:ih*0.7:iw*0.15:0,scale=1280:720,',
  fast: 'setpts=PTS/1.5,', // everything one and a half times as quick: a child's hop, a quick bob (labels scale with it)
  backlit: "lutyuv=y='if(gt(val\\,165)\\,255\\,val*0.33)':u='128+(val-128)*0.4':v='128+(val-128)*0.4',noise=c0s=10:c0f=t+u,", // a bright window behind: the room blown out, the person a dark shape
  small: 'scale=iw*0.5:ih*0.5,pad=1280:720:(ow-iw)/2:ih*0.55:color=0x9a948c,', // half the size in the picture: a child, or someone at the back of the room
  away: '', // built below: it needs the empty room
};
function prep() {
  const src = join(PEOPLE, `${clip}.mp4`), L = LABELS[clip];
  if (!existsSync(src)) throw Error(`no ${src}`);
  mkdirSync(join(PEOPLE, 'y4m'), { recursive: true });
  const stamp = Array.from({ length: 12 }, (_, k) => `drawbox=x=${4 + k * 20}:y=2:w=16:h=12:c=white:t=fill:enable='eq(mod(floor(n/${1 << k})\\,2)\\,1)'`).join(',');
  const tail = `fps=${L.fps},scale=1280:720,setsar=1,drawbox=x=0:y=0:w=246:h=16:c=black:t=fill,${stamp}`;
  if (variant === 'away') {
    // The empty room: the median of frames from all over the clip (people move; walls do not). From frame 40% to 40%+5s it is all there is.
    const plate = join(PEOPLE, 'y4m', `${clip}-plate.png`), from = Math.round(L.frames * 0.4), to = from + Math.round(L.fps * 5);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vf', `fps=${L.fps},select='not(mod(n\\,${Math.floor(L.frames / 41)}))',scale=1280:720,tmedian=radius=20`, '-fps_mode', 'vfr', '-update', '1', plate]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-loop', '1', '-i', plate, '-filter_complex', `[0:v]fps=${L.fps},scale=1280:720,setsar=1[a];[1:v]scale=1280:720,setsar=1[b];[a][b]overlay=enable='between(n\\,${from}\\,${to - 1})':shortest=1,${tail}`, '-frames:v', String(L.frames), '-pix_fmt', 'yuv420p', '-f', 'yuv4mpegpipe', y4m]);
    mp4();
    return console.log(y4m, `(empty from frame ${from} to ${to})`);
  }
  if (!(variant in VARIANTS)) throw Error(`variants: ${Object.keys(VARIANTS).join(' ')}`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vf', `${VARIANTS[variant]}${tail}`, '-frames:v', String(Math.round(L.frames / SPEED)), '-pix_fmt', 'yuv420p', '-f', 'yuv4mpegpipe', y4m]);
  mp4();
  console.log(y4m);
}

// The same frames as an mp4 (near-lossless, a keyframe every second), for `--feed video`.
const clipMp4 = y4m.replace(/\.y4m$/, '.mp4');
const mp4 = () => execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', y4m, '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', '-g', String(LABELS[clip].fps), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', clipMp4]);

// ---- in the page: everything is timed on its own clock and handed back at the end -----------------------------------------
function rig() {
  const P = (window.__probe = { stamps: [], readings: [], samples: [], marks: {}, errors: [] });
  const cv = new OffscreenCanvas(250, 16), g = cv.getContext('2d', { willReadFrequently: true });
  const watch = (video) => video.requestVideoFrameCallback(function seen(now, meta) {
    video.requestVideoFrameCallback(seen);
    try {
      g.drawImage(video, 0, 0, 250, 16, 0, 0, 250, 16);
      const px = g.getImageData(0, 0, 250, 16).data;
      let id = 0;
      for (let k = 0; k < 12; k++) if (px[(8 * 250 + 12 + k * 20) * 4 + 1] > 128) id |= 1 << k;
      P.stamps.push([meta.captureTime ?? meta.expectedDisplayTime ?? now, id]);
    } catch (e) { P.errors.push(String(e)); }
  });
  const hook = setInterval(() => {
    const v = [...document.querySelectorAll('video')].find((e) => e.srcObject), r = window.__romp;
    if (!v?.srcObject || !r) return;
    clearInterval(hook); watch(v);
    const pick = (pl) => [pl.present ? 1 : 0, +pl.lift.toFixed(3), +pl.liftV.toFixed(3), +pl.steer.toFixed(3), +(pl.frame?.sw ?? 0).toFixed(4), ...[11, 12, 23, 24].flatMap((k) => (pl.body?.[k] ?? [0, 0, 0]).map((v) => +v.toFixed(4)))]; // + raw shoulders and hips [x, y, vis], for replaying the rules offline
    r.listen.reading = (t, seat, frame) => P.readings.push([t, performance.now(), seat, frame, pick(r.players[0]), pick(r.players[1])]);
    P.tuning = { ...r.tuning };
  }, 5);
  let last = 0;
  requestAnimationFrame(function frame(now) {
    requestAnimationFrame(frame);
    const run = window.__run;
    const move = (m) => (/^(jump|fall)$/i.test(m) ? 'Jump' : /^(crouch|sitting)$/i.test(m) ? 'Sitting' : 'Running'); // the runner's own names for its moves change; these are what is scored
    P.samples.push([now, last ? now - last : 0, run ? run.runners.map((R) => [move(R.now), +R.x.toFixed(2)]) : null]);
    last = now;
  });
}

async function measure() {
  if (!existsSync(y4m)) throw Error(`no ${y4m}: run \`node tools/gauntlet/people.mjs prep ${clip} ${variant}\` first`);
  const { chromium } = createRequire(join(MAIN, '.gauntlet/'))('playwright-core');
  const L = labels(), n = +opt('n', Math.min(2, L.people)), secs = +opt('secs', 60), out = resolve(opt('out', `/tmp/romp-people-${clip}-${variant}-${process.pid}`));
  mkdirSync(out, { recursive: true });
  // Two measurements at a time on this machine at most (shared with play.mjs), or every number is a lie.
  let slot; const free = () => { if (slot) { try { rmdirSync(slot); } catch {} slot = undefined; } };
  while (!slot) { for (const k of [0, 1]) { const dir = join(MAIN, `.gauntlet/slot-${k}`); try { mkdirSync(dir); slot = dir; break; } catch { try { if (Date.now() - statSync(dir).mtimeMs > 6 * 60e3) rmdirSync(dir); } catch {} } } if (!slot) await sleep(1500); }
  process.on('exit', free); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
  let url = opt('url'), server;
  if (!url) {
    if (!existsSync('dist/index.html')) throw Error('no ./dist here: run `bun run build` first');
    const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
    server = spawn('node_modules/.bin/vite', ['preview', '--port', port, '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' }); process.on('exit', () => server.kill());
    url = `http://127.0.0.1:${port}`; for (let i = 0; i < 60; i++) { try { if ((await fetch(url)).ok) break; } catch {} await sleep(250); }
  }
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=metal', '--hide-scrollbars', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${y4m}`, ...(opt('chrome') ? opt('chrome').split(' ') : [])] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } }), p = await ctx.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(String(e))); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.addInitScript(rig);
  if (opt('store')) await p.addInitScript((kv) => { for (const pair of kv.split(',')) { const [k, v] = pair.split('='); localStorage.setItem(k, v); } }, opt('store')); // e.g. --store romp.look=camera
  const now = () => p.evaluate(() => performance.now()), marks = {};
  if (opt('feed') === 'video') {
    // The camera is the clip itself, playing in a hidden <video> and captured from it: Chrome's file-fed fake camera
    // stops for good when this machine is very busy (it does on an empty page too), a playing video does not.
    if (!existsSync(clipMp4)) mp4();
    await p.route('**/__clip.mp4', (r) => r.fulfill({ path: clipMp4, contentType: 'video/mp4' }));
    await p.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const v = Object.assign(document.createElement('video'), { src: '/__clip.mp4', muted: true, loop: true, playsInline: true });
        v.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none';
        document.documentElement.append(v); await v.play();
        return v.captureStream();
      };
    });
  }
  await p.goto(`${url}/?probe`);
  await p.waitForSelector('button:has-text("Start")'); marks.startShown = await now();
  await p.waitForTimeout(+opt('wait', 3000)); // a person reads the title for a moment before tapping Start
  await p.click('button:has-text("Start")'); marks.startPressed = await now();
  await p.waitForSelector('button.card', { timeout: 60000 }); marks.home = await now();
  await p.waitForFunction(() => window.__probe.readings.length > 0, null, { timeout: 30000 }); marks.firstReading = await p.evaluate(() => window.__probe.readings[0][1]);
  if (n === 2) await p.click('button:has-text("Together")');
  await p.waitForTimeout(1500);
  await p.click('button.card:has-text("Run")'); await p.waitForTimeout(400);
  await p.click('button.giant:has-text("Play")'); marks.play = await now();
  await p.waitForFunction(() => window.__run, null, { timeout: 30000 }); marks.scene = await now();
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.stage canvas')).visibility === 'visible', null, { timeout: 30000 }); marks.drawn = await now();
  await p.waitForTimeout(secs * 1000);
  const data = await p.evaluate(() => { const v = [...document.querySelectorAll('video')].find((e) => e.srcObject), t = v?.srcObject?.getVideoTracks()[0]; window.__probe.cam = { track: t?.readyState, muted: t?.muted, paused: v?.paused, ready: v?.readyState, time: v?.currentTime }; return window.__probe; });
  const [delegate, camera, model, boot] = await p.evaluate(() => [window.__romp.perf.delegate, window.__romp.track.camera, window.__romp.track.modelMs, window.__romp.track.boot]);
  await p.screenshot({ path: join(out, 'end.png') });
  writeFileSync(join(out, 'raw.json'), JSON.stringify({ marks, data }));
  await p.setContent(plot(L, marks, data)); await p.screenshot({ path: join(out, 'timeline.png') });
  await b.close(); server?.kill(); free();
  const result = score(L, n, marks, data, { delegate, camera, model: +model.toFixed(1), boot: Object.fromEntries(Object.entries(boot ?? {}).map(([k, v]) => [k, Math.round(v - marks.startPressed)])) });
  result.errors = [...new Set([...errors, ...data.errors])].slice(0, 5);
  writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1));
  console.log(out); console.log(JSON.stringify(result));
}

// ---- a picture: 20 s of player one's height (the tracker's lift) against what the person did ---------------------------
function plot(L, marks, data) {
  const t0 = marks.drawn + 2000, span = 20000, W = 1270, H = 420, y = (v) => H / 2 - v * 110, x = (t) => ((t - t0) / span) * W;
  let loop = 0, prev = -1; const pts = [];
  for (const r of data.readings) { const id = r[3]; if (id < 0) continue; if (id < prev - L.frames / 2) loop++; if (id !== prev) pts.push([loop * L.frames + id, r[0]]); prev = id; }
  const tOf = (f) => { const i = pts.findIndex(([g]) => g >= f); return i > 0 ? pts[i - 1][1] + ((f - pts[i - 1][0]) * (pts[i][1] - pts[i - 1][1])) / (pts[i][0] - pts[i - 1][0] || 1) : NaN; };
  const marksSvg = [];
  for (let k = 0; k <= loop; k++) for (const m of L.moves ?? []) {
    for (const [a, z] of m.jumps ?? []) { const xa = x(tOf(k * L.frames + a)), xz = x(tOf(k * L.frames + z)); if (xz > 0 && xa < W) marksSvg.push(`<rect x="${xa}" y="0" width="${Math.max(2, xz - xa)}" height="${H}" fill="#22c55e33"/>`); }
    for (const s of m.squats ?? []) { const xs = x(tOf(k * L.frames + s)); if (xs > 0 && xs < W) marksSvg.push(`<line x1="${xs}" x2="${xs}" y1="0" y2="${H}" stroke="#3b82f6" stroke-width="2" stroke-dasharray="5 4"/>`); }
  }
  const line = data.readings.filter((r) => r[0] > t0 && r[0] < t0 + span && (r[2] < 1)).map((r) => `${x(r[0]).toFixed(1)},${y(r[4][1]).toFixed(1)}`).join(' ');
  let was; const shown = [];
  for (const [t, , run] of data.samples) { const st = run?.[0]?.[0]; if (st && st !== was && t > t0 && t < t0 + span) shown.push(`<circle cx="${x(t)}" cy="${st === 'Jump' ? 18 : st === 'Sitting' ? H - 18 : H / 2}" r="7" fill="${st === 'Jump' ? '#22c55e' : st === 'Sitting' ? '#3b82f6' : '#a1a1aa'}"/>`); was = st; }
  const T = data.tuning;
  return `<body style="margin:0;background:#0b0b10"><svg width="${W}" height="${H + 30}" font-family="sans-serif">${marksSvg.join('')}
    <line x1="0" x2="${W}" y1="${y(T.jump)}" y2="${y(T.jump)}" stroke="#22c55e" stroke-opacity=".5"/><line x1="0" x2="${W}" y1="${y(T.crouch)}" y2="${y(T.crouch)}" stroke="#3b82f6" stroke-opacity=".5"/>
    <line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#52525b"/><polyline points="${line}" fill="none" stroke="#fde047" stroke-width="2.5"/>${shown.join('')}
    <text x="8" y="${H + 22}" fill="#d4d4d8" font-size="16">Yellow: how high the tracker says player one stands. Green bands: jumps and blue dashes: squats, labelled by eye. Dots: the runner on screen switching to jump (top), duck (bottom), run (middle). 20 s.</text></svg></body>`;
}

// ---- scoring ----------------------------------------------------------------------------------------------------------
const q = (xs, k) => { const s = [...xs].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * k))]) : null; };
function score(L, n, marks, data, info) {
  // Each reading names the frame it was tracked from (the stamp in the footage). Unwrap the loops, and every labelled
  // frame's capture moment follows by interpolating between the readings either side: exact where the camera ran
  // steadily, and still right where it stalled (Chrome's fake camera slows down when the machine is busy).
  let loop = 0, prev = -1; const pts = [];
  for (const r of data.readings) { const id = r[3]; if (id < 0) continue; if (id < prev - L.frames / 2) loop++; if (id !== prev) pts.push([loop * L.frames + id, r[0]]); prev = id; }
  pts.sort((a, b) => a[0] - b[0]);
  const at = (frame) => {
    let i = pts.findIndex(([f]) => f >= frame);
    if (i < 0) return pts.at(-1)[1] + ((frame - pts.at(-1)[0]) * (pts.at(-1)[1] - pts[0][1])) / (pts.at(-1)[0] - pts[0][0]); // past the last reading: at the clip's own pace
    if (i === 0) i = 1;
    const [f0, t0_] = pts[i - 1], [f1, t1_] = pts[i];
    return t0_ + ((frame - f0) * (t1_ - t0_)) / (f1 - f0 || 1);
  };
  const frameAt = (t) => { let i = pts.findIndex(([, ti]) => ti >= t); if (i < 0) i = pts.length - 1; if (i === 0) i = 1; const [f0, a] = pts[i - 1], [f1, b] = pts[i]; return f0 + ((t - a) * (f1 - f0)) / (b - a || 1); };
  const slope = (pts.at(-1)[1] - pts[0][1]) / (pts.at(-1)[0] - pts[0][0]), fit = 1000 / slope; // frames per second, as delivered
  // From "Go" (the countdown is 2 s of the warm-up) to the end — or to the moment the camera stopped, if it did. Chrome's
  // file-fed fake camera sometimes stops delivering frames for good on this (very busy) machine; nothing after that counts.
  const lastFrame = data.stamps.at(-1)?.[0] ?? Infinity, camStopped = data.samples.at(-1)[0] - lastFrame > 3000;
  const t0 = marks.drawn + 2000, t1 = camStopped ? lastFrame - 500 : data.samples.at(-1)[0];
  // When did the GAME show each move: the runner's state as drawn, frame by frame.
  const shown = Array.from({ length: n }, () => []);
  let was = [];
  for (const [t, , run] of data.samples) run?.forEach(([state], p) => { if (p < n && state !== was[p]) { if (was[p] !== undefined && t > t0) shown[p].push([t, state]); was[p] = state; } });
  // When did the TRACKER see it (same rules as pose.ts isAir / isLow, on the same readings).
  const T = data.tuning, air = (l, v) => l > T.jump || (l > T.jump * 0.4 && v > T.riseFast), low = (l, v) => l < T.crouch || (l < T.crouch * 0.4 && v < -T.dropFast);
  const seen = Array.from({ length: n }, () => ({ Jump: [], Sitting: [] }));
  const st = [{}, {}];
  for (const [t, , seat, , ...pl] of data.readings) pl.slice(0, n).forEach(([on, lift, v], p) => {
    if (seat >= 0 && seat !== p) return;
    const now = { Jump: on && air(lift, v), Sitting: on && low(lift, v) };
    for (const k of ['Jump', 'Sitting']) { if (now[k] && !st[p][k] && t > t0) seen[p][k].push(t); st[p][k] = now[k]; }
  });
  const loops = loop + 1, seam = (t) => { const f = (t - pts[0][1]) / slope + pts[0][0]; return f % L.frames < L.fps * 0.8 || f % L.frames > L.frames - L.fps * 0.2; };
  const people = (L.moves ?? []).slice(0, n).map((m, p) => {
    const want = [];
    for (let k = 0; k < loops; k++) {
      for (const s of m.squats ?? []) want.push({ kind: 'Sitting', from: at(k * L.frames + s), until: at(k * L.frames + s) + 1000 });
      for (const [up, down] of m.jumps ?? []) want.push({ kind: 'Jump', from: at(k * L.frames + up), until: at(k * L.frames + down) + 400 });
    }
    // `span` (frames): only this stretch of the clip is labelled for this person; moves outside it are neither asked nor false.
    const inSpan = (t) => { if (!m.span) return true; const f = frameAt(t) % L.frames; return f >= m.span[0] && f <= m.span[1]; };
    const judge = (list) => {
      list = list.filter(([t]) => inSpan(t));
      const live = want.filter((w) => w.from > t0 + 300 && w.until < t1), used = new Set(), res = { Jump: { asked: 0, caught: 0, ms: [] }, Sitting: { asked: 0, caught: 0, ms: [] } };
      for (const w of live) {
        const r = res[w.kind]; r.asked++;
        const hit = list.find(([t, s]) => s === w.kind && t >= w.from - 150 && t <= w.until && !used.has(t));
        if (hit) { used.add(hit[0]); r.caught++; r.ms.push(hit[0] - w.from); }
      }
      const extra = (k) => list.filter(([t, s]) => s === k && !used.has(t) && t > t0 + 300 && t < t1 && !seam(t) && !want.some((w) => w.kind === k && t >= w.from - 400 && t <= w.until + 600)).length;
      const out = {};
      for (const k of ['Jump', 'Sitting']) if (!m.ignore?.includes(k === 'Jump' ? 'jumps' : 'ducks')) out[k === 'Jump' ? 'jumps' : 'ducks'] = { caught: `${res[k].caught}/${res[k].asked}`, false: extra(k), ms: { p50: q(res[k].ms, 0.5), p90: q(res[k].ms, 0.9) } };
      return out;
    };
    const mine = data.readings.filter((r) => r[0] > t0 && (r[2] < 0 || r[2] === p) && r[4 + p][0] && inSpan(r[0]));
    const pinned = +(mine.filter((r) => Math.abs(r[4 + p][3]) > 0.9).length / Math.max(1, mine.length)).toFixed(3);
    return { pinned, game: judge(shown[p]), tracker: judge([...seen[p].Jump.map((t) => [t, 'Jump']), ...seen[p].Sitting.map((t) => [t, 'Sitting'])]) };
  });
  // Is everyone who is in the picture in the game? Share of readings in play where each seat had someone.
  const inPlay = data.readings.filter(([t]) => t > t0 && t < t1);
  const present = Array.from({ length: n }, (_, p) => +(inPlay.filter((r) => r[2] < 0 || r[2] === p).filter((r) => r[4 + p][0]).length / Math.max(1, inPlay.filter((r) => r[2] < 0 || r[2] === p).length)).toFixed(3));
  const readingMs = inPlay.filter((r) => r[2] <= 0).map((r) => r[1] - r[0]); // capture → reading in the page
  const span = (inPlay.at(-1)?.[1] - inPlay[0]?.[1]) / 1000, rate = +(inPlay.filter((r) => r[2] <= 0).length / span).toFixed(1);
  const dts = data.samples.filter(([t]) => t > t0 && t < t1).map((s) => s[1]), first = data.samples.filter(([t]) => t > marks.drawn - 50 && t < marks.drawn + 4000).map((s) => s[1]);
  // Away: the room is empty from 40% of the clip for 5 s. How soon does the game let go of the player, and how soon
  // after they are back is the player in the game again (the first reading that has them)?
  let away;
  if (variant === 'away') {
    const from = Math.round(L.frames * 0.4), to = from + Math.round(L.fps * 5), gone = [], back = [], ghosts = [];
    for (let k = 0; k <= loop; k++) {
      const a = at(k * L.frames + from), z = at(k * L.frames + to);
      if (!(a > t0 && z + 3000 < t1)) continue;
      const left = data.readings.find((r) => r[0] >= a && !r[4][0]), came = data.readings.find((r) => r[0] >= z && r[4][0]);
      if (left) gone.push(left[0] - a);
      if (came) back.push(came[0] - z);
      ghosts.push(+(data.readings.filter((r) => r[0] > a + 500 && r[0] < z && r[4][0]).length / Math.max(1, data.readings.filter((r) => r[0] > a + 500 && r[0] < z).length)).toFixed(2));
    }
    away = { leftAfterMs: gone.map(Math.round), backAfterMs: back.map(Math.round), seenInEmptyRoom: ghosts };
  }
  // The longest the tracker went quiet in its first 12 s: a frozen pointer on the home screen, the moment someone first stands there.
  const r0 = data.readings[0]?.[1] ?? 0, early = data.readings.filter((r) => r[1] < r0 + 12000);
  const stall = early.reduce((m, r, i) => (i ? Math.max(m, r[1] - early[i - 1][1]) : m), 0);
  return {
    clip: `${process.argv[3]}-${variant}`, scoredSecs: Math.round((t1 - t0) / 1000), camStoppedAt: camStopped ? Math.round((lastFrame - marks.drawn) / 1000) : undefined, firstStallMs: Math.round(stall), load1: +execFileSync('sysctl', ['-n', 'vm.loadavg']).toString().split(' ')[1], away, players: n, ...info, cameraFps: +fit.toFixed(1),
    people, present, readings: { perSecond: rate, captureToReading: { p50: q(readingMs, 0.5), p90: q(readingMs, 0.9) } },
    frames: { p50: q(dts, 0.5), p95: q(dts, 0.95), worst: q(dts, 1), over50: dts.filter((d) => d > 50).length, count: dts.length },
    start: { worstFrameFirst4s: q(first, 1), over50: first.filter((d) => d > 50).length },
    load: { startButton: Math.round(marks.startShown), cameraAndTracker: Math.round(marks.home - marks.startPressed), firstReading: Math.round(marks.firstReading - marks.startPressed), openToFirstReading: Math.round(marks.firstReading), playToScene: Math.round(marks.scene - marks.play), playToDrawn: Math.round(marks.drawn - marks.play) },
  };
}

// Score an earlier run again (new labels, new rules) from its raw.json: `people.mjs score <clip> [variant] --out DIR [--n 2]`.
// `--rules file.mjs`: replay the run's raw shoulders and hips through other jump/duck rules first (its default export
// rewrites each reading's lift so the scorer sees that rule's decisions; see tools/gauntlet/rules.mjs).
async function rescore() {
  const L = labels(), out = resolve(opt('out')), { marks, data } = JSON.parse(readFileSync(join(out, 'raw.json'))), n = +opt('n', Math.min(2, L.people));
  if (opt('rules')) (await import(resolve(opt('rules')))).default(data, n, opt('rule'));
  for (const kv of opt('tune', '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); data.tuning[k] = +v; } // --tune riseFast=2.5,dropFast=2: the same readings, other thresholds (tracker numbers only)
  console.log(JSON.stringify(score(L, n, marks, data, {})));
}
if (cmd === 'prep') prep(); else if (cmd === 'run') await measure(); else if (cmd === 'score') await rescore(); else console.log('usage: people.mjs prep|run|score <clip> [variant] …');
