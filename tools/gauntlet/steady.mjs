// Plays Slice on a clock of its own, one exact 60th of a second at a time, with every dice roll seeded. Two builds given the
// same seed meet the same fruit, and the film is smooth however busy this machine is. It says nothing about speed: frame
// times come from play.mjs, which plays in real time.
//   node tools/gauntlet/steady.mjs [--dist DIR] [--seeds 1,2,3] [--bot quick|child] [--mode classic] [--film 20-32] [--out DIR]
// Prints, per seed, the seconds of play with no fruit on screen. --film a-b (seconds after "Go!") writes DIR/<seed>.mp4, 30 fps, silent, no piano strip.
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, rmdirSync, rmSync, writeFileSync, statSync, utimesSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
const MAIN = execFileSync('git', ['worktree', 'list', '--porcelain']).toString().split('\n')[0].slice(9);
const { chromium } = createRequire(join(MAIN, '.gauntlet/'))('playwright-core');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const dist = resolve(opt('dist', 'dist')), seeds = opt('seeds', '1').split(',').map(Number), bot = opt('bot', 'quick'), mode = opt('mode', ''), film = opt('film')?.split('-').map(Number), out = resolve(opt('out', `/tmp/steady-${process.pid}`));
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The same two places play.mjs uses, so this never spoils somebody else's frame times.
let slot; while (!slot) { for (const k of [0, 1]) { const dir = join(MAIN, `.gauntlet/slot-${k}`); try { mkdirSync(dir); slot = dir; break; } catch { try { if (Date.now() - statSync(dir).mtimeMs > 6 * 60e3) rmdirSync(dir); } catch {} } } if (!slot) await sleep(1500); }
const keep = setInterval(() => { try { utimesSync(slot, new Date(), new Date()); } catch {} }, 60e3);
process.on('exit', () => { try { rmdirSync(slot); } catch {} }); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const server = spawn('node_modules/.bin/vite', ['preview', '--outDir', dist, '--port', port, '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' }); process.on('exit', () => server.kill());
const url = `http://127.0.0.1:${port}`; for (let i = 0; i < 60; i++) { try { if ((await fetch(url)).ok) break; } catch {} await sleep(250); }
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=metal', '--hide-scrollbars', '--mute-audio'] });
const all = [];
for (const seed of seeds) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }), errors = []; p.on('pageerror', (e) => errors.push(String(e)));
  await p.addInitScript((seed) => {
    const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window), every = window.setInterval.bind(window), date0 = Date.now() - real();
    const dice = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    let held = null, id = 1; const frames = new Map(), timers = new Map(), now = () => held ?? real();
    performance.now = now; Date.now = () => Math.round(date0 + now());
    window.requestAnimationFrame = (f) => { frames.set(++id, f); return id; }; window.cancelAnimationFrame = (k) => void frames.delete(k);
    window.setTimeout = (f, ms = 0, ...a) => { timers.set(++id, { f, at: now() + (+ms || 0), a }); return id; };
    window.setInterval = (f, ms = 0, ...a) => { timers.set(++id, { f, at: now() + (+ms || 0), every: Math.max(1, +ms || 0), a }); return id; };
    window.clearTimeout = window.clearInterval = (k) => void timers.delete(k);
    const due = () => { for (const [k, t] of [...timers].sort((x, y) => x[1].at - y[1].at)) if (timers.has(k) && t.at <= now()) { if (t.every) t.at += t.every; else timers.delete(k); if (t.every && t.at < now()) t.at = now() + t.every; try { t.f(...t.a); } catch (e) { console.error(e); } } };
    const draw = () => { const q = [...frames.values()]; frames.clear(); for (const f of q) f(now()); };
    every(() => held === null && due(), 4); raf(function f() { if (held === null) { draw(); raf(f); } });
    const born = new WeakMap();
    window.hold = () => { held = real(); Math.random = dice(seed); window.__chance = dice(seed + 1000); window.botDice = dice(seed + 2000); };
    window.step = async (n) => { for (let i = 0; i < n; i++) { held += 1000 / 60; due(); await null; await null; await null; draw();
      for (const a of document.getAnimations()) { if (!born.has(a)) born.set(a, held); a.pause(); const end = a.effect?.getComputedTiming().endTime ?? 0, at = held - born.get(a); if (at >= end) a.finish(); else a.currentTime = at; }
      window.look?.(); } };
  }, seed);
  await p.goto(`${url}/?sim`); await p.click('button:has-text("Start")'); await p.waitForTimeout(900); await p.click('button.card:has-text("Slice")'); await p.waitForTimeout(600);
  if (mode) await p.click(`button:has-text("${mode[0].toUpperCase() + mode.slice(1)}")`);
  await p.click('button.giant:has-text("Play")'); await p.waitForFunction(() => window.__slice && window.__pc, null, { timeout: 60000, polling: 5 });
  await p.evaluate((bot) => {
    hold(); const wait = (ms) => new Promise((r) => setTimeout(r, ms)), dice = window.botDice, kid = bot === 'child';
    window.log = []; let t0 = null;
    window.look = () => { const big = document.querySelector('.hud.big')?.textContent, clock = document.querySelector('.hud.clock')?.textContent; if (t0 === null && big === 'Go!') t0 = performance.now(); window.goneBy = t0 === null ? -1 : (performance.now() - t0) / 1000;
      const up = window.__slice.pieces.filter((q) => q.state === 'whole' && Math.abs(q.y) < 4.9); if (t0 !== null) log.push([goneBy, up.filter((q) => q.kind !== 'bomb').length, up.filter((q) => q.kind === 'bomb').length, window.__slice.pieces.filter((q) => q.state === 'cut').length, +clock, document.querySelector('.hud.score')?.textContent, [...document.querySelectorAll('.pops span')].filter((e) => e.getAnimations().length).map((e) => e.textContent).join('|')]); };
    (async () => { for (;;) { // the same slicer as play.mjs; the child is slower to see, slower to swing and rests between swings
      await wait(60); const s = window.__slice, cam = window.__pc.root.findComponents('camera').find((c) => c.enabled && c.entity.enabled); if (!s || !cam || !document.querySelector('.stage')) continue;
      const at = (q) => { const v = cam.worldToScreen(q.whole.getPosition()); return [v.x, v.y]; }, box = document.querySelector('.stage').getBoundingClientRect();
      const good = s.pieces.filter((q) => q.state === 'whole' && q.kind !== 'bomb').map((q) => [q, ...at(q)]).filter(([, x, y]) => y > box.top + 40 && y < box.bottom - box.height * 0.25 && x > box.left && x < box.right); if (!good.length) continue;
      if (kid) await wait(220 + dice() * 180);
      const [g, x, y] = good[Math.floor(dice() * good.length)], mate = good.find(([q]) => q !== g), a = mate ? Math.atan2(mate[2] - y, mate[1] - x) : dice() * 6.3, L = mate ? Math.hypot(mate[2] - y, mate[1] - x) + 110 : 170;
      for (let k = 0; k <= 9; k++) { const u = -110 + (L + 110) * (k / 9); dispatchEvent(new PointerEvent('pointermove', { clientX: x + Math.cos(a) * u, clientY: y + Math.sin(a) * u })); await wait(kid ? 22 : 12); } await wait(kid ? 450 + dice() * 400 : 120 + dice() * 200);
    } })();
  }, bot);
  const cdp = await p.context().newCDPSession(p), shots = film && spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-pix_fmt', 'yuv420p', join(out, `${seed}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let at = -1; at < (film ? film[1] : mode ? 60 : 64.5); ) {
    const filming = film && at >= film[0]; at = await p.evaluate(async (n) => { await step(n); return document.querySelector('.stage') ? goneBy : 1e9; }, filming ? 2 : film && at > film[0] - 0.6 ? 2 : 20);
    if (filming) shots.stdin.write(Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95 })).data, 'base64'));
  }
  if (shots) { shots.stdin.end(); await new Promise((r) => shots.on('close', r)); }
  const log = await p.evaluate(() => window.log), play = log.filter((r) => r[0] >= 0 && (mode || r[4] > 0)), dt = 1 / 60, gaps = []; let run = 0;
  for (const r of [...play, [0, 1]]) { if (!r[1]) run += dt; else { if (run > 0.25) gaps.push(+run.toFixed(1)); run = 0; } }
  const share = (f) => +(play.filter(f).length * dt).toFixed(1), first = play.find((r) => r[1])?.[0] ?? -1, mean = (a, z) => { const q = play.filter((r) => r[0] >= a && r[0] < z); return +(q.reduce((s, r) => s + r[1], 0) / (q.length || 1)).toFixed(1); };
  const row = { seed, bot, secs: +(play.length * dt).toFixed(1), empty: share((r) => !r[1]), bare: share((r) => !r[1] && !r[3]), longest: Math.max(0, ...gaps), gapsOver1s: gaps.filter((g) => g >= 1).length, first: +first.toFixed(2), upPer10s: [0, 10, 20, 30, 40, 50].map((a) => mean(a, a + 10)), score: log.at(-1)?.[5], errors };
  all.push(row); console.log(JSON.stringify(row)); writeFileSync(join(out, `${seed}.json`), JSON.stringify({ row, log })); await p.close();
}
const avg = (k) => +(all.reduce((s, r) => s + r[k], 0) / all.length).toFixed(1);
console.log(JSON.stringify({ bot, seeds: all.length, empty: avg('empty'), bare: avg('bare'), longest: Math.max(...all.map((r) => r.longest)), out }));
await b.close(); server.kill(); clearInterval(keep); process.exit(0);
