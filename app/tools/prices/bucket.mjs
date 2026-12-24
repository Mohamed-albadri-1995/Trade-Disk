// Price research — a second copy of the private folder in a private S3 bucket.
//   BUCKET_FILE=… node tools/prices/bucket.mjs <folder> save             copies what is new
//   BUCKET_FILE=… node tools/prices/bucket.mjs <folder> check            counts, sizes and checksums of all files
//   BUCKET_FILE=… node tools/prices/bucket.mjs <empty folder> restore    brings everything back, checked
// The local folder is only read when saving. Nothing is ever deleted from the bucket, and a price file
// that is already there is never replaced by a different one. BUCKET_FILE is a private file (chmod 600):
//   { "endpoint": "https://…", "bucket": "…", "region": "auto", "id": "…", "secret": "…" }
import { createHash, createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { openStore } from './store.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex'), mac = (k, s) => createHmac('sha256', k).update(s).digest(), enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
// these change while collecting; everything else is written once
const CHANGES = new Set(['want.json.gz', 'state.json.gz', 'matched.json.gz', 'proceeds.json.gz', 'report.json.gz']), MANIFEST = 'manifest.json.gz';

export function readAccess(path) {
  if (!path) throw new Error('BUCKET_FILE must name the file with the bucket access'); if (statSync(path).mode & 0o077) throw new Error('the bucket file must be readable by its owner only (chmod 600)');
  const a = JSON.parse(readFileSync(path, 'utf8')); for (const k of ['endpoint', 'bucket', 'region', 'id', 'secret']) if (!a[k]) throw new Error(`the bucket file has no ${k}`); if (!a.endpoint.startsWith('https://')) throw new Error('the bucket must be reached over https'); return a;
}

export function openBucket({ endpoint, bucket, region, id, secret }, { fetch = globalThis.fetch, now = () => new Date(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const base = new URL(endpoint), host = `${bucket}.${base.host}`;
  async function ask(method, key, { query = {}, body = null } = {}) {
    const path = `/${key.split('/').map(enc).join('/')}`, q = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join('&'), hash = sha(body || '');
    for (let tries = 1; ; tries++) {
      const t = now().toISOString().replace(/[-:]|\.\d+/g, ''), day = t.slice(0, 8), scope = `${day}/${region}/s3/aws4_request`, names = 'host;x-amz-content-sha256;x-amz-date';
      const text = ['AWS4-HMAC-SHA256', t, scope, sha([method, path, q, `host:${host}`, `x-amz-content-sha256:${hash}`, `x-amz-date:${t}`, '', names, hash].join('\n'))].join('\n'), sign = createHmac('sha256', mac(mac(mac(mac(`AWS4${secret}`, day), region), 's3'), 'aws4_request')).update(text).digest('hex');
      let r = null; try { r = await fetch(`https://${host}${path}${q ? `?${q}` : ''}`, { method, body, headers: { 'x-amz-content-sha256': hash, 'x-amz-date': t, authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${names}, Signature=${sign}` }, redirect: 'error', signal: AbortSignal.timeout(120000) }); if (r.ok) return Buffer.from(await r.arrayBuffer()); } catch { r = null; }
      if (r?.status === 404) return null; if ((r && r.status < 500 && r.status !== 429) || tries >= 5) throw new Error(`the bucket said ${r?.status ?? 'nothing'} to ${method} ${key || 'list'}`); await sleep(1000 * 2 ** tries);
    }
  }
  async function list() {
    const out = new Map(), un = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, c) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[c]); let next = null;
    do { const x = String(await ask('GET', '', { query: { 'list-type': '2', ...(next ? { 'continuation-token': next } : {}) } })); if (!/<ListBucketResult/.test(x)) throw new Error('the bucket gave no list'); for (const [, c] of x.matchAll(/<Contents>(.*?)<\/Contents>/gs)) out.set(un(c.match(/<Key>(.*?)<\/Key>/s)[1]), Number(c.match(/<Size>(\d+)<\/Size>/)[1])); next = /<IsTruncated>true/.test(x) ? un(x.match(/<NextContinuationToken>(.*?)<\//s)[1]) : null; } while (next);
    return out;
  }
  return { ask, get: (k) => ask('GET', k), put: (k, body) => ask('PUT', k, { body }), list };
}

const filesIn = (root, dir = '') => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((f) => { const n = dir ? `${dir}/${f.name}` : f.name; return f.isDirectory() ? filesIn(root, n) : f.name.endsWith('.json.gz') ? [n] : []; }).sort();
const each = async (l, f, n = 8) => { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < l.length) await f(l[i++]); })); };
const manifestOf = async (b) => { const m = await b.get(MANIFEST); return m ? JSON.parse(gunzipSync(m)) : {}; };       // name → [bytes, sha256]

export async function save(folder, bucket) {
  const { root } = openStore(folder), known = await manifestOf(bucket), there = await bucket.list(); if (!Object.keys(known).length && there.size) throw new Error('the bucket has files but no list of them: look before saving');
  let sent = 0, bytes = 0; const names = filesIn(root), queue = []; if (names.includes(MANIFEST)) throw new Error('that name is taken');
  for (const n of names) { const b = readFileSync(join(root, n)), h = sha(b), old = known[n]; if (old && old[1] === h && there.get(n) === b.length) continue; if (old && old[1] !== h && !CHANGES.has(n)) throw new Error(`${n} is different from the saved one: nothing was replaced`); queue.push(n); }
  await each(queue, async (n) => { const b = readFileSync(join(root, n)); await bucket.put(n, b); known[n] = [b.length, sha(b)]; sent++; bytes += b.length; });
  if (sent) await bucket.put(MANIFEST, gzipSync(JSON.stringify(known)));       // last: it only names files that arrived
  return { sent, bytes, files: Object.keys(known).length };
}
async function fetchAll(bucket, use) {
  const known = await manifestOf(bucket), there = await bucket.list(), names = Object.keys(known), bad = []; if (!names.length) throw new Error('there is nothing saved');
  for (const n of there.keys()) if (n !== MANIFEST && !known[n]) bad.push(`${n}: not in the list`);
  await each(names, async (n) => { const b = await bucket.get(n); if (!b || there.get(n) !== known[n][0] || b.length !== known[n][0] || sha(b) !== known[n][1]) bad.push(`${n}: missing or changed`); else await use(n, b); });
  return { files: names.length, bytes: names.reduce((a, n) => a + known[n][0], 0), bad };
}
// against the bucket's own list, and against the local folder: every local file must be there, the same
export async function check(folder, bucket) {
  const { root } = openStore(folder), local = new Set(filesIn(root)), differs = [], seen = new Set(), r = await fetchAll(bucket, (n, b) => { seen.add(n); if (local.has(n) && !CHANGES.has(n) && sha(readFileSync(join(root, n))) !== sha(b)) differs.push(n); });
  return { ...r, local: local.size, notSavedYet: [...local].filter((n) => !seen.has(n)).length, differs };
}
export async function restore(folder, bucket) {
  const root = resolve(folder); if (existsSync(root) && readdirSync(root).length) throw new Error('restore only into an empty folder'); openStore(root);
  return fetchAll(bucket, (n, b) => { const p = resolve(root, n); if (!p.startsWith(`${root}/`)) throw new Error('a name may not leave the folder'); mkdirSync(dirname(p), { recursive: true, mode: 0o700 }); writeFileSync(`${p}.part`, b, { mode: 0o600 }); renameSync(`${p}.part`, p); });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.umask(0o077); const [folder, what] = process.argv.slice(2), act = { save, check, restore }[what]; if (!act) throw new Error('save, check or restore?');
  const r = await act(folder, openBucket(readAccess(process.env.BUCKET_FILE))); console.log(JSON.stringify(r)); if (r.bad?.length || r.differs?.length) process.exitCode = 1;
}
