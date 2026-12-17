// Puts a lane's latest state on the live board (http://127.0.0.1:5180/gauntlet.html).
//   node tools/gauntlet/report.mjs <lane> '{"state":"Round 3: building","doing":"…","verdict":{"round":3,"winner":"ours|reference|tie","against":"Subway Surfers","gap":"…"},"image":"/path/to/shot.jpg"}'
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
const MAIN = execFileSync('git', ['worktree', 'list', '--porcelain']).toString().split('\n')[0].slice(9), dir = join(MAIN, '.gauntlet/lanes'), pub = join(MAIN, 'public/gauntlet');
const [lane, json] = process.argv.slice(2); mkdirSync(dir, { recursive: true }); mkdirSync(pub, { recursive: true });
if (lane) {
  const file = join(dir, `${lane}.json`), was = existsSync(file) ? JSON.parse(readFileSync(file)) : { lane, verdicts: [], ships: [] }, { verdict, ship, image, ...now } = JSON.parse(json ?? '{}');
  Object.assign(was, now, { updated: new Date().toISOString() }); if (verdict) was.verdicts.push(verdict); if (ship) was.ships.push({ at: was.updated, ...ship });
  if (image) { const name = `${lane}-${Date.now()}${extname(image)}`; copyFileSync(image, join(pub, name)); was.image = `/gauntlet/${name}`; was.first ??= was.image; }
  writeFileSync(`${file}.${process.pid}`, JSON.stringify(was, null, 1)); renameSync(`${file}.${process.pid}`, file);
}
const lanes = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f)))), tmp = join(MAIN, `public/.status-${process.pid}`);
writeFileSync(tmp, JSON.stringify({ updated: new Date().toISOString(), lanes })); renameSync(tmp, join(MAIN, 'public/gauntlet-status.json'));
