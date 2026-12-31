// Price research — the program that runs by itself every night, in the private project, beside the bucket:
//   node tools/prices/worker.mjs
// It brings the archive from the bucket to its own disk (which is empty again afterwards), takes the new finds from the tool, lets update.mjs do the
// whole update, and saves what is new, every 20 minutes and at the end, in the bucket and in a second one. With nothing new it ends at once.
//   S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ID, S3_SECRET      the archive; COPY_ENDPOINT, COPY_BUCKET, … the second copy. Railway puts them in as references
//   TOOL_URL                                                 address of the tool (api/evaluation.mjs)
//   FOLDER, MINUTES                                          where to work, and for how long at most
// Its own keys are made at the first start. The private halves stay in the bucket, under a name that no service gives out. It prints the public
// halves, because the tool has to know them. Nothing else about any key is ever printed, and the price key only lives in its memory.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { newKeys, signed, unseal } from '../../core/sealed.mjs';
import { METHOD } from '../../core/evaluation/method.mjs';
import { clock } from '../../core/evaluation/time.mjs';
import { KEYS, MANIFEST, PROBE, each, filesIn } from './bucket.mjs';
import { SHARED, client } from './client.mjs';
import { beside, lastFinished } from './collect.mjs';
import { NAMES } from './finds.mjs';
import { CHANGES } from './keeper.mjs';
import { openS3 } from './s3.mjs';
import { openStore } from './store.mjs';
import { program, update } from './update.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex'), json = (b) => JSON.parse(gunzipSync(b)), EVERY = 20 * 60000, AT_ONCE = 16;

export async function keysOf(s3) { const had = await s3.get(KEYS); if (had) return JSON.parse(had.bytes); const k = newKeys(); return (await s3.put(KEYS, Buffer.from(JSON.stringify(k)))) ? k : keysOf(s3); }

// a bucket as it is now: `known` = its own list of what was saved whole, name → [bytes, sha256]; `tags` = the version of each file that changes
export async function see(s3) { const m = await s3.get(MANIFEST), there = await s3.list(); return { s3, known: m ? json(m.bytes) : {}, there, tags: new Map([...there].filter(([n]) => CHANGES.has(n)).map(([n, x]) => [n, x.tag])) }; }

// What can be worked out again is never kept in a bucket. Of the report's old pages only the names are needed here, and the summaries give those;
// the parts of a page without its summary come too, so that a half-saved page is not made a second time under the same name
const AGAIN = /^(measured|ruler)\//, version = (n) => n.replace(/_(summary|[a-z0-9]+_\d+)\.json\.gz$/, '');
// The minutes themselves (parts/) are nearly the whole archive, and only the calculation at the end reads them. Without `all` they stay away, so that the
// hours of collecting need little room; only those of a stock that is not complete come at once, because the collector goes on from them.
// What is in the folder already is not brought again: it may be newer
export async function bring(root, { s3, known, there }, { all = true } = {}) {
  const later = (n) => !all && n.startsWith('parts/') && there.has(`minutes/${n.split('/')[1]}.json.gz`);
  for (const n of Object.keys(known)) if (!there.has(n)) throw new Error(`${n} was saved and is gone`);
  const whole = new Set([...there.keys()].filter((n) => n.endsWith('_summary.json.gz')).map(version)), names = [...there.keys()].filter((n) => n.endsWith('.json.gz') && n !== MANIFEST && n !== PROBE && !AGAIN.test(n) && !(n.startsWith('page/') && !n.endsWith('_summary.json.gz') && whole.has(version(n))) && !later(n) && !existsSync(resolve(root, n))); let bytes = 0;
  await each(names, async (n) => {
    const p = resolve(root, n), b = (await s3.get(n))?.bytes; if (!p.startsWith(`${root}/`)) throw new Error('a name may not leave the folder'); if (!b) throw new Error(`${n} is gone`);
    if (known[n] && !CHANGES.has(n)) { if (b.length !== known[n][0] || sha(b) !== known[n][1]) throw new Error(`${n} is not as it was saved`); } else json(b);       // saved, but the program was stopped before it could note it: whole if it can be read
    mkdirSync(dirname(p), { recursive: true, mode: 0o700 }); writeFileSync(p, b, { mode: 0o600 }); bytes += b.length;
  }, AT_ONCE); return { files: names.length, bytes };
}

// Saves what is new. The files that change are read first and written last, `current` after all others: it never names a page that is not there yet
export async function keep(root, to) {
  const read = (n) => readFileSync(join(root, n)), order = (n) => (n === 'current.json.gz' ? 1 : 0), changing = [...CHANGES].filter((n) => n !== MANIFEST && n !== PROBE && existsSync(join(root, n))).sort((a, b) => order(a) - order(b)).map((n) => [n, read(n)]); let sent = 0;
  const put = async (n, b, tag) => { const now = await to.s3.put(n, b, tag); if (!now) throw new Error(`${n}: the bucket holds another file under this name, and nothing was replaced`); to.known[n] = [b.length, sha(b)]; to.there.set(n, { size: b.length, tag: now }); sent++; return now; };
  await each(filesIn(root).filter((n) => !CHANGES.has(n) && !AGAIN.test(n) && !to.known[n]), async (n) => { await put(n, read(n), null); }, AT_ONCE);
  for (const [n, b] of changing) if (to.known[n]?.[1] !== sha(b)) to.tags.set(n, await put(n, b, to.tags.get(n) ?? null));
  if (sent) { const b = gzipSync(JSON.stringify(to.known)), now = await to.s3.put(MANIFEST, b, to.tags.get(MANIFEST) ?? null); if (!now) throw new Error('another program saved into this bucket at the same time'); to.tags.set(MANIFEST, now); } return sent;
}

const CODES = Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [v, k])), two = (n) => String(n).padStart(2, '0');
// what the tool handed over → the lines of finds.mjs. A screener you built yourself is known by its number and the fingerprint of its rules
export const ownName = (id, rules) => `${String(id).replace(/[~|,\s]/g, '-').slice(0, 80)}~${rules}`;
export function linesOf({ finds, screeners }) {
  const own = new Set(screeners.map((s) => s.id)), left = {}, out = finds.flatMap(([day, screener, ticker, seen, rules]) => {
    const code = CODES[screener] || (/^[0-9a-f]{10}$/.test(rules || '') ? ownName(screener, rules) : null); if (!code) { left[own.has(screener) ? 'without its rules' : 'of an unknown screener'] = (left[own.has(screener) ? 'without its rules' : 'of an unknown screener'] || 0) + 1; return []; }
    const s = Math.floor(Date.parse(seen) / 1000), c = clock(s); return [`${day},${code},${ticker},${c.day.slice(5, 7)}${c.day.slice(8)}${two(Math.floor(c.min / 60))}${two(c.min % 60)}${two(s % 60)}`];
  });
  return { csv: out.join('\n'), left, screeners: screeners.map((s) => ({ key: ownName(s.id, s.rules), name: s.name })) };
}
export async function takeFinds({ tool, keys, since, fetch = globalThis.fetch, now = Date.now }) {
  const path = `/api/evaluation/handover?since=${since}`, r = await fetch(`${tool.replace(/\/$/, '')}${path}`, { headers: signed(keys.own, 'GET', path, now()), redirect: 'error', signal: AbortSignal.timeout(120000) }); if (!r.ok) throw new Error(`the tool did not hand over the finds (${r.status})`);
  const x = await r.json(); if (!Array.isArray(x.finds) || !Array.isArray(x.screeners) || !x.key) throw new Error('the tool handed over something else'); return { ...linesOf(x), key: unseal(keys.own, x.key) };
}

// one night. main, copy: what openS3 gives (copy may be missing)
export async function night({ main, copy = null, tool, folder, minutes = 1300, now = Date.now, log = console.log, fetch = globalThis.fetch, updating = update, api = (key) => client({ key, gap: SHARED }) }) {
  const keys = await keysOf(main); log(`the tool knows this program by: ${keys.open}`); if (!tool) { log('waiting for the address of the tool'); return { status: 'waiting' }; }
  const is = await main.get('current.json.gz'), current = is ? json(is.bytes) : null, last = lastFinished(now()); if (current?.until === last && current.method === METHOD.version) { log(`nothing new since ${last}`); return { status: 'nothing new', until: last }; }
  const root = resolve(folder); if (existsSync(root) && readdirSync(root).length) throw new Error('the working folder must be empty'); const store = openStore(root), to = []; let saving = Promise.resolve(), timer = null, failed = null;
  const save = () => { const p = saving.then(async () => { for (const x of to) { const n = await keep(root, x); if (n) log(`${new Date(now()).toISOString().slice(11, 16)} ${n} files saved`); } }); saving = p.catch(() => {}); return p; };
  try {
    to.push(await see(main)); const fetchAll = async (all) => { const had = await bring(root, to[0], { all }); log(`${had.files} files, ${Math.round(had.bytes / 1e6)} MB`); }; await fetchAll(false); if (copy) to.push(await see(copy)); if (!store.has('want')) throw new Error('the archive has no plan yet');
    const handed = store.list('finds').at(-1)?.slice(0, 10) ?? store.read('want').lists[0], { csv, left, screeners, key } = await takeFinds({ tool, keys, since: beside(handed, -10), fetch, now }); if (Object.keys(left).length) log('finds not used', JSON.stringify(left));
    timer = setInterval(() => { save().catch((e) => log(`not saved: ${e.message}`)); }, EVERY); const r = await updating({ store, api: api(key), run: program(root, log), minutes, csv, screeners, now, log, whole: () => fetchAll(true) }); clearInterval(timer); await save(); log(`done up to ${r.until}`); return { status: 'done', until: r.until };
  } catch (e) { failed = e; } finally { clearInterval(timer); }
  // the page has to say that its numbers are not the newest. The next report starts a new page, without this
  if (!failed.paused && store.has('current')) store.write('current', { ...store.read('current'), problem: { at: new Date(now()).toISOString(), why: String(failed.message).slice(0, 300) } });
  await save().catch((e) => log(`not saved: ${e.message}`)); if (failed.paused) { log(failed.message); return { status: 'paused' }; } throw failed;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.umask(0o077); const e = process.env, of = (p) => (e[`${p}_BUCKET`] ? openS3({ endpoint: e[`${p}_ENDPOINT`], bucket: e[`${p}_BUCKET`], region: e[`${p}_REGION`], id: e[`${p}_ID`], secret: e[`${p}_SECRET`] }) : null);
  const start = async () => { const main = of('S3'); if (!main) throw new Error('the bucket is not set up'); return night({ main, copy: of('COPY'), tool: e.TOOL_URL, folder: e.FOLDER || join(tmpdir(), 'prices'), minutes: Number(e.MINUTES) || 1300 }); };
  start().then(() => process.exit(0), (x) => { console.error(x.message); process.exit(1); });
}
