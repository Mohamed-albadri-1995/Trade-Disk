// Price research — one whole update: every step of nightly.mjs in its order, the collector in between, then every number anew and the report.
//   POLYGON_KEY_FILE=… node tools/prices/update.mjs <folder> <minutes> [new finds.csv]
// It may be stopped at any moment; the next update does what is left first. A report is only made when nothing planned is missing: until then
// the last one stays. The collecting runs here and needs little memory; each other step is a program of its own, whose memory is free again after it.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { METHOD } from '../../core/evaluation/method.mjs';
import { clock } from '../../core/evaluation/time.mjs';
import { client, readKey } from './client.mjs';
import { collect } from './collect.mjs';
import { addFinds } from './nightly.mjs';
import { openStore } from './store.mjs';

const here = (f) => fileURLToPath(new URL(f, import.meta.url)), day = (now) => clock(now / 1000).day;
// a step as its own program; what it says goes to the log, its last words into the error
export const program = (folder, log = console.log) => (file, ...args) => new Promise((done, fail) => {
  const p = spawn(process.execPath, ['--max-old-space-size=6000', here(file), folder, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|HOME|TMPDIR|NODE_\w+|\w+_PROXY)$/i.test(k) && !/AUTH|TOKEN|PASSWORD/i.test(k))) }); let last = '';      // only what a program needs to start: no key and no other secret
  p.stdout.on('data', (b) => String(b).trim().split('\n').filter(Boolean).forEach((l) => log(l.slice(0, 600)))); p.stderr.on('data', (b) => { last = (last + b).slice(-600); }); p.on('error', fail); p.on('close', (code) => (code === 0 ? done() : fail(new Error(`${args[0]}: ${last.trim().split('\n').filter((l) => /Error/.test(l)).at(-1) || last.trim().slice(-300) || `ended with ${code}`}`))));
});

// Is U a fair measure? That is asked of the time before the first find (ruler.mjs), so the answer stays the same from day to day. It is asked anew when the method is new
const newMethod = (store) => { const v = store.list('verdict').at(-1); return !store.has('ruler') || (v && store.read(`verdict/${v}`).method !== METHOD.version); };
export async function update({ store, api, run, minutes, csv = null, screeners = [], now = Date.now, log = console.log, collecting = collect, workers = Math.min(4, availableParallelism()), saved = async () => {}, whole = async () => {} }) {
  const end = now() + minutes * 60000, step = async (name) => { log(`${new Date(now()).toISOString().slice(11, 16)} ${name}`); await run('nightly.mjs', name); };
  // everything planned so far; what failed is asked once more. Stops the update if something stays missing
  const gather = async () => {
    for (let tries = 1; ; tries++) {
      const left = (end - now()) / 60000; if (left <= 0) throw Object.assign(new Error('the time is over; the next update goes on from here'), { paused: true });
      const s = await collecting({ store, api, minutes: left, now, log }); await saved(); if (s.status === 'finished') return; if (s.status === 'paused') throw Object.assign(new Error(`the time is over; ${s.left} things are left for the next update`), { paused: true });
      if (s.status === 'restricted' || tries >= 3) throw new Error(s.why || `${s.bad.length} things could not be collected: ${s.bad.slice(0, 3).map((x) => x.join(' ')).join('; ')}`);
    }
  };
  if (csv != null) log(`${addFinds(store, csv, day(now()), screeners)} new sightings`);
  await step('open'); await gather(); await step('names'); await step('details'); await gather(); await step('industries'); await step('match'); await step('records'); await gather(); await step('minutes'); await gather(); await step('earnings'); await saved();
  await whole();      // from here on the minutes of all stocks are read (worker.mjs brings them only now)
  // the numbers of the last update are thrown away and worked out again
  const all = (what) => { rmSync(join(store.root, what), { recursive: true, force: true }); return Promise.all(Array.from({ length: workers }, (_, i) => run('results.mjs', { measured: 'measure', ruler: 'ruler' }[what], `${i}/${workers}`))); };
  await all('measured'); if (newMethod(store)) { await all('ruler'); await run('results.mjs', 'ruler'); } await run('results.mjs', 'report'); await saved(); return { until: store.read('want').days.at(-1) };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.umask(0o077); const [folder, minutes, file] = process.argv.slice(2), store = openStore(folder);
  try { console.log(JSON.stringify(await update({ store, api: client({ key: readKey(process.env.POLYGON_KEY_FILE) }), run: program(folder), minutes: Number(minutes) || 60, csv: file ? readFileSync(file, 'utf8') : null }))); } catch (e) { console.error(e.message); process.exitCode = e.paused ? 2 : 1; }
}
