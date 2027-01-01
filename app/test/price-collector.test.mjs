import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Restricted, SHARED, client, readKey } from '../tools/prices/client.mjs';
import { collect, jobs, lastFinished, sessionsBetween } from '../tools/prices/collect.mjs';
import { openStore, pack, safe, unpack } from '../tools/prices/store.mjs';

const KEY = 'secret-key-1234567890', folder = () => mkdtempSync(join(tmpdir(), 'prices-')), NOW = Date.parse('2026-12-24T12:00:00Z');
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
// a pretend clock and a pretend Polygon: answers = [path → reply], every request is remembered
function fake(answer, o = {}) { let t = NOW; const seen = []; return { seen, now: () => t, api: client({ ...o, key: KEY, now: () => t, sleep: async (ms) => { t += ms; }, fetch: async (url, o) => { seen.push({ at: t, url: String(url), o }); return answer(String(url), seen.length); } }) }; }

test('prices: the folder is private and never inside a git checkout', () => {
  const d = folder(), s = openStore(join(d, 'p')); assert.equal(statSync(s.root).mode & 0o777, 0o700); s.write('days/b', { x: 1 }); assert.deepEqual(s.read('days/b'), { x: 1 }); assert.equal(statSync(join(s.root, 'days/b.json.gz')).mode & 0o777, 0o600);
  assert.throws(() => s.write('other/b', 1), /knows no such kind of file/); assert.deepEqual(s.list('other'), []);
  assert.throws(() => openStore(new URL('../anything', import.meta.url).pathname), /outside every git folder/); mkdirSync(join(d, 'r/.git'), { recursive: true }); assert.throws(() => openStore(join(d, 'r/x/y')), /git/); assert.throws(() => s.write('../../out', 1), /leave/); assert.throws(() => openStore(''), /private folder/);
  assert.notEqual(safe('JPMpL'), safe('JPMPL')); assert.equal(safe('BRK.B'), 'BRK_2eB'); rmSync(d, { recursive: true });
});
test('prices: the key is only read from a private file, sent only to Polygon, and never shown', async () => {
  const d = folder(), k = join(d, 'k'); writeFileSync(k, KEY + '\n', { mode: 0o600 }); assert.equal(readKey(k), KEY); chmodSync(k, 0o644); assert.throws(() => readKey(k), /owner only/); assert.throws(() => readKey(), /POLYGON_KEY_FILE/);
  const f = fake((u) => (u.includes('bad') ? reply(400, { error: `wrong ${KEY}` }) : reply(200, { results: [1], next_url: 'https://elsewhere.example/x' })));
  await assert.rejects(f.api.get('/bad'), (e) => !e.message.includes(KEY) && /\[key\]/.test(e.message)); await assert.rejects(f.api.all('/v3/x'), /only Polygon/); await assert.rejects(f.api.get('/x?apiKey=1'), /address/);
  assert.equal(f.seen.length, 2); for (const s of f.seen) { assert.ok(!s.url.includes(KEY)); assert.equal(s.o.headers.authorization, `Bearer ${KEY}`); assert.equal(s.o.redirect, 'error'); } rmSync(d, { recursive: true });
});
test('prices: never more than five requests a minute, also after errors', async () => {
  const f = fake((u, n) => (n % 3 === 0 ? reply(429, {}) : n % 5 === 0 ? reply(500, {}) : reply(200, {}))); for (let i = 0; i < 12; i++) await f.api.get('/x');
  for (let i = 5; i < f.seen.length; i++) assert.ok(f.seen[i].at - f.seen[i - 5].at >= 60000);
  const g = fake(() => reply(503, {})); await assert.rejects(g.api.get('/x'), /no answer after 6/); assert.equal(await fake(() => reply(404, {})).api.get('/x'), null);
});
test('prices: the nightly program leaves room for the tool, which uses the same key', async () => {
  const f = fake(() => reply(200, {}), { gap: SHARED }); for (let i = 0; i < 9; i++) await f.api.get('/x'); for (let i = 4; i < 9; i++) assert.ok(f.seen[i].at - f.seen[i - 4].at >= 60000);
  const g = fake((u, n) => (n === 2 ? reply(429, {}) : reply(200, {})), { gap: SHARED }); await g.api.get('/x'); await g.api.get('/x'); assert.ok(g.seen[2].at - g.seen[1].at >= 60000, 'somebody else is asking: a whole minute of silence');
});
test('prices: a refusal by the plan stops everything and is reported', async () => {
  const d = folder(), s = openStore(d); s.write('want', { days: ['2026-12-21', '2026-12-22'] }); const f = fake(() => reply(403, { message: 'please upgrade' }));
  const r = await collect({ store: s, api: f.api, minutes: 5, now: f.now, log() {} }); assert.equal(r.status, 'restricted'); assert.match(r.why, /upgrade/); assert.equal(f.seen.length, 1); assert.equal(s.read('state').status, 'restricted'); await assert.rejects(f.api.get('/x'), Restricted); rmSync(d, { recursive: true });
});
test('prices: only finished sessions are asked for', () => {
  assert.equal(lastFinished(NOW), '2026-12-23'); assert.equal(lastFinished(Date.parse('2026-12-28T02:00:00Z')), '2026-12-24'); assert.deepEqual(sessionsBetween('2026-11-25', '2026-11-30'), ['2026-11-25', '2026-11-27', '2026-11-30']);
  const d = folder(), s = openStore(d); assert.deepEqual(jobs({ days: ['2026-12-23', '2026-12-24'], minutes: [['A', '2026-12-01', '2027-01-08']] }, s, '2026-12-23'), [{ kind: 'day', d: '2026-12-23' }, { kind: 'minutes', t: 'A', from: '2026-12-01', to: '2026-12-23' }]); rmSync(d, { recursive: true });
});
test('prices: long histories come in pages, survive a stop, and a missing minute stays missing', async () => {
  const d = folder(), s = openStore(d), T0 = Date.parse('2026-12-01T14:30:00Z'), bar = (i) => ({ t: T0 + i * 60000, o: 1 + i, h: 2 + i, l: 1, c: 2, v: 5 }), first = Array.from({ length: 50000 }, (_, i) => bar(i)), rest = [bar(50000), bar(50003)]; s.write('want', { minutes: [['X', '2026-12-01', '2026-12-22']] });
  let broken = true; const f = fake((u) => (u.includes(`/${T0 + 50000 * 60000}/`) ? (broken ? reply(400, {}) : reply(200, { results: rest })) : reply(200, { results: first })));
  const a = await collect({ store: s, api: f.api, minutes: 5, now: f.now, log() {} }); assert.equal(a.status, 'finished with gaps'); assert.equal(s.has('minutes/X'), false); broken = false;
  const n = f.seen.length, b = await collect({ store: s, api: f.api, minutes: 5, now: f.now, log() {} }); assert.equal(b.status, 'finished'); assert.equal(f.seen.length, n + 1, 'the first page is not fetched again');
  const rows = s.read('minutes/X').parts.flatMap((p) => unpack(s.read(`parts/X/${p}`))); assert.equal(rows.length, 50002); assert.deepEqual(rows.at(-1), { t: T0 / 1000 + 50003 * 60, o: 50004, h: 50005, l: 1, c: 2, v: 5 }); assert.equal(rows.filter((x) => x.t === T0 / 1000 + 50001 * 60).length, 0);
  assert.ok(f.seen.every((x) => x.url.includes('adjusted=false'))); assert.deepEqual(unpack(pack([])), []); rmSync(d, { recursive: true });
});
test('prices: half a market is refused, a stock nobody knows is recorded as missing', async () => {
  const d = folder(), s = openStore(d); s.write('want', { days: ['2026-12-22'], details: [['GONE', '2026-10-23']] }); const f = fake((u) => (u.includes('grouped') ? reply(200, { results: [{ T: 'A' }] }) : reply(404, {})));
  const r = await collect({ store: s, api: f.api, minutes: 5, now: f.now, log() {} }); assert.equal(r.bad.length, 1); assert.equal(s.has('days/2026-12-22'), false); assert.equal(s.read('details/GONE').missing, true); rmSync(d, { recursive: true });
});
test('prices: cash payouts are asked list by list, from five cents on, and a time in which nobody paid is refused', async () => {
  const d = folder(), s = openStore(d), row = { ticker: 'A', ex_dividend_date: '2026-11-05', cash_amount: 1.5, currency: 'USD', dividend_type: 'SC', frequency: 0, pay_date: '2026-11-20' }; s.write('want', { payouts: [['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-22']] }); const f = fake((u) => reply(200, { results: u.includes('gte=2026-11-01') ? [row, { ...row, ticker: 'B', currency: undefined }] : [] }));
  const r = await collect({ store: s, api: f.api, minutes: 5, now: f.now, log() {} }); assert.deepEqual(s.read('payouts/2026-11-30'), [['A', '2026-11-05', 1.5, 'USD', 'SC', 0], ['B', '2026-11-05', 1.5, null, 'SC', 0]]); assert.equal(r.bad.length, 1); assert.equal(s.has('payouts/2026-12-22'), false); assert.ok(f.seen.every((x) => x.url.includes('cash_amount.gte=0.05')) && f.seen[0].url.includes('ex_dividend_date.lte=2026-11-30')); rmSync(d, { recursive: true });
});
test('prices: the collector knows no database and no other service', () => {
  for (const f of ['store', 'client', 'collect']) { const t = readFileSync(new URL(`../tools/prices/${f}.mjs`, import.meta.url), 'utf8'); assert.doesNotMatch(t, /supabase|postgres|providers\//i); for (const u of t.match(/https:\/\/[^'"`\s)]+/g) || []) assert.equal(u, 'https://api.polygon.io'); }
});
