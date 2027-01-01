// Price research — the private folder. Prices are licensed for individual use, and this repository
// is public, so the folder may never be inside a git checkout. Nothing here reads or writes a database.
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { NAME } from './keeper.mjs';

export function openStore(folder) {
  if (!folder) throw new Error('say where the private folder is');
  const root = resolve(folder);
  for (let d = root; ; d = dirname(d)) { if (existsSync(join(d, '.git'))) throw new Error('prices must be kept outside every git folder'); if (d === dirname(d)) break; }
  mkdirSync(root, { recursive: true, mode: 0o700 }); chmodSync(root, 0o700);
  const at = (name) => { const p = resolve(root, name); if (!p.startsWith(root + '/')) throw new Error('a name may not leave the folder'); return p; }, file = (name) => at(`${name}.json.gz`);
  return {
    root,
    has: (name) => existsSync(file(name)),
    read: (name) => JSON.parse(gunzipSync(readFileSync(file(name)))),
    // written beside it first, so a stopped run never leaves half a file. Only kinds that the private bucket takes too
    write(name, value) { const p = file(name); if (!NAME.test(`${name}.json.gz`)) throw new Error(`${name}: the private bucket knows no such kind of file (keeper.mjs)`); mkdirSync(dirname(p), { recursive: true, mode: 0o700 }); writeFileSync(`${p}.part`, gzipSync(JSON.stringify(value)), { mode: 0o600 }); renameSync(`${p}.part`, p); },
    list: (dir) => { const p = at(dir); return existsSync(p) ? readdirSync(p).filter((f) => f.endsWith('.json.gz')).map((f) => f.slice(0, -8)).sort() : []; },
  };
}
// file names cannot tell BFa from BFA on every disk, nor hold every sign
export const safe = (ticker) => ticker.replace(/[^A-Z0-9]/g, (c) => `_${c.charCodeAt(0).toString(16)}`);
// A file is written once. What is needed of another time goes into a second file, "LOVE 2025-10-01": no ticker has a space
export const again = (ticker, day) => safe(`${ticker} ${day}`);
export const kept = (store, dir) => { const by = Map.groupBy(store.list(dir), (f) => f.split('_20')[0]); return (ticker) => (by.get(safe(ticker)) || []).map((f) => store.read(`${dir}/${f}`)); };

// Bars as columns, with the minutes since the first bar: about a tenth of the size.
export const pack = (rows) => ({ t0: rows[0]?.t ?? null, m: rows.map((b) => (b.t - rows[0].t) / 60000), o: rows.map((b) => b.o), h: rows.map((b) => b.h), l: rows.map((b) => b.l), c: rows.map((b) => b.c), v: rows.map((b) => b.v) });
export const unpack = (p) => p.m.map((m, i) => ({ t: p.t0 / 1000 + m * 60, o: p.o[i], h: p.h[i], l: p.l[i], c: p.c[i], v: p.v[i] }));
