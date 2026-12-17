// Runs one fresh blind judge on a packet, from outside the repo, so it cannot see our commit titles, branch, files or notes.
//   node tools/gauntlet/judge.mjs /tmp/ab-xxxx
// Prints the judge's whole answer and saves it as verdict.txt in the packet. One judge per packet: it refuses to run twice.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const dir = process.argv[2] && resolve(process.argv[2]), out = dir && join(dir, 'verdict.txt');
if (!dir || !existsSync(join(dir, 'JUDGE.md'))) { console.error('usage: judge.mjs <packet folder from packet.mjs>'); process.exit(1); }
if (existsSync(out)) { console.error(`already judged: ${out}. A second opinion needs a new packet on a different moment.`); process.exit(1); }
const r = spawnSync('claude', ['-p', `Read ${dir}/JUDGE.md and do what it says. Look only inside ${dir}.`, '--model', 'claude-opus-5-5', '--safe-mode', '--no-session-persistence', '--tools', 'Read,Bash', '--allowedTools', 'Read', 'Bash(ffmpeg *)', 'Bash(ls *)'], { cwd: dir, encoding: 'utf8', timeout: 9 * 60e3, stdio: ['ignore', 'pipe', 'pipe'] });
if (r.status !== 0 || !/WINNER:/.test(r.stdout)) { console.error('no verdict', r.error?.message ?? '', r.stdout, r.stderr); process.exit(1); }
writeFileSync(out, r.stdout); console.log(r.stdout);
