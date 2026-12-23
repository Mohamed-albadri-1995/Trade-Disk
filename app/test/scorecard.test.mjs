// The scorecard's statistics, what gets recorded, news matching, and the Journal's writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb, stubFetch, tvRow } from './helpers.mjs';
import { scorecard, tStat } from '../core/scorecard.mjs';
import { sessionIsToday } from '../core/calendar.mjs';
import { sessionOpen } from '../core/market.mjs';
import { runScreener, guard } from '../core/register.mjs';
import { collect } from '../core/collect.mjs';
import { COLUMNS } from '../core/screeners.mjs';
import { isAbout } from '../providers/news.mjs';
import * as journal from '../api/journal.mjs';
import { parseCsvTrades, isoDate, num } from '../ui/src/csv.js';

const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const pick = (i, ret, o = {}) => ({ day: day(i), screener: 's', ticker: 'T', entry: 100, close: 100 + ret, hi: 103, lo: 98, adr: 2, spyEntry: 500, spyClose: 500, ...o });
const card = (f, days = 40, per = 2, o) => scorecard(Array.from({ length: days * per }, (_, k) => pick(Math.floor(k / per), f(Math.floor(k / per)), o)), { cost: 0 }).rows[0];

test('scorecard: result is after cost and minus what SPY did over the same minutes', () => {
  const r = scorecard([pick(0, 3, { spyClose: 505 })], { cost: 0.2 }).rows[0];
  assert.deepEqual([r.netPct, r.spyPct, r.avgDayPct, r.upAdr, r.downAdr], [2.8, 1, 1.8, 1.5, 1]);
});
test('scorecard: many stocks on one day are one day of evidence', () => {
  const picks = [...Array.from({ length: 500 }, () => pick(0, 10)), ...Array.from({ length: 24 }, (_, i) => pick(i + 1, i % 2 ? 1 : -1))];
  const r = scorecard(picks, { cost: 0 }).rows[0];
  assert.equal(r.days, 25); assert.equal(r.avgDayPct, 0.4); assert.equal(r.verdict, 'none', '500 winners in one day prove nothing');
});
test('scorecard: verdicts', () => {
  const noise = (i) => (i % 2 ? 1 : -1);
  assert.equal(card((i) => 1 + noise(i)).verdict, 'edge');
  assert.equal(card((i) => 0.36 + noise(i)).verdict, 'hint');
  assert.equal(card((i) => noise(i)).verdict, 'none');
  assert.equal(card((i) => -1 + noise(i)).verdict, 'avoid');
  assert.equal(card((i) => 5 + noise(i), 10).verdict, 'little', '10 days is not enough however good it looks');
  assert.notEqual(card((i) => (i < 20 ? 4 : -0.4) + noise(i)).verdict, 'edge', 'worked only in the first half');
});
test('scorecard: a pick with no SPY price is counted, not guessed; empty input is fine', () => {
  const r = scorecard([pick(0, 1, { spyEntry: null, spyClose: null }), pick(1, 1)]);
  assert.deepEqual([r.noBenchmark, r.rows[0].picks], [1, 1]);
  assert.deepEqual(scorecard([]).rows, []); assert.equal(tStat([1]), null);
});

test('calendar: only a live session counts as today', () => {
  const at = (iso) => sessionIsToday(new Date(iso));
  assert.deepEqual(['2026-12-23T08:30:00Z', '2026-12-23T09:00:00Z', '2026-12-23T18:00:00Z', '2026-12-24T01:00:00Z', '2026-12-26T18:00:00Z', '2026-12-25T18:00:00Z'].map(at), [false, true, true, false, false, false]);
  assert.deepEqual(['2026-12-24T17:00:00Z', '2026-12-24T21:59:00Z', '2026-12-24T22:00:00Z', '2026-12-23T22:00:00Z'].map(at), [true, true, false, true], 'a half day ends at 17:00');
  assert.deepEqual(['2026-12-24T17:59:00Z', '2026-12-24T18:01:00Z', '2026-12-23T18:01:00Z', '2026-12-25T16:00:00Z'].map((x) => sessionOpen(Date.parse(x))), [true, false, true, false]);
});
test('register: a scan outside the session is shown but not recorded', async (t) => {
  const f = stubFetch(() => ({ json: { data: [tvRow('NYSE:AAA', COLUMNS, { close: 5, change: 1 })] } })); t.after(() => { f.restore(); guard.sessionOnly = false; t.mock.timers.reset(); });
  guard.sessionOnly = true;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-26T18:00:00Z') });
  const db = fakeDb(); const r = await runScreener(db, 'u1', { key: 'k', filters: [], sort: {} });
  assert.equal(r.count, 1); assert.equal(r.recorded, false); assert.equal((db.tables.radar_register || []).length, 0);
});
test('collect: stores only the stocks the scan returned now, not the carried ones', async (t) => {
  let rows = ['AAA', 'BBB'];
  const f = stubFetch((u, b) => (u.includes('tradingview') ? { json: { data: b.symbols?.tickers ? [] : rows.map((x) => tvRow(`NYSE:${x}`, COLUMNS, { close: 5, change: 1 })) } } : { status: 500, json: {} })); t.after(f.restore);
  const db = fakeDb(); await collect(db, 'u9', 'volume-surges', { withFacts: false });
  rows = ['BBB']; const r = await collect(db, 'u9', 'volume-surges', { withFacts: false });
  assert.equal(r.snapshots, 1); assert.equal(db.tables.radar_register.length, 2, 'the register still keeps both');
  assert.deepEqual(db.tables.radar_snapshot.map((s) => s.ticker), ['AAA', 'BBB', 'BBB']);
});

test('news: a headline must really be about the stock', () => {
  const yes = [['Agilent (A) beats estimates', 'A', 'Agilent Technologies, Inc.'], ['Agilent beats estimates', 'A', 'Agilent Technologies, Inc.'], ['NVDA slides', 'NVDA', 'NVIDIA Corporation'],
    ['First Solar jumps', 'FSLR', 'First Solar, Inc.'], ['Target shares fall', 'TGT', 'Target Corporation'], ['$ALL rallies', 'ALL', 'Allstate Corporation (The)'], ['IBM buys a startup', 'IBM', 'International Business Machines']];
  const no = [['A Stock To Watch', 'A', 'Agilent Technologies, Inc.'], ['First quarter GDP rises', 'FSLR', 'First Solar, Inc.'], ['Analyst lifts price target', 'TGT', 'Target Corporation'], ['ALL eyes on the Fed', 'ALL', 'Allstate Corporation (The)'], ['American consumers spend less', 'AAL', 'American Airlines Group']];
  for (const a of yes) assert.equal(isAbout(...a), true, a[0]);
  for (const a of no) assert.equal(isAbout(...a), false, a[0]);
});

const base = { symbol: 'aapl', side: 'Long', qty: 10, entry: 100, stop: 95, date: '2026-12-01', fees: 1 };
test('journal: an open trade can be closed, corrected and re-opened', async () => {
  const db = fakeDb(); const t = await journal.addTrade(db, 'u', base);
  assert.equal(t.status, 'Open'); assert.equal(t.net, null);
  const c = await journal.updateTrade(db, t.id, { exit: '110' });
  assert.deepEqual([c.status, c.exit, c.gross, c.net, c.r, c.movePct], ['Closed', 110, 100, 99, 1.98, 10]);
  const o = await journal.updateTrade(db, t.id, { exit: '' });
  assert.deepEqual([o.status, o.exit, o.net, o.r, o.movePct], ['Open', null, null, null, null]);
  assert.equal((await journal.updateTrade(db, t.id, { notes: 'x' })).status, 'Open', 'editing a note does not touch the exit');
});
test('journal: ids keep counting past TD-9999', async () => {
  const db = fakeDb({ trade: [{ id: 'TD-9999' }, { id: 'TD-10000' }] });
  assert.equal((await journal.addTrade(db, 'u', base)).id, 'TD-10001');
});
test('journal import: same file twice adds nothing; bad rows are reported; twins are kept', async () => {
  const db = fakeDb(); const rows = [base, base, { ...base, symbol: 'MSFT', exit: 120 }, { ...base, qty: 0 }, { ...base, symbol: '' }];
  const a = await journal.importTrades(db, 'u', rows);
  assert.deepEqual([a.added, a.duplicates, a.skipped, a.errors.map((e) => e.row)], [3, 0, 2, [4, 5]]);
  assert.equal(new Set(db.tables.trade.map((t) => t.id)).size, 3);
  const b = await journal.importTrades(db, 'u', rows); assert.deepEqual([b.added, b.duplicates], [0, 3]);
});
test('journal csv: quotes, thousands, dollars, US dates, blanks', () => {
  const [a, b] = parseCsvTrades('Symbol,Side,Quantity,Entry Price,Exit Price,Date,Fees\r\n"BRK, B",SELL SHORT,"1,200",$410.50,,12/3/2026,\r\nAAPL,Buy,-5,100,"1,010.25",2026-12-04,1.5\n');
  assert.deepEqual([a.symbol, a.side, a.qty, a.entry, a.exit, a.date, a.fees], ['BRK, B', 'Short', 1200, 410.5, null, '2026-12-03', null]);
  assert.deepEqual([b.side, b.qty, b.exit, b.date], ['Long', 5, 1010.25, '2026-12-04']);
  assert.equal(num('(5.5)'), -5.5); assert.equal(isoDate('nonsense'), null); assert.deepEqual(parseCsvTrades('symbol'), []);
});

import { storage, _resetStorage } from '../core/storage.mjs';
const sized = (mb, tables) => { const db = fakeDb(tables); db.rpc = async () => ({ data: mb, error: null }); return db; };
test('storage: warns at 80%, pauses at 92%, and an unknown size never blocks', async (t) => {
  t.after(_resetStorage);
  const at = async (mb) => { _resetStorage(); const s = await storage(sized(mb)); return [s.pct, s.warn, s.paused]; };
  assert.deepEqual([await at(200), await at(410), await at(470), await at(null)], [[40, false, false], [82, true, false], [94, true, true], [null, false, false]]);
  _resetStorage(); assert.equal((await storage(fakeDb())).paused, false);
});
test('collect: a nearly full database still records the find, but no bulk snapshot', async (t) => {
  const f = stubFetch((u, b) => (u.includes('tradingview') ? { json: { data: b.symbols?.tickers ? [] : [tvRow('NYSE:AAA', COLUMNS, { close: 5, change: 1 })] } } : { status: 500, json: {} })); t.after(() => { f.restore(); _resetStorage(); });
  _resetStorage(); const db = sized(480); const r = await collect(db, 'u7', 'volume-surges');
  assert.equal(r.ok, true); assert.match(r.paused, /96% full/);
  assert.equal(db.tables.radar_register.length, 1); assert.equal((db.tables.radar_snapshot || []).length, 0);
});
test('scorecard: a result just past the usual bar is promising, not proven', () => {
  const r = card((i) => 0.44 + (i % 2 ? 1 : -1));
  assert.ok(r.t > 2.6 && r.t < 3, `t ${r.t}`); assert.equal(r.verdict, 'hint');
});
