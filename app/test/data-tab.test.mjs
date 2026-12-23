// The Data tab: readable lines, complete records, and only the account's own tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './helpers.mjs';
import * as data from '../api/data.mjs';
import { show, nameOf, plain, isBars } from '../ui-radar/src/datafmt.js';

const reg = (ticker, day, o = {}) => ({ owner_id: 'u', day, screener: 'volume-surges', ticker, first_seen: `${day}T14:46:00Z`, card: { n: ticker + ' Inc', p: 12.5, c: -3, r: 11, cap: '1B', sec: 'Biotech', extra: { deep: 1 } }, ...o });
const db = () => fakeDb({ radar_register: [reg('AAA', '2026-12-01'), reg('AAB', '2026-12-02'), reg('ZZZ', '2026-12-02', { screener: 'scr-1' })], radar_screener: [{ id: 'scr-1', name: 'My own', kind: 'custom' }], radar_history: [{ screen: 'big-move', day: '2026-10-01', ticker: 'OLD' }] });

test('data: lines are readable — names instead of codes, values lifted out of JSON', async () => {
  const r = await data.rows(db(), 'radar_register');
  assert.equal(r.total, 3); assert.equal(r.label, 'Stocks found');
  assert.deepEqual([r.rows[0].ticker, r.rows[0].name, r.rows[0].screener, r.rows[0].price, r.rows[2].screener], ['AAA', 'AAA Inc', 'Volume Surges', 12.5, 'My own']);
  assert.equal((await data.rows(db(), 'radar_history')).rows[0].screen, 'Volume Surges (old desk)');
  assert.ok(!JSON.stringify(r).includes('owner_id'));
});
test('data: search and day narrow the lines; an odd search is harmless', async () => {
  const f = async (o) => (await data.rows(db(), 'radar_register', o)).rows.map((x) => x.ticker);
  assert.deepEqual(await f({ q: 'aa' }), ['AAA', 'AAB']); assert.deepEqual(await f({ day: '2026-12-02' }), ['AAB', 'ZZZ']);
  assert.deepEqual(await f({ q: 'aa', day: '2026-12-02' }), ['AAB']); assert.equal((await f({ q: '%_' })).length, 3); assert.equal((await f({ day: 'x', page: -4, size: 1e9 })).length, 3);
});
test('data: a record is complete, and only listed tables can be read', async () => {
  const line = (await data.rows(db(), 'radar_register')).rows[0];
  const r = await data.record(db(), 'radar_register', JSON.stringify(line._key));
  assert.equal(r.record.card.extra.deep, 1); assert.equal(r.record.owner_id, undefined); assert.equal(r.record.screener, 'Volume Surges');
  await assert.rejects(data.record(db(), 'radar_register', '{"day":"2026-12-01"}'), /which record/); await assert.rejects(data.record(db(), 'radar_register', 'x'), /which record/);
  for (const t of ['app_secret', 'app_setting', 'profile', 'constructor', '__proto__']) await assert.rejects(data.rows(db(), t), /unknown table/, t);
});
test('data: CSV has the readable columns, JSON has everything, both respect the filter', async () => {
  const c = await data.exportTable(db(), 'radar_register', 'csv', { q: 'zzz' });
  assert.match(c.content, /^\uFEFFStock,Company,Screener,Day/); assert.equal(c.content.split('\n').length, 2); assert.match(c.content, /ZZZ Inc,My own/);
  assert.equal(JSON.parse((await data.exportTable(db(), 'radar_register', 'json')).content)[0].card.extra.deep, 1);
});
test('data: values and names in plain words', () => {
  assert.deepEqual([show(-3.204, 'pct'), show(14, 'pct'), show(12.5, 'money'), show(-5, 'signed'), show(null, 'money'), show(true), show('2026-12-01T14:46:20Z', 'time'), show('2026-12-01', 'day')], ['−3.2%', '+14%', '$12.50', '−$5.00', '—', 'Yes', '09:46 NY', 'Tue, Dec 1, 2026']);
  assert.deepEqual([nameOf('c', 'card'), nameOf('c', 'bars'), nameOf('distFromHighPct'), nameOf('taken_at')], ['Change today (%)', 'Close', 'Dist from high %', 'Saved']);
  assert.equal(isBars([{ o: 1, h: 1, l: 1 }]), true); assert.equal(isBars([]), false); assert.equal(plain(1796135400, 't', 'bars'), '09:30 NY');
});

const flyw = () => {
  const t0 = Date.parse('2026-12-22T14:30:00Z') / 1000, bars = Array.from({ length: 78 }, (_, i) => ({ t: t0 + i * 300, o: 20 + i / 10, h: 20.5 + i / 10, l: 19.5 + i / 10, c: 20.1 + i / 10, v: 100 }));
  const card = (p) => ({ t: 'FLYW', n: 'Flywire', p, c: -1.92, abs: -0.43, r: 0.35, cap: '2.7B', capBand: 'mid', cs: true, ema: false, changeLine: [22.35, 21.92] });
  const base = { owner_id: 'u', day: '2026-12-22', ticker: 'FLYW' };
  return fakeDb({
    radar_register: [{ ...base, screener: 'growth-pullback', card: card(21.9), first_seen: '2026-12-22T14:00:20Z', last_live: '2026-12-22T21:00:20Z', updated_at: '2026-12-22T21:00:20Z' }],
    radar_snapshot: [{ ...base, screener: 'growth-pullback', taken_at: '2026-12-22T14:00:20Z', card: card(22.1) }, { ...base, screener: 'growth-pullback', taken_at: '2026-12-22T15:00:20Z', card: card(21.92) }],
    radar_snapshot_facts: [{ ...base, analysis: { name: 'Flywire', asOf: 'Dec 22', bars: [1, 2], technical: { rsi14: 50.8, sma200: 17.28, high52: 24.52, macd: { line: 0.2 } }, fundamental: { pe: 36.64, quarterlyEps: [{ label: 'Q3 2026', value: 0.57, yoyPct: 147.8 }], quarterlyRevenue: [{ label: 'Q3 2026', value: 250300000, yoyPct: 25.1 }] }, canslim: { C: { status: 'Strong' } }, overview: { market: { output: 'RANGE-BOUND' } } } }],
    radar_snapshot_label: [{ ...base, open: 20, high: 28.2, low: 19.5, close: 27.8, bars }, { ...base, ticker: 'SPY', close: 505, bars: bars.map((b) => ({ ...b, o: 500 })) }] });
};
test('stock page: card, analysis, company, every scan and the result, on one page', async () => {
  const d = await data.stock(flyw(), { ticker: 'flyw', day: '2026-12-22', screener: 'growth-pullback', at: '2026-12-22T15:00:20+00:00' });
  assert.equal(d.card.p, 21.92, 'the scan that was opened, not another one');
  const S = Object.fromEntries(d.sections.map((s) => [s.title, s])), v = (s, n) => S[s].rows.find((r) => r[0] === n)?.[1];
  assert.deepEqual([v('Trend and momentum', 'RSI (14)'), v('Important prices', '52-week high'), v('The company', 'Price / earnings'), v('The company', 'Market cap'), v('The company', 'Size'), v('CAN SLIM reading', 'C: this quarter’s earnings'), v('The market that day', 'Market')], [50.8, 24.52, 36.64, '$2.7B', 'Medium-size company', 'Strong', 'Range-bound']);
  assert.equal(S['When it was found'].table.rows.length, 2); assert.deepEqual([S['Results by quarter'].table.rows[0].eps, S['Results by quarter'].table.rows[0].rev], [0.57, 250300000]);
  assert.deepEqual([d.outcome.entryTime, d.outcome.entry, d.outcome.ret, d.outcome.spy], ['09:35', 20.1, 38.31, 1], 'found at 09:00, bought at 09:35');
  assert.ok(d.missing.includes('PEG')); assert.ok(!JSON.stringify(d).includes('owner_id')); assert.equal(d.result.bars.length, 78);
});
test('stock page: opens with only part of the data, and says when nothing is saved', async () => {
  const d = await data.stock(fakeDb({ radar_register: [reg('AAA', '2026-12-01')] }), { ticker: 'AAA', day: '2026-12-01' });
  assert.equal(d.outcome, null); assert.match(d.missing[0], /analysis/); assert.ok(d.sections.length >= 3);
  await assert.rejects(data.stock(fakeDb(), { ticker: 'NOPE', day: '2026-12-01' }), /Nothing is saved/); await assert.rejects(data.stock(fakeDb(), { ticker: 'A' }), /which stock/);
});
test('data: lines can be narrowed to one screener', async () => {
  const r = await data.rows(db(), 'radar_register', { screener: 'scr-1' });
  assert.deepEqual(r.rows.map((x) => x.ticker), ['ZZZ']); assert.ok(r.screeners.some((s) => s.name === 'My own') && r.screeners.some((s) => s.name === 'Trend Leaders'));
  assert.equal((await data.rows(db(), 'radar_snapshot_label')).screeners, null);
  assert.equal((await data.exportTable(db(), 'radar_register', 'csv', { screener: 'scr-1' })).rows, 1);
});
