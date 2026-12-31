// Price research — a second copy of the private folder in a private bucket.
//   KEEPER_FILE=… node tools/prices/bucket.mjs <folder> save             copies what is new
//   KEEPER_FILE=… node tools/prices/bucket.mjs <folder> watch 115        saves every 20 minutes, for 115 minutes
//   KEEPER_FILE=… node tools/prices/bucket.mjs <folder> contest          eight writers at once, five times: one may win
//   KEEPER_FILE=… node tools/prices/bucket.mjs <folder> check            counts, sizes and checksums of all files
//   KEEPER_FILE=… node tools/prices/bucket.mjs <empty folder> restore    brings everything back, checked
// The local folder is only read when saving. Nothing is ever deleted from the bucket, and a price file
// that is already there is never replaced by a different one. The bucket's own access stays inside
// Railway: this side only talks to the two services of keeper.mjs. KEEPER_FILE is a private file
// (chmod 600): { "saver": "https://…", "reader": "https://…", "key": "…" }, key = the signing key.
import { createHash, createPrivateKey, randomBytes, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { CHANGES } from './keeper.mjs';
import { openStore } from './store.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex');
export const MANIFEST = 'manifest.json.gz', PROBE = 'probe.json.gz', KEYS = 'worker/keys';        // the probe holds no prices; KEYS is of the nightly program (worker.mjs), and neither service here can read it

export function readAccess(path) {
  if (!path) throw new Error('KEEPER_FILE must name the file with the addresses and the signing key'); if (statSync(path).mode & 0o077) throw new Error('the keeper file must be readable by its owner only (chmod 600)');
  const a = JSON.parse(readFileSync(path, 'utf8')); for (const k of ['saver', 'reader', 'key']) if (!a[k]) throw new Error(`the keeper file has no ${k}`); for (const k of ['saver', 'reader']) if (!a[k].startsWith('https://')) throw new Error('the services must be reached over https'); return a;
}

export function openBucket({ saver, reader, key }, { fetch = globalThis.fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const own = createPrivateKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'pkcs8' });
  async function ask(role, method, what, body = null, was = '') {
    for (let tries = 1; ; tries++) {
      const at = now(), once = randomBytes(16).toString('hex'), hash = body ? sha(body) : ''; let r = null, b = null;
      try { r = await fetch((role === 'saver' ? saver : reader) + what, { method, body, redirect: 'error', signal: AbortSignal.timeout(120000), headers: { 'x-at': String(at), 'x-once': once, 'x-sha256': hash, 'x-was': was, 'x-sign': sign(null, Buffer.from([role, method, what, hash, was, at, once].join('\n')), own).toString('base64') } }); b = Buffer.from(await r.arrayBuffer()); if (r.ok) return b; } catch { r = null; }
      if (r?.status === 404 && role === 'reader' && /not there/.test(String(b))) return null; let why = ''; try { why = JSON.parse(b).error; } catch { /* not ours */ }
      if ((r && r.status < 500 && ![404, 425, 429].includes(r.status)) || tries >= 6) throw new Error(`the ${role} said ${r?.status ?? 'nothing'}${why ? `: ${why}` : ''} (${method} ${what})`); await sleep(1000 * 2 ** (tries - 1));
    }
  }
  const at = (n) => n.split('/').map(encodeURIComponent).join('/');
  return {
    get: (n) => ask('reader', 'GET', `/file/${at(n)}`),
    refused: async () => JSON.parse(await ask('reader', 'GET', '/refused')),
    sum: async (n) => { const b = await ask('reader', 'GET', `/sum/${at(n)}`); return b && JSON.parse(b); },
    // a changing file names the version it replaces
    async put(n, body, version = null) { const was = version ?? (CHANGES.has(n) || n === MANIFEST || n === PROBE ? (await this.sum(n))?.sha256 || '' : ''), r = JSON.parse(await ask('saver', 'PUT', `/file/${at(n)}`, body, was)); if (r.bytes !== body.length || r.sha256 !== sha(body)) throw new Error(`${n} did not arrive whole`); },
    async list() { const out = new Map(); for (let after = '', more = true; more;) { const r = JSON.parse(await ask('reader', 'GET', `/list${after ? `?after=${encodeURIComponent(after)}` : ''}`)); for (const [n, size] of r.files) out.set(n, size); more = r.more; if (more && !r.files.length) throw new Error('the list does not end'); after = r.files.at(-1)?.[0]; } return out; },
  };
}

export const filesIn = (root, dir = '') => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((f) => { const n = dir ? `${dir}/${f.name}` : f.name; return f.isDirectory() ? filesIn(root, n) : f.name.endsWith('.json.gz') ? [n] : []; }).sort();
export const each = async (l, f, n = 8) => { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < l.length) await f(l[i++]); })); };
const manifestOf = async (b) => { const m = await b.get(MANIFEST); return m ? JSON.parse(gunzipSync(m)) : {}; };       // name → [bytes, sha256]

export async function save(folder, bucket) {
  const { root } = openStore(folder), known = await manifestOf(bucket), there = await bucket.list(); if (!Object.keys(known).length && there.size) throw new Error('the bucket has files but no list of them: look before saving');
  let sent = 0, bytes = 0; const names = filesIn(root), queue = []; if (names.includes(MANIFEST)) throw new Error('that name is taken');
  for (const n of names) { const b = readFileSync(join(root, n)), h = sha(b), old = known[n]; if (old && old[1] === h && there.get(n) === b.length) continue; if (old && old[1] !== h && !CHANGES.has(n)) throw new Error(`${n} is different from the saved one: nothing was replaced`); queue.push(n); }
  await each(queue, async (n) => { const b = readFileSync(join(root, n)); await bucket.put(n, b); known[n] = [b.length, sha(b)]; sent++; bytes += b.length; });
  if (sent) await bucket.put(MANIFEST, gzipSync(JSON.stringify(known)));       // last: it only names files that arrived
  return { sent, bytes, files: Object.keys(known).length };
}
async function goThrough(bucket, one) {
  const known = await manifestOf(bucket), there = await bucket.list(), names = Object.keys(known), bad = []; if (!names.length) throw new Error('there is nothing saved');
  for (const n of there.keys()) if (n !== MANIFEST && n !== PROBE && n !== KEYS && !known[n]) bad.push(`${n}: not in the list`);
  await each(names, async (n) => { if (there.get(n) !== known[n][0] || !(await one(n, known[n]))) bad.push(`${n}: missing or changed`); });
  return { files: names.length, bytes: names.reduce((a, n) => a + known[n][0], 0), bad };
}
// against the saved list and against the local folder, every file of it. A file that changes while
// collecting may be newer here: `newer` names it, and after the last save (final) that is a failure too. The checksums are worked out by the read-only
// service from the files as they lie in the bucket; only numbers travel.
export async function check(folder, bucket, { final = false } = {}) {
  const { root } = openStore(folder), local = new Set(filesIn(root)), differs = [], newer = [], seen = new Set(), r = await goThrough(bucket, async (n, [bytes, hash]) => { const x = await bucket.sum(n); if (!x || x.bytes !== bytes || x.sha256 !== hash) return false; seen.add(n); if (local.has(n) && sha(readFileSync(join(root, n))) !== hash) (CHANGES.has(n) && !final ? newer : differs).push(n); return true; });
  const notSavedYet = [...local].filter((n) => !seen.has(n)).length; return { ...r, local: local.size, notSavedYet, newer, differs, whole: !r.bad.length && !differs.length && !newer.length && !notSavedYet };
}
export async function restore(folder, bucket) {
  const root = resolve(folder); if (existsSync(root) && readdirSync(root).length) throw new Error('restore only into an empty folder'); openStore(root);
  return goThrough(bucket, async (n, [bytes, hash]) => { const p = resolve(root, n), b = await bucket.get(n); if (!p.startsWith(`${root}/`)) throw new Error('a name may not leave the folder'); if (!b || b.length !== bytes || sha(b) !== hash) return false; mkdirSync(dirname(p), { recursive: true, mode: 0o700 }); writeFileSync(`${p}.part`, b, { mode: 0o600 }); renameSync(`${p}.part`, p); return true; });
}

// Does the real bucket let only one of several writers win? `writers` requests at the same moment, each
// naming the same version and carrying different content; what is saved must be the one winner's.
// refusedByStorage: the bucket said no, in the write. refusedByService: the service already saw a newer version.
export async function contest(bucket, { writers = 8, turns = 5 } = {}) {
  const out = []; for (let t = 0; t < turns; t++) {
    const was = (await bucket.sum(PROBE))?.sha256 || '', files = Array.from({ length: writers }, () => gzipSync(randomBytes(32))), said = await Promise.all(files.map((b) => bucket.put(PROBE, b, was).then(() => 'won', (e) => (/409: another request/.test(e.message) ? 'storage' : /409: the saved version/.test(e.message) ? 'service' : e.message))));
    const won = files.filter((_, i) => said[i] === 'won'), last = (await bucket.sum(PROBE)).sha256; out.push({ won: won.length, refusedByStorage: said.filter((x) => x === 'storage').length, refusedByService: said.filter((x) => x === 'service').length, savedIsWinner: won.length === 1 && sha(won[0]) === last });
  }
  return { turns: out, ok: out.every((x) => x.won === 1 && x.refusedByStorage + x.refusedByService === writers - 1 && x.savedIsWinner) };
}

// The schedule: a save at the start, then every 20 minutes, and one more at the end. A save that fails
// is told and tried again at the next turn; it never stops the collector, which is another program.
export const EVERY = 20;
export async function watch(folder, bucket, minutes, { now = Date.now, sleep = null, log = console.log, saving = save, stop = null } = {}) {
  const end = now() + minutes * 60000; let failed = 0, last = null, over = false; const ended = stop?.then(() => { over = true; }, () => { over = true; });
  for (;;) {
    const final = over; try { last = await saving(folder, bucket); failed = 0; log(`${new Date(now()).toISOString()} saved ${last.sent} new, ${last.files} files in all`); } catch (e) { failed++; log(`${new Date(now()).toISOString()} NOT saved (${failed} in a row): ${e.message}`); }
    const left = end - now(); if (left <= 0 || final) return { ...last, failed }; if (over) continue; const ms = Math.min(left, EVERY * 60000);
    if (sleep) await sleep(ms); else await new Promise((r) => { const t = setTimeout(r, ms); ended?.then(() => { clearTimeout(t); r(); }); });        // no timer is left behind
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.umask(0o077); const [folder, what, minutes] = process.argv.slice(2), act = { save, check, restore, watch, contest: (_, b) => contest(b) }[what]; if (!act) throw new Error('save, watch, check, restore or contest?');
  const r = await act(folder, openBucket(readAccess(process.env.KEEPER_FILE)), ...(what === 'watch' ? [Number(minutes) || 60] : [])); console.log(JSON.stringify(r)); if (r.bad?.length || r.differs?.length || r.failed || r.ok === false) process.exitCode = 1;
}
