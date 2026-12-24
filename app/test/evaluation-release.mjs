// How the tests get a frozen method: the way anyone would have to. A temporary copy of the engine is
// given a release file and recorded prices (made up here), and is then used as it is. The real engine
// has no way to be told "this method is frozen", so it is never touched.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { freeze } from '../core/evaluation/freeze.mjs';
import { METHOD } from '../core/evaluation/method.mjs';
import { random } from '../core/evaluation/stats.mjs';
import { nextSession, secondsAt } from '../core/evaluation/time.mjs';

const CORE = new URL('../core/', import.meta.url), MINUTES = [575, 720], dirs = [], made = new Map();
process.on('exit', () => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

// 100 stocks, 340 sessions, prices at 09:35 and 12:00, each with the second it was traded
export function prices({ stocks = 100, sessions = 340, seed = 1, wild = () => 1 } = {}) {
  const r = random(seed), normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()), asOf = '2023-08-31', days = [asOf]; while (days.length <= sessions) days.push(nextSession(days.at(-1))); days.shift();
  const at = days.map((d) => MINUTES.map((m) => secondsAt(d, m) + 7)), symbols = Array.from({ length: stocks }, (_, i) => `P${i}`);
  return { track: 'swing', source: 'made up for the tests', universe: { id: 'made-up list', asOf, symbols }, stocks: symbols.map((symbol) => { let x = Math.log(50); const v = 0.02 * Math.exp(0.3 * normal()), step = (k, i) => { x += v * k * wild(i) * normal(); return +Math.exp(x).toFixed(6); }; return { symbol, sessions: days.map((day, i) => { const a = step(0.6, i), b = step(0.5, i); return { day, prices: { 575: [a, at[i][0]], 720: [b, at[i][1]] }, close: step(0.6, i) }; }) }; }) };
}
export const EVIDENCE = prices();

export async function engine({ frozenOn, finalCutoff, plan, tamper = () => {} }) {
  const key = JSON.stringify([frozenOn, finalCutoff, plan]), m = made.get(key) || freeze(METHOD, { frozenOn, finalCutoff, plan, evidence: EVIDENCE }), dir = mkdtempSync(join(tmpdir(), 'td-engine-')), own = join(dir, 'core/evaluation'); dirs.push(dir); made.set(key, m);
  mkdirSync(join(own, 'evidence'), { recursive: true }); cpSync(new URL('evaluation/', CORE), own, { recursive: true }); cpSync(new URL('calendar.mjs', CORE), join(dir, 'core/calendar.mjs')); writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  const files = { release: { frozenOn, finalCutoff, plan, evidence: 'made-up.json', seal: m.seal }, evidence: EVIDENCE }; tamper(files, own);
  writeFileSync(join(own, 'evidence/made-up.json'), JSON.stringify(files.evidence)); writeFileSync(join(own, 'release.mjs'), `export const RELEASE = ${JSON.stringify(files.release)};\n`);
  return { method: m, evaluate: (await import(pathToFileURL(join(own, 'verdict.mjs')))).evaluate };
}
