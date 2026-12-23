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
