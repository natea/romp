// Makes a blind A/B packet: our clip and a reference clip, cut to the same length and size, silent, under random letters.
//   node tools/gauntlet/packet.mjs <lane> <round> <ours.mp4|png> <reference.mp4|png> [--ours-at 5] [--ref-at 0] [--secs 12]
// Prints the packet folder (give the judge ONLY that) and writes the answer to .gauntlet/keys/<lane>-<round>.json. Read the key only after the verdict is in.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomInt } from 'node:crypto';
const MAIN = execFileSync('git', ['worktree', 'list', '--porcelain']).toString().split('\n')[0].slice(9);
const [lane, round, ours, ref, ...rest] = process.argv.slice(2), opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i < 0 ? d : rest[i + 1]; };
if (!ref) { console.error('usage: packet.mjs <lane> <round> <ours> <reference> [--ours-at s] [--ref-at s] [--secs n]'); process.exit(1); }
const dir = `/tmp/ab-${randomInt(1e9).toString(36)}`, secs = opt('secs', '12'), flip = randomInt(2) === 1, fit = 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1';
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir); mkdirSync(join(MAIN, '.gauntlet/keys'), { recursive: true });
copyFileSync(join(import.meta.dirname, 'JUDGE.md'), join(dir, 'JUDGE.md'));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
for (const [letter, file, at] of [[flip ? 'B' : 'A', ours, opt('ours-at', '5')], [flip ? 'A' : 'B', ref, opt('ref-at', '0')]]) {
  if (/\.(png|jpe?g)$/.test(file)) { ff('-i', file, '-vf', fit, '-frames:v', '1', '-map_metadata', '-1', join(dir, `${letter}.png`)); continue; }
  const clip = join(dir, `${letter}.mp4`); ff('-ss', at, '-t', secs, '-i', file, '-an', '-vf', `${fit},fps=30`, '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-map_metadata', '-1', clip);
  ff('-i', clip, '-vf', `fps=12/${secs},scale=640:-1,tile=3x4`, '-frames:v', '1', join(dir, `${letter}-overview.jpg`)); // the whole clip
  ff('-ss', String(secs / 3), '-i', clip, '-vf', 'fps=10,scale=640:-1,tile=3x3', '-frames:v', '1', join(dir, `${letter}-motion.jpg`)); // just under a second of it, to judge movement
  for (const k of [0.15, 0.5, 0.85]) ff('-ss', String(secs * k), '-i', clip, '-frames:v', '1', join(dir, `${letter}-full-${k * 100}.png`));
}
writeFileSync(join(MAIN, `.gauntlet/keys/${lane}-${round}.json`), JSON.stringify({ dir, ours: flip ? 'B' : 'A', reference: ref.split('/').pop() }));
console.log(dir);
console.error(`Judge it with: node tools/gauntlet/judge.mjs ${dir}   (not a subagent: those can see our commit titles)`);
