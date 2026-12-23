// The Data tab: readable lines, complete records, and only the account's own tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './helpers.mjs';
import * as data from '../api/data.mjs';
import { show, nameOf, plain, isBars } from '../ui-radar/src/datafmt.js';

const reg = (ticker, day, o = {}) => ({ owner_id: 'u', day, screener: 'volume-surges', ticker, first_seen: `${day}T14:46:00Z`, card: { n: ticker + ' Inc', p: 12.5, c: -3, r: 11, cap: '1B', sec: 'Biotech', extra: { deep: 1 } }, ...o });
const db = () => fakeDb({ radar_register: [reg('AAA', '2026-12-01'), reg('AAB', '2026-12-02'), reg('ZZZ', '2026-12-02', { screener: 'scr-1' })], radar_screener: [{ id: 'scr-1', name: 'My own', kind: 'custom' }], radar_history: [{ screen: 'big-move', day: '2026-10-01', ticker: 'OLD' }] });

const ask = (o) => data.rows(db(), 'radar_register', { ...o, f: o?.f && JSON.stringify(o.f) });
const tick = async (o) => (await ask(o)).rows.map((x) => x.ticker);
test('data: a table shows every stored column, JSON opened up, screeners by name', async () => {
  const r = await ask({}); const ids = r.columns.map((c) => c.id);
  assert.deepEqual(ids.slice(0, 4), ['ticker', 'card->n', 'screener', 'day']);
  for (const k of ['first_seen', 'card->p', 'card->extra->deep']) assert.ok(ids.includes(k), k);
  const row = r.rows.find((x) => x.ticker === 'AAA'); assert.deepEqual([row['card->p'], row['card->extra->deep'], row.screener], [12.5, 1, 'Volume Surges']);
  assert.equal(r.columns.find((c) => c.id === 'card->p').type, 'num'); assert.equal(r.columns.find((c) => c.id === 'first_seen').type, 'time');
  assert.equal(r.total, 3); assert.ok(!JSON.stringify(r).includes('owner_id')); assert.equal(r.keys.length, 3);
});
test('data: any column sorts and filters, inside JSON too', async () => {
  assert.deepEqual(await tick({ sort: 'ticker', dir: 'desc' }), ['ZZZ', 'AAB', 'AAA']); assert.deepEqual(await tick({ q: 'aa', sort: 'ticker', dir: 'asc' }), ['AAA', 'AAB']);
  assert.deepEqual(await tick({ f: [{ c: 'card->n', op: 'has', v: 'zzz' }] }), ['ZZZ']); assert.deepEqual(await tick({ f: [{ c: 'screener', op: 'is', v: 'scr-1' }] }), ['ZZZ']);
  assert.equal((await tick({ f: [{ c: 'card->p', op: 'min', v: '13' }] })).length, 0); assert.equal((await tick({ f: [{ c: 'card->p', op: 'max', v: '13' }] })).length, 3);
  assert.deepEqual(await tick({ f: [{ c: 'day', op: 'is', v: '2026-12-01' }] }), ['AAA']); assert.equal((await tick({ f: [{ c: 'card->none', op: 'empty' }] })).length, 3);
  assert.equal((await ask({ page: -4, size: 1e9 })).rows.length, 3);
});
test('data: a filter that is not a real column or value is refused', async () => {
  for (const f of [[{ c: 'owner_id', op: 'is', v: 'x' }], [{ c: 'a;drop', op: 'is', v: 'x' }], [{ c: 'ticker', op: 'or', v: 'x' }], 'x', Array(20).fill({ c: 'day', op: 'full' })]) await assert.rejects(ask({ f }), /could not be read/);
  await assert.rejects(ask({ f: [{ c: 'card->p', op: 'min', v: 'abc' }] }), /number or a date/); await assert.rejects(ask({ sort: 'owner_id' }), /cannot be sorted/);
});
test('data: a record is complete, and only listed tables can be read', async () => {
  const line = { _key: (await data.rows(db(), 'radar_register')).keys[0] };
  const r = await data.record(db(), 'radar_register', JSON.stringify(line._key));
  assert.equal(r.record.card.extra.deep, 1); assert.equal(r.record.owner_id, undefined); assert.equal(r.record.screener, 'Volume Surges');
  await assert.rejects(data.record(db(), 'radar_register', '{"day":"2026-12-01"}'), /which record/); await assert.rejects(data.record(db(), 'radar_register', 'x'), /which record/);
  for (const t of ['app_secret', 'app_setting', 'profile', 'constructor', '__proto__']) await assert.rejects(data.rows(db(), t), /unknown table/, t);
});
test('data: CSV has every column, JSON keeps the nesting, both respect the filter', async () => {
  const c = await data.exportTable(db(), 'radar_register', 'csv', { q: 'zzz' }), [head, line, more] = c.content.split('\n');
  assert.match(head, /^\uFEFFticker,card\.n,screener,day/); assert.match(head, /card\.extra\.deep/); assert.match(line, /^ZZZ,ZZZ Inc,My own/); assert.equal(more, undefined);
  assert.equal(JSON.parse((await data.exportTable(db(), 'radar_register', 'json')).content)[0].card.extra.deep, 1);
});
test('data: large analysis rows are read in parts and still opened up', async () => {
  const r = await data.rows(fakeDb({ radar_snapshot_facts: [{ day: '2026-12-01', ticker: 'A', taken_at: 'x', analysis: { name: 'A Co', bars: [1, 2, 3], technical: { rsi14: 50, macd: { line: 1 } } } }] }), 'radar_snapshot_facts');
  assert.deepEqual([r.rows[0]['analysis->technical->rsi14'], r.rows[0]['analysis->technical->macd->line'], r.rows[0]['analysis->bars']], [50, 1, undefined]);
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
import { columnName, cell, quiet } from '../ui-radar/src/datafmt.js';
test('data: column names are words, values stay as stored', () => {
  assert.equal(columnName('card->n', 'radar_register'), 'Company'); assert.equal(columnName('n', 'polygon_bars'), 'Prices');
  assert.deepEqual(['ticker', 'card->p', 'first_seen', 'analysis->technical->macd->line', 'analysis->technical->rsi14', 'analysis->fundamental->pe'].map((c) => columnName(c)), ['Stock', 'Price', 'First seen', 'MACD: Line', 'RSI (14)', 'P/E']);
  assert.deepEqual([cell(12.3456789, 'num'), cell(true, 'bool'), cell(null), cell(0, 'num'), cell('2026-12-01T14:46:20Z', 'time'), cell('2026-12-01', 'day')], ['12.3456789', 'Yes', '', '0', '2026-12-01 09:46', '2026-12-01']);
  assert.equal(quiet('card->color'), true); assert.equal(quiet('card->p'), false);
});
test('data tab: what happened after a find has a name of its own in every column', () => {
  const name = (c) => columnName(c, 'radar_signal_outcome');
  assert.deepEqual(['o->e', 'o->d->r', 'o->h->d1->r', 'o->h->d20->spy', 'o->sec->etf', 'complete', 'ticker'].map(name), ['Buy price', 'Same day: result %', 'After 1 day: result %', 'After 20 days: SPY %', 'Sector fund', 'Finished', 'Stock']);
});
