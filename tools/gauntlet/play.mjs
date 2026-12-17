// Plays the real game with scripted hands, body and MIDI piano, and records what a player would see and hear.
//   node tools/gauntlet/play.mjs <scene> [--secs 30] [--out DIR] [--url URL] [--skill "3-note chords"] [--pace Fast] [--miss 0.1] [--world 1280x720] [--webcam person.y4m]
// Scenes: duel · run · run2 (two runners) · slice · slice2 · menus (stills of every screen, frame times of title, home, duel set-up and results) · smoke (a few seconds of each game; exits 1 on any error)
// Output in DIR: play.mp4 (with sound), sheet.jpg (one frame every few seconds), moments/*.jpg (the exact frames of jumps, ducks, cuts, crashes), stats.json.
// Serves ./dist of the current folder unless --url is given, so run `bun run build` first.
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, rmdirSync, writeFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
const MAIN = execFileSync('git', ['worktree', 'list', '--porcelain']).toString().split('\n')[0].slice(9);
const { chromium } = createRequire(join(MAIN, '.gauntlet/'))('playwright-core');
const [scene = 'duel', ...rest] = process.argv.slice(2), opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i < 0 ? d : rest[i + 1]; };
const secs = +opt('secs', 30), out = resolve(opt('out', `/tmp/romp-${scene}-${process.pid}`)), [W, H] = opt('world', '1280x720').split('x').map(Number), webcam = opt('webcam');
mkdirSync(join(out, 'moments'), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Only two recordings at a time on this machine, or every frame rate is a lie.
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
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=metal', '--auto-accept-this-tab-capture', '--hide-scrollbars', ...(webcam ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${resolve(webcam)}`] : [])] });
const p = await b.newPage({ viewport: { width: W, height: H } }), errors = [];
p.on('pageerror', (e) => errors.push(String(e))); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await p.addInitScript(() => {
  const port = { id: 'k1', name: 'Piano', manufacturer: 'x', type: 'input', state: 'connected', connection: 'closed', version: '1', onmidimessage: null, onstatechange: null, async open() { this.connection = 'open'; return this; }, async close() { return this; } };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['k1', port]]), outputs: new Map(), onstatechange: null, sysexEnabled: false });
  window.send = (...d) => port.onmidimessage?.({ data: new Uint8Array(d), timeStamp: performance.now(), target: port });
  const real = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...r) { if (to instanceof AudioDestinationNode) { window.heard ??= this.context.createMediaStreamDestination(); real.call(this, window.heard); } return real.call(this, to, ...r); };
});
const still = (name) => p.screenshot({ path: join(out, `${name}.png`) });
const open = async () => { await p.goto(`${url}/${webcam ? '?probe' : '?sim'}`); await p.click('button:has-text("Start")'); await p.waitForTimeout(webcam ? 4000 : 900); };
const brief = async (game) => {
  if (game === 'duel') { await p.click('button.card:has-text("Duel")'); await p.waitForTimeout(600); // the musician (player 2) picks what to practise, the runner (player 1) the pace
    await p.locator('.duel-set').nth(1).click(); await p.locator(`.sheet .opts button:has-text("${opt('skill', '3-note chords')}")`).first().click(); await p.click('.sheet button:has-text("Done")');
    await p.locator('.duel-set').nth(0).click(); await p.click('.sheet .tabs button:has-text("Running")'); await p.locator(`.sheet .opts button:has-text("${opt('pace', 'Fast')}")`).last().click(); await p.click('.sheet button:has-text("Done")');
  } else { if (game.endsWith('2')) await p.click('button:has-text("Together")'); await p.click(`button.card:has-text("${game.startsWith('run') ? 'Run' : 'Slice'}")`); await p.waitForTimeout(600); }
};
// The players. Human-ish: they react late, they vary, and with --miss they get things wrong.
const players = (miss) => p.evaluate((miss) => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), keys = {}; window.seen = []; window.frames = [];
  const key = (k, on) => { if (!!keys[k] === on) return; keys[k] = on; dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key: k })); };
  const note = (what) => seen.push({ what, at: performance.now() - (window.T0 ?? performance.now()) });
  // On the beat? Each time an obstacle of the duel reaches its runner, or a note its keys: how far from the band's beat, in ms, by the sound clock.
  window.onbeat = []; const was = new WeakMap(); let due; const watch = () => { const r = window.__run, s = window.__sound, m = s?.music(), c = s?.ctx(); if (!r?.cue || !m?.style?.follow || !c) return; const beat = 60 / m.style.bpm, at = c.currentTime - (c.outputLatency || c.baseLatency || 0) - m.start, mark = (what, ago) => { const x = (at - ago) / beat; onbeat.push({ what, ms: Math.round((x - Math.round(x)) * beat * 1000) }); };
    for (const x of r.things[0]) { const p = was.get(x); if (p && p.z < 0 && x.z >= 0 && x.z > p.z) mark('obstacle', (x.z / (x.z - p.z)) * (at - p.at)); was.set(x, { z: x.z, at }); }
    const q = r.cue(), row = r.way.upcoming()[0]; if (due && due.row === row && due.v > 0 && q.due <= 0) mark('note', -q.due); due = { row, v: q.due }; };
  let last = 0; const f = (t) => { watch(); if (last && window.T0) frames.push(t - last); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f);
  let busy = false, lane = 0, fumble = new WeakMap();
  setInterval(async () => { // the pianist: plays what the cubes ask for, when they reach the keys, a little early or late
    const cue = window.__run?.cue?.(); if (!cue || busy || cue.done || !document.querySelector('.stage')) return;
    const row = __run.way.upcoming()[0]; if (!row || row.bot === 1 || ('row' in cue && cue.row !== row)) return; // (for a frame after a row has passed, the cue is still the old one)
    if (row.bot === undefined) { row.bot = Math.random() < miss ? 1 : (Math.random() - 0.4) * 0.3; } if (row.bot === 1 || cue.due > row.bot + cue.apart) return;
    busy = true; row.bot = 1; note(`piano ${cue.action}`); const hop = cue.action === 'jump' || cue.action === 'duck';
    for (const n of cue.notes) { send(0x90, n, 75 + Math.random() * 25); await wait(cue.apart ? cue.apart * 1000 : 8 + Math.random() * 10); } await wait(hop ? 700 : 500); for (const n of cue.notes) send(0x80, n, 0); await wait(40); busy = false;
  }, 25);
  setInterval(() => { // the runner(s)
    const r = window.__run; if (!r || !document.querySelector('.stage')) return; const solid = (x) => ['barrels', 'beam', 'crates'].includes(x.kind);
    const live = r.things[0].filter((x) => x.live && !x.taken.length && x.z < 1).sort((a, b) => b.z - a.z), th = live.find(solid), coin = live.find((x) => !solid(x)); if (th && !fumble.has(th)) fumble.set(th, Math.random() < miss);
    const near = th && !fumble.get(th) ? th.z : -99, up = near > -6.5 && th.kind === 'barrels', down = near > -7 && th.kind === 'beam';
    if (up && !keys.ArrowUp) note('jump'); if (down && !keys.ArrowDown) note('duck'); key('ArrowUp', up); key('ArrowDown', down);
    const aim = th?.kind === 'crates' && near > -24 ? [0, -1, 1].find((l) => !th.lanes.includes(l)) : coin && coin.z > -22 && (!th || th.z < coin.z) ? coin.lanes[0] : lane; if (aim !== lane && aim !== undefined) { lane = aim; note('lane'); } key('ArrowLeft', lane === -1); key('ArrowRight', lane === 1);
  }, 16);
  (async () => { for (;;) { // the slicer: one quick swipe at a time
    await wait(60); const s = window.__slice, cam = window.__pc?.root.findComponents('camera').find((c) => c.enabled && c.entity.enabled); if (!s || !cam || !document.querySelector('.stage')) continue;
    const at = (q) => { const v = cam.worldToScreen(q.whole.getPosition()); return [v.x, v.y]; }, box = document.querySelector('.stage').getBoundingClientRect();
    const all = s.pieces.filter((q) => q.state === 'whole').map((q) => [q, ...at(q)]).filter(([, x, y]) => y > box.top + 40 && y < box.bottom - box.height * 0.25 && x > box.left && x < box.right), good = all.filter(([q]) => q.kind !== 'bomb'); if (!good.length) continue;
    const [g, x, y] = good[Math.floor(Math.random() * good.length)], mate = good.find(([q]) => q !== g), a = mate ? Math.atan2(mate[2] - y, mate[1] - x) : Math.random() * 6.3, L = mate ? Math.hypot(mate[2] - y, mate[1] - x) + 110 : 170; note('cut');
    for (let k = 0; k <= 9; k++) { const u = -110 + (L + 110) * (k / 9); dispatchEvent(new PointerEvent('pointermove', { clientX: x + Math.cos(a) * u, clientY: y + Math.sin(a) * u })); await wait(12); } await wait(120 + Math.random() * 200);
  } })();
}, miss);
const go = async () => { await p.click('button.giant:has-text("Play")'); await p.waitForFunction(() => window.__run || window.__slice, null, { timeout: 20000 }); };

let stats = { scene, secs, size: `${W}x${H}` };
// Frame times of whatever is on screen now, for `ms`: the menus have to hold 60 fps too (p95 at or under 17 ms, nothing over 50 ms).
const frameTimes = (ms) => p.evaluate((ms) => new Promise((done) => {
  const d = []; let last = 0; const t0 = performance.now();
  requestAnimationFrame(function f(t) { if (last) d.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else { const s = [...d].sort((a, b) => a - b), at = (q) => +(s[Math.floor(s.length * q)] ?? 0).toFixed(1); done({ p50: at(0.5), p95: at(0.95), worst: +(s.at(-1) ?? 0).toFixed(1), over25: s.filter((x) => x > 25).length, over50: s.filter((x) => x > 50).length, count: s.length }); } });
}), ms);
if (scene === 'menus') {
  const menuFrames = (stats.menuFrames = {});
  await p.goto(`${url}/?sim`); await p.waitForTimeout(900); await still('0-title'); menuFrames.title = await frameTimes(3000); await p.click('button:has-text("Start")'); await p.waitForTimeout(1200); await still('1-home'); menuFrames.home = await frameTimes(3000);
  await p.click('button:has-text("Together")'); await p.waitForTimeout(700); await still('2-home-together');
  await p.click('button.card:has-text("Duel")'); await p.waitForTimeout(900); await still('3-duel-setup'); menuFrames.duelSetup = await frameTimes(3000); await p.locator('.duel-set').nth(1).click(); await p.waitForTimeout(500); await still('4-duel-options');
  for (const [k, g] of [['5', 'run'], ['6', 'slice']]) { await open(); await brief(g); await p.waitForTimeout(500); await still(`${k}-${g}-brief`); }
  await players(0.1); await go(); await p.waitForTimeout(6000); await p.keyboard.press('Escape'); await p.waitForTimeout(500); await still('7-paused'); await p.click('text=Keep playing'); await p.waitForFunction(() => !document.querySelector('.stage'), null, { timeout: 110000 }); await p.waitForTimeout(600); await still('8-results-arriving'); menuFrames.results = await frameTimes(3500); await still('9-results');
  execFileSync('sh', ['-c', `ffmpeg -v error -y -pattern_type glob -i '${out}/?-*.png' -vf scale=640:-1,tile=4x3 -frames:v 1 ${out}/sheet.jpg`]);
} else if (scene === 'smoke') {
  for (const g of ['duel', 'run', 'run2', 'slice']) { await open(); await p.evaluate(() => { window.T0 = performance.now(); }); await players(0); await brief(g); await go(); await p.waitForTimeout(9000); stats[g] = await p.evaluate(() => ({ events: seen.length, scores: [...document.querySelectorAll('.hud.score')].map((e) => e.textContent) })); await still(g); if (!stats[g].events) errors.push(`${g}: the players never found anything to do (are __run / __slice still there?)`); }
} else {
  await open(); await brief(scene); if (!webcam) await players(+opt('miss', 0.05));
  const grab = p.evaluate(async (ms) => {
    const s = await navigator.mediaDevices.getDisplayMedia({ preferCurrentTab: true, video: { width: innerWidth, height: innerHeight, frameRate: 60 }, audio: false });
    while (!window.__run && !window.__slice) await new Promise((r) => setTimeout(r, 10));
    const rec = new MediaRecorder(new MediaStream([...s.getVideoTracks(), ...(window.heard?.stream.getAudioTracks() ?? [])]), { mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: 16e6 }), parts = [];
    rec.ondataavailable = (e) => parts.push(e.data); rec.start(500); window.T0 = performance.now(); await new Promise((r) => setTimeout(r, ms)); await new Promise((r) => { rec.onstop = r; rec.stop(); }); window.blob = new Blob(parts);
  }, secs * 1000);
  await go(); await p.evaluate(() => window.__sound?.startMeter()); await grab;
  Object.assign(stats, await p.evaluate(() => { const s = [...(window.frames ?? [])].sort((a, b) => a - b), at = (q) => +(s[Math.floor(s.length * q)] ?? 0).toFixed(1); return { frameMs: { p50: at(0.5), p95: at(0.95), p99: at(0.99), worst: at(0.9999), over25: s.filter((x) => x > 25).length, count: s.length, slowAt: frames.reduce((a, x, i) => (x > 50 ? [...a, `${(frames.slice(0, i).reduce((q, y) => q + y, 0) / 1000).toFixed(1)}s:${Math.round(x)}ms`] : a), []).slice(0, 12) }, scores: [...document.querySelectorAll('.hud.score')].map((e) => e.textContent), duel: window.__run?.way ? { ...window.__run.d } : undefined, offBeat: ['obstacle', 'note'].map((k) => { const v = (window.onbeat ?? []).filter((x) => x.what === k).map((x) => x.ms), a = v.map(Math.abs).sort((x, y) => x - y); return { what: k, count: v.length, medianMs: a[a.length >> 1], worstMs: a[a.length - 1], ms: v }; }), seen: window.seen }; }));
  const [dl] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'x.webm'; a.click(); })]); await dl.saveAs(join(out, 'raw.webm'));
  const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]); ff('-i', join(out, 'raw.webm'), '-vf', 'fps=60', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', join(out, 'play.mp4')); rmSync(join(out, 'raw.webm'));
  ff('-i', join(out, 'play.mp4'), '-vf', `fps=12/${secs},scale=640:-1,tile=4x3`, '-frames:v', '1', join(out, 'sheet.jpg'));
  const n = {}; for (const s of stats.seen ?? []) { n[s.what] = (n[s.what] ?? 0) + 1; if (n[s.what] > 3 || s.at > secs * 1000 - 900) continue; try { ff('-ss', (s.at / 1000 + 0.05).toFixed(2), '-i', join(out, 'play.mp4'), '-vf', 'fps=8,scale=640:-1,tile=3x2', '-frames:v', '1', join(out, 'moments', `${s.what.replace(' ', '-')}-${n[s.what]}.jpg`)); } catch { /* past the end of a capture cut short on a busy machine */ } }
  ff('-i', join(out, 'play.mp4'), '-filter_complex', 'showspectrumpic=s=1400x500:legend=1', join(out, 'sound.png'));
  const heard = await p.evaluate(() => window.__sound && { log: window.__sound.log, meter: window.__sound.meter, now: window.__sound.ctx()?.currentTime, latency: [window.__sound.ctx()?.baseLatency, window.__sound.ctx()?.outputLatency] }); if (heard) writeFileSync(join(out, 'sound.json'), JSON.stringify(heard)); // what the band and the piano played, note by note (src/audio.ts, ?sim)
  stats.loudness = execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -i '${join(out, 'play.mp4')}' -af ebur128 -f null - 2>&1 | grep -E '^ +(I|LRA|Peak):' | tr -s ' ' | tr '\\n' ' '`]).toString().trim(); stats.counts = n; delete stats.seen;
}
stats.errors = [...new Set(errors)]; writeFileSync(join(out, 'stats.json'), JSON.stringify(stats, null, 2)); console.log(out); console.log(JSON.stringify(stats));
await b.close(); server?.kill(); free(); process.exit(scene === 'smoke' && errors.length ? 1 : 0);
