import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { check, openBucket, readAccess, restore, save } from '../tools/prices/bucket.mjs';
import { openStore } from '../tools/prices/store.mjs';

const top = mkdtempSync(join(tmpdir(), 'bucket-')), ACCESS = { endpoint: 'https://store.example', bucket: 'b', region: 'auto', id: 'ID', secret: 'very-secret' }; after(() => rmSync(top, { recursive: true }));
// a pretend bucket that pages its list two at a time
function fake() { const m = new Map(), seen = [], fetch = async (url, o) => { const u = new URL(url), k = decodeURIComponent(u.pathname.slice(1)); seen.push({ url, o, k }); const ok = (b) => ({ ok: true, status: 200, arrayBuffer: async () => Buffer.from(b) });
  if (o.method === 'PUT') { assert.equal(o.headers['x-amz-content-sha256'], createHash('sha256').update(o.body).digest('hex')); m.set(k, Buffer.from(o.body)); return ok(''); } if (k) return m.has(k) ? ok(m.get(k)) : { ok: false, status: 404 };
  const all = [...m.keys()].sort(), i = Number(u.searchParams.get('continuation-token') || 0), more = i + 2 < all.length; return ok(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${i + 2}</NextContinuationToken>` : ''}${all.slice(i, i + 2).map((n) => `<Contents><Key>${n}</Key><Size>${m.get(n).length}</Size></Contents>`).join('')}</ListBucketResult>`); };
  return { m, seen, bucket: openBucket(ACCESS, { fetch, sleep: async () => {} }) }; }
let n = 0; const folder = () => join(top, `f${n++}`), filled = () => { const d = folder(), s = openStore(d); for (const k of ['want', 'days/2026-12-21', 'days/2026-12-22', 'parts/BRK_2eB/000', 'minutes/BRK_2eB']) s.write(k, { k }); return { d, s }; };

test('bucket: save, check and restore give back the same files, and only new ones travel', async () => {
  const { d, s } = filled(), f = fake(), a = await save(d, f.bucket); assert.equal(a.sent, 5); assert.equal(f.m.size, 6); const c = await check(d, f.bucket); assert.deepEqual([c.files, c.local, c.notSavedYet, c.bad, c.differs], [5, 5, 0, [], []]);
  assert.equal((await save(d, f.bucket)).sent, 0); s.write('want', { k: 'new' }); s.write('days/2026-12-23', { k: 1 }); assert.equal((await check(d, f.bucket)).notSavedYet, 1); assert.equal((await save(d, f.bucket)).sent, 2);
  const to = folder(), r = await restore(to, f.bucket); assert.equal(r.files, 6); assert.deepEqual(r.bad, []); for (const k of ['want', 'days/2026-12-23', 'parts/BRK_2eB/000']) assert.deepEqual(readFileSync(join(to, `${k}.json.gz`)), readFileSync(join(d, `${k}.json.gz`))); await assert.rejects(restore(to, f.bucket), /empty folder/);
});
test('bucket: a changed price file is never replaced, damage is found, nothing is deleted', async () => {
  const { d, s } = filled(), f = fake(); await save(d, f.bucket); const good = f.m.get('days/2026-12-21.json.gz'); s.write('days/2026-12-21', { k: 'other' }); await assert.rejects(save(d, f.bucket), /nothing was replaced/); assert.equal(f.m.get('days/2026-12-21.json.gz'), good); assert.deepEqual((await check(d, f.bucket)).differs, ['days/2026-12-21.json.gz']);
  f.m.set('days/2026-12-22.json.gz', Buffer.from('broken')); f.m.delete('minutes/BRK_2eB.json.gz'); f.m.set('stray', Buffer.from('x')); assert.equal((await check(d, f.bucket)).bad.length, 3); const r = await restore(folder(), f.bucket); assert.equal(r.bad.length, 3); assert.ok(f.seen.every((x) => ['GET', 'PUT'].includes(x.o.method)));
  f.m.delete('manifest.json.gz'); await assert.rejects(save(d, f.bucket), /look before saving/); await assert.rejects(check(d, fake().bucket), /nothing saved/);
});
test('bucket: the secret stays in its file: not in an address, a header or a message', async () => {
  const p = join(top, 'access'); writeFileSync(p, JSON.stringify(ACCESS), { mode: 0o600 }); assert.equal(readAccess(p).id, 'ID'); chmodSync(p, 0o644); assert.throws(() => readAccess(p), /owner only/); assert.throws(() => readAccess(), /BUCKET_FILE/); chmodSync(p, 0o600); writeFileSync(p, JSON.stringify({ ...ACCESS, endpoint: 'http://x' })); assert.throws(() => readAccess(p), /https/);
  const { d } = filled(), f = fake(); await save(d, f.bucket); assert.ok(!JSON.stringify(f.seen.map((x) => [x.url, x.o.headers])).includes('very-secret')); const no = openBucket(ACCESS, { fetch: async () => ({ ok: false, status: 403 }) }); await assert.rejects(no.list(), (e) => /403/.test(e.message) && !e.message.includes('secret'));
});
test('bucket: the signature is the one Amazon documents', async () => {      // two of their published examples (Signature Version 4, header-based auth)
  let auth = null; const b = openBucket({ endpoint: 'https://s3.amazonaws.com', bucket: 'examplebucket', region: 'us-east-1', id: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }, { now: () => new Date('2013-05-24T00:00:00Z'), fetch: async (u, o) => { auth = o.headers.authorization.split('Signature=')[1]; return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('x') }; } });
  await b.ask('GET', '', { query: { lifecycle: '' } }); assert.equal(auth, 'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543');
  await b.ask('GET', '', { query: { prefix: 'J', 'max-keys': '2' } }); assert.equal(auth, '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
});
