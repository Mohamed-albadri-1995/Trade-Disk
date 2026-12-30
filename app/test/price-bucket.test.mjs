import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { check, contest, openBucket, readAccess, restore, save, watch } from '../tools/prices/bucket.mjs';
import { keeper } from '../tools/prices/keeper.mjs';
import { round } from '../tools/prices/round.mjs';
import { openStore } from '../tools/prices/store.mjs';

// how a bucket keeps files: each with a tag; a write names the tag it replaces, and looks and writes in one step
const shelf = (m) => ({ get: async (k) => (m.has(k) ? { bytes: m.get(k), tag: createHash('md5').update(m.get(k)).digest('hex') } : null), put: async (k, b, tag) => { const now = m.has(k) ? createHash('md5').update(m.get(k)).digest('hex') : null; if (now !== tag) return false; m.set(k, Buffer.from(b)); return true; } });
const top = mkdtempSync(join(tmpdir(), 'bucket-')), pair = generateKeyPairSync('ed25519'), KEY = pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'), PUBLIC = pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'); after(() => rmSync(top, { recursive: true }));
// the two real services in front of a pretend bucket that pages its list two at a time
function fake(key = KEY) {
  const m = new Map(), seen = [], s3 = { ...shelf(m), list: async (from = '') => { const l = [...m.keys()].sort().filter((k) => k > from); return { files: l.slice(0, 2).map((k) => [k, m.get(k).length]), more: l.length > 2 }; }, refused: async () => ({ write: 'AccessDenied', delete: 'AccessDenied', there: false }) };
  const run = Object.fromEntries(['saver', 'reader'].map((role) => [role, keeper({ role, publicKey: PUBLIC, s3: role === 'reader' ? { ...s3, put: () => { throw new Error('read only'); } } : s3 })])), fetch = async (url, o) => { const role = new URL(url).hostname.split('.')[0]; seen.push({ role, url, o }); return run[role](new Request(url, { method: o.method, body: o.body, headers: o.headers })); };
  return { m, seen, run, fetch, bucket: openBucket({ saver: 'https://saver.example', reader: 'https://reader.example', key }, { fetch, sleep: async () => {} }) };
}
let n = 0; const folder = () => join(top, `f${n++}`), filled = () => { const d = folder(), s = openStore(d); for (const k of ['want', 'days/2026-12-21', 'days/2026-12-22', 'parts/BRK_2eB/000', 'minutes/BRK_2eB']) s.write(k, { k }); return { d, s }; };

test('bucket: save, check and restore give back the same files, and only new ones travel', async () => {
  const { d, s } = filled(), f = fake(), a = await save(d, f.bucket); assert.equal(a.sent, 5); assert.equal(f.m.size, 6); const c = await check(d, f.bucket); assert.deepEqual([c.files, c.local, c.notSavedYet, c.bad, c.differs], [5, 5, 0, [], []]);
  assert.equal((await save(d, f.bucket)).sent, 0); s.write('want', { k: 'new' }); s.write('days/2026-12-23', { k: 1 }); assert.equal((await check(d, f.bucket)).notSavedYet, 1); assert.equal((await save(d, f.bucket)).sent, 2);
  const to = folder(), r = await restore(to, f.bucket); assert.equal(r.files, 6); assert.deepEqual(r.bad, []); for (const k of ['want', 'days/2026-12-23', 'parts/BRK_2eB/000']) assert.deepEqual(readFileSync(join(to, `${k}.json.gz`)), readFileSync(join(d, `${k}.json.gz`))); await assert.rejects(restore(to, f.bucket), /empty folder/);
});
test('bucket: every kind of file there is reaches the bucket and comes back', async () => {
  const d = folder(), s = openStore(d), f = fake(), kinds = ['days', 'lists', 'splits', 'payouts', 'details', 'industries', 'minutes', 'eps', 'finds', 'measured', 'ruler'].map((k) => `${k}/x`).concat('parts/BRK_2eB/000', 'want', 'state', 'matched', 'report', 'ruler'); for (const k of kinds) s.write(k, { k });
  assert.equal((await save(d, f.bucket)).sent, kinds.length); assert.equal((await check(d, f.bucket, { final: true })).whole, true); const to = folder(); assert.deepEqual((await restore(to, f.bucket)).bad, []); for (const k of kinds) assert.deepEqual(openStore(to).read(k), { k });
  await assert.rejects(f.bucket.put('other/x.json.gz', Buffer.from('x')), /400: no such kind of name/); await assert.rejects(f.bucket.put('days/a/x.json.gz', Buffer.from('x')), /400: no such kind of name/);
});
test('bucket: a changed price file is never replaced, damage is found, nothing is deleted', async () => {
  const { d, s } = filled(), f = fake(); await save(d, f.bucket); const good = f.m.get('days/2026-12-21.json.gz'); s.write('days/2026-12-21', { k: 'other' }); await assert.rejects(save(d, f.bucket), /nothing was replaced/); assert.equal(f.m.get('days/2026-12-21.json.gz'), good); assert.deepEqual((await check(d, f.bucket)).differs, ['days/2026-12-21.json.gz']);
  f.m.set('days/2026-12-22.json.gz', Buffer.from('broken')); f.m.delete('minutes/BRK_2eB.json.gz'); f.m.set('stray.json.gz', Buffer.from('x')); assert.equal((await check(d, f.bucket)).bad.length, 3); const r = await restore(folder(), f.bucket); assert.equal(r.bad.length, 3); assert.ok(f.seen.every((x) => (x.role === 'reader' ? 'GET' : 'PUT') === x.o.method));
  f.m.delete('manifest.json.gz'); await assert.rejects(save(d, f.bucket), /look before saving/); await assert.rejects(check(d, fake().bucket), /nothing saved/);
});
test('bucket: only the workspace is heard, once, and only for what each service does', async () => {
  const other = generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'), { d } = filled(); await assert.rejects(save(d, fake(other).bucket), /401/); const f = fake(); await save(d, f.bucket);
  const again = async (i, change = {}) => { const x = f.seen[i], u = new URL(x.url); return (await f.run[change.role || x.role](new Request(change.url || x.url, { method: change.method || x.o.method, body: change.body ?? x.o.body, headers: { ...x.o.headers, ...change.headers } }))).status; }, put = f.seen.findIndex((x) => x.o.method === 'PUT');
  assert.equal(await again(put), 401, 'used before'); for (const c of [{ url: 'https://saver.example/file/days/x.json.gz' }, { role: 'reader' }, { headers: { 'x-at': String(Date.now() - 1e6) } }, { headers: { 'x-once': 'a'.repeat(32) } }, { headers: { 'x-sign': '' } }]) assert.equal(await again(put, c), 401); assert.equal((await f.run.saver(new Request('https://saver.example/list'))).status, 401);
  const late = keeper({ role: 'saver', publicKey: PUBLIC, s3: {}, now: () => Date.now() + 1e6 }), x = f.seen[put]; assert.equal((await late(new Request(x.url, { method: 'PUT', body: x.o.body, headers: x.o.headers }))).status, 401);
  const b = openBucket({ saver: 'https://saver.example', reader: 'https://saver.example', key: KEY }, { fetch: f.fetch, sleep: async () => {} }); await assert.rejects(b.get('want.json.gz'), /401/, 'the saver gives nothing back'); await assert.rejects(f.bucket.put('../x.json.gz', Buffer.from('1')), /40\d/); await assert.rejects(f.bucket.put('days/x.sh', Buffer.from('1')), /400/);
  for (const role of ['saver', 'reader']) for (const p of ['/', '/refused', '/list', '/health']) assert.equal((await f.run[role](new Request(`https://${role}.example${p}`))).status, 401, 'nothing is answered without a signature'); assert.equal((await f.bucket.refused()).write, 'AccessDenied'); assert.throws(() => keeper({ role: 'both', publicKey: PUBLIC }), /saver or reader/);
});
test('bucket: the service itself refuses to replace a price file, and never says why something failed', async () => {
  const f = fake(); await f.bucket.put('days/2026-12-21.json.gz', Buffer.from('one')); await f.bucket.put('days/2026-12-21.json.gz', Buffer.from('one')); await assert.rejects(f.bucket.put('days/2026-12-21.json.gz', Buffer.from('two')), /409: a different file/); assert.equal(String(f.m.get('days/2026-12-21.json.gz')), 'one'); await f.bucket.put('state.json.gz', Buffer.from('a')); await f.bucket.put('state.json.gz', Buffer.from('b'));
  const broken = keeper({ role: 'reader', publicKey: PUBLIC, s3: { list: () => { throw new Error('access ID very-secret'); } } }), b = openBucket({ saver: 'https://x.example', reader: 'https://x.example', key: KEY }, { sleep: async () => {}, fetch: (u, o) => broken(new Request(u, o)) }); await assert.rejects(b.list(), (e) => /500: failed/.test(e.message) && !e.message.includes('secret'));
});
test('bucket: no storage password on this side, and the signing key never travels', async () => {
  const p = join(top, 'access'), a = { saver: 'https://s', reader: 'https://r', key: KEY }; writeFileSync(p, JSON.stringify(a), { mode: 0o600 }); assert.equal(readAccess(p).saver, 'https://s'); chmodSync(p, 0o644); assert.throws(() => readAccess(p), /owner only/); assert.throws(() => readAccess(), /KEEPER_FILE/); chmodSync(p, 0o600); writeFileSync(p, JSON.stringify({ ...a, saver: 'http://s' })); assert.throws(() => readAccess(p), /https/);
  const { d } = filled(), f = fake(); await save(d, f.bucket); assert.ok(!JSON.stringify(f.seen.map((x) => [x.url, x.o.headers])).includes(KEY)); for (const n of ['bucket', 'collect', 'store', 'client']) assert.doesNotMatch(readFileSync(new URL(`../tools/prices/${n}.mjs`, import.meta.url), 'utf8'), /S3_|accessKey|AWS4/);
});
test('bucket: the schedule saves at the start, every 20 minutes and at the end, and goes on after a failure', async () => {
  const { d, s } = filled(), f = fake(), at = [], lines = []; let t = 0, turn = 0;
  const saving = async (...a) => { at.push(t / 60000); turn++; if (turn === 3) throw new Error('no line'); if (turn === 4) s.write('days/2026-12-23', { k: 1 }); return save(...a); }, r = await watch(d, f.bucket, 70, { now: () => t, sleep: async (ms) => { t += ms; }, log: (x) => lines.push(x), saving });
  assert.deepEqual(at, [0, 20, 40, 60, 70]); assert.match(lines[2], /NOT saved \(1 in a row\): no line/); assert.match(lines[3], /saved 1 new, 6 files in all/); assert.equal(r.failed, 0); assert.equal((await check(d, f.bucket)).notSavedYet, 0);
});
test('bucket: a request sent again is harmless, also after a restart and with two services running', async () => {
  const f = fake(), s3 = shelf(f.m), n = 'state.json.gz'; await f.bucket.put(n, Buffer.from('one')); await f.bucket.put(n, Buffer.from('two')); const [first, second] = f.seen.filter((x) => x.o.method === 'PUT'), send = async (service, x) => (await service(new Request(x.url, { method: 'PUT', body: x.o.body, headers: x.o.headers }))).status;
  const twin = keeper({ role: 'saver', publicKey: PUBLIC, s3, now: () => Date.now() - 1000 }); assert.equal(await send(twin, first), 409, 'the old version may not come back'); assert.equal(await send(twin, second), 200); assert.equal(String(f.m.get(n)), 'two');
  const restarted = keeper({ role: 'saver', publicKey: PUBLIC, s3, now: () => Date.now() + 1000 }); assert.equal(await send(restarted, second), 425); const again = { url: second.url, o: { ...second.o, headers: { ...second.o.headers, 'x-was': '' } } }; assert.equal(await send(twin, again), 401, 'the version is signed too');
  // the workspace signs anew when the service has only just started
  let up = Date.now() + 40, hit = 0; const late = keeper({ role: 'reader', publicKey: PUBLIC, s3: { get: async () => null }, now: () => up }), b = openBucket({ saver: 'https://x.example', reader: 'https://x.example', key: KEY }, { sleep: () => new Promise((r) => setTimeout(r, 60)), fetch: (u, o) => { hit++; up = Date.now(); return late(new Request(u, o)); } }); assert.equal(await b.get(n), null); assert.equal(hit, 2);
});
test('bucket: the last check compares the changing files as well', async () => {
  const { d, s } = filled(), f = fake(); await save(d, f.bucket); assert.equal((await check(d, f.bucket, { final: true })).whole, true); s.write('want', { k: 'later' }); const a = await check(d, f.bucket); assert.deepEqual([a.newer, a.differs, a.whole], [['want.json.gz'], [], false]); const b = await check(d, f.bucket, { final: true }); assert.deepEqual([b.newer, b.differs, b.whole], [[], ['want.json.gz'], false]);
});
test('round: collector and schedule always start together, and it ends with a last save and a full check', async () => {
  const { d, s } = filled(), f = fake(), order = []; let done; const r = round({ folder: d, bucket: f.bucket, log: () => {}, collecting: async () => { order.push('collect'); assert.equal(f.m.size, 6, 'the first save came before'); s.write('days/2026-12-23', { k: 1 }); s.write('state', { k: 'end' }); await new Promise((x) => { done = x; }); return { status: 'paused' }; } });
  for (let i = 0; !done && i < 200; i++) await new Promise((x) => setTimeout(x, 5)); assert.ok(done, 'the collector was started'); done(); const e = await r; assert.equal(e.collector.status, 'paused'); assert.equal(e.copy.whole, true); assert.equal(e.copy.files, 7); assert.equal(e.saves.failed, 0);
  // a check that fails says which file
  f.m.set('days/2020-01-01.json.gz', Buffer.from('x')); const said = [], q = await round({ folder: d, bucket: f.bucket, log: (x) => said.push(x), collecting: async () => ({ status: 'paused' }) }); assert.equal(q.copy.whole, false); assert.match(said.at(-1), /NOT WHOLE.*1 bad.*days\/2020-01-01\.json\.gz: not in the list/); f.m.delete('days/2020-01-01.json.gz');
  let started = false; await assert.rejects(round({ folder: d, bucket: openBucket({ saver: 'https://x.example', reader: 'https://x.example', key: KEY }, { sleep: async () => {}, fetch: async () => { throw new Error('down'); } }), log: () => {}, collecting: async () => { started = true; } }), /said nothing/); assert.equal(started, false, 'without a second copy nothing is collected');
  for (const bad of [{ write: 'ALLOWED', delete: 'AccessDenied', there: true }, { write: 'AccessDenied', delete: 'ALLOWED', there: false }, { write: 'failed', delete: 'failed', there: false }]) await assert.rejects(round({ folder: d, bucket: { ...f.bucket, refused: async () => bad }, log: () => {}, collecting: async () => { started = true; } }), /did not clearly refuse/); assert.equal(started, false);
  const x = filled(), g = fake(); await assert.rejects(round({ folder: x.d, bucket: g.bucket, log: () => {}, collecting: async () => { x.s.write('days/2026-12-23', { k: 1 }); throw new Error('collector broke'); } }), /collector broke/); assert.ok(g.m.has('days/2026-12-23.json.gz'), 'what it had is still saved');
});
test('bucket: of several writers at the very same moment only one wins, in one service and across two', async () => {
  const f = fake(), n = 'state.json.gz', base = shelf(f.m); await f.bucket.put(n, Buffer.from('old')); const was = createHash('sha256').update('old').digest('hex');
  // a barrier: nobody may write before everybody has read the same old version
  const meet = (count, inner) => { let here = 0, open; const all = new Promise((r) => { open = r; }); return () => ({ ...inner, get: async (k) => { const x = await inner.get(k); if (here < count) { if (++here === count) open(); await all; } return x; } }); };
  for (const services of [1, 2]) for (const [kind, from, to] of [['changing', was, null], ['new price file', '', 'days/2026-12-0']]) {
    f.m.set(n, Buffer.from('old')); const name = to ? `${to}${services}.json.gz` : n, make = meet(2, base)(), run = Array.from({ length: services }, () => keeper({ role: 'saver', publicKey: PUBLIC, s3: make })); let i = 0;
    const b = openBucket({ saver: 'https://x.example', reader: 'https://x.example', key: KEY }, { sleep: async () => {}, fetch: (u, o) => run[i++ % services](new Request(u, o)) }), said = await Promise.all(['one', 'two'].map((x) => b.put(name, Buffer.from(x), from).then(() => x, (e) => e.message)));
    const won = said.filter((x) => ['one', 'two'].includes(x)); assert.equal(won.length, 1, `${kind}, ${services}: ${said}`); assert.equal(String(f.m.get(name)), won[0]); assert.match(said.find((x) => x !== won[0]), /409: another request saved this file first/);
  }
});
test('bucket: the contest for the real bucket tells one winner from two', async () => {
  const f = fake(); assert.equal((await contest(f.bucket)).ok, true); const [t] = (await contest(f.bucket, { turns: 1 })).turns; assert.deepEqual([t.won, t.refusedByStorage + t.refusedByService, t.savedIsWinner], [1, 7, true]);
  // the two refusals are told apart
  for (const [text, a, b] of [['another request saved this file first', 7, 0], ['the saved version is not the one this request knew', 0, 7]]) { let first = null; const r = await contest({ sum: async () => first && { sha256: createHash('sha256').update(first).digest('hex') }, put: async (n, x) => { if (first) throw new Error(`the saver said 409: ${text}`); first = x; } }, { turns: 1 }); assert.deepEqual([r.turns[0].refusedByStorage, r.turns[0].refusedByService, r.ok], [a, b, true]); } const { d } = filled(); f.m.delete('probe.json.gz'); await save(d, f.bucket); await contest(f.bucket, { turns: 1 }); assert.equal((await check(d, f.bucket, { final: true })).whole, true, 'the probe is no price file');
  const m = new Map(), careless = { ...shelf(m), put: async (k, b) => { m.set(k, Buffer.from(b)); return true; } }, slow = { ...careless, get: async (k) => { const x = await careless.get(k); await new Promise((r) => setTimeout(r, 5)); return x; } }, run = { saver: keeper({ role: 'saver', publicKey: PUBLIC, s3: slow }), reader: keeper({ role: 'reader', publicKey: PUBLIC, s3: slow }) };
  const b = openBucket({ saver: 'https://saver.example', reader: 'https://reader.example', key: KEY }, { sleep: async () => {}, fetch: (u, o) => run[new URL(u).hostname.split('.')[0]](new Request(u, o)) }); assert.equal((await contest(b, { turns: 1 })).ok, false, 'a bucket that ignores the condition is found out');
});
