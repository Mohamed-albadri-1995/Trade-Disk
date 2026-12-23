// Costs, what happens after a signal, and how a screener is judged for day trades and holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './helpers.mjs';
import { sideBps, dollarVolBefore } from '../core/costs.mjs';
import { signalOutcome, episodes, research, reach, atrBefore, finalVerdict } from '../core/research.mjs';
import { updateOutcomes, finished, minuteOf, wholeDaily, recentSessions } from '../core/outcomes.mjs';
import { needT } from '../core/scorecard.mjs';
import { checkPeriod } from '../core/lab/report.mjs';
import { simulate } from '../core/lab/evaluate.mjs';
import { rulesOf, runScreener } from '../core/register.mjs';
import { stubFetch, tvRow } from './helpers.mjs';
import { COLUMNS } from '../core/screeners.mjs';

test('costs: harder-to-trade and cheap stocks cost more; unknown is not free', () => {
  assert.deepEqual([2e9, 2e8, 5e7, 1e7, 2e6, 1e5].map((dollarVol) => sideBps({ price: 100, dollarVol })), [3, 6, 15, 35, 80, 200]);
  assert.equal(sideBps({ price: 1, dollarVol: 2e9 }), 50, 'half a cent on a $1 stock'); assert.equal(sideBps({}), 35); assert.equal(sideBps({ price: 0.01 }), 300);
  const bars = Array.from({ length: 30 }, (_, i) => ({ c: 10, v: i < 25 ? 100 : 1e9 }));
  assert.equal(dollarVolBefore(bars, 25), 1000, 'the day itself and later days are not used'); assert.equal(dollarVolBefore(bars, 3), null);
});

// weekdays from 2 Nov 2026 (New York is UTC−5); the find is on session 20
const D = Array.from({ length: 70 }, (_, i) => new Date(Date.UTC(2026, 8, 1 + i))).filter((d) => d.getUTCDay() % 6).map((d) => d.toISOString().slice(0, 10)).filter((d) => d >= '2026-09-01');
const sec = (d, hm) => Date.parse(`${d}T${hm}:00-04:00`) / 1000;
const flat = (close = () => 100, days = D) => days.map((day, i) => ({ day, o: close(i), h: close(i) + 1, l: close(i) - 1, c: close(i), v: 1e6 }));
const DAY = D[20], five = (from, n, f) => Array.from({ length: n }, (_, i) => ({ t: sec(DAY, from) + i * 300, v: 10, ...f(i) }));
const bench = (p) => ({ at: () => p, last: () => p, daily: flat(() => p) });
const base = (o = {}) => ({ day: DAY, firstSeen: sec(DAY, '09:42'), bars: five('09:30', 78, () => ({ o: 100, h: 100.5, l: 99.5, c: 100 })), daily: flat(), spy: bench(500), sector: null, minuteOf, ...o });

test('signal: bought at the first bar after it was found, never before 09:35, never after the close', () => {
  assert.equal(signalOutcome(base()).m, 585, '09:42 → the 09:45 bar');
  assert.equal(signalOutcome(base({ firstSeen: sec(DAY, '08:00') })).m, 575);
  assert.equal(signalOutcome(base({ firstSeen: sec(DAY, '16:01') })), null);
  const early = base(); early.bars[0].h = 200; assert.ok(signalOutcome(early).d.up < 1, 'a high from before the find is not counted');
});
test('signal: same day and later results, moves measured in ATR, and which came first', () => {
  const daily = flat((i) => (i <= 20 ? 100 : 100 + (i - 20)));       // +1 a session after the find; ATR 2
  const o = signalOutcome(base({ daily, spy: { ...bench(500), daily: flat((i) => (i <= 20 ? 500 : 505)) } }));
  assert.equal(o.atr, 2); assert.deepEqual([o.h.d1.r, o.h.d5.r, o.h.d10.r, o.h.d20.r], [1, 5, 10, 20]);
  assert.equal(o.h.d5.up, 6); assert.equal(o.h.d5.du, 5); assert.equal(o.h.d5.spy, 1); assert.equal(o.d.r, 0);
  assert.equal(o.up[1], 1, '+1 ATR (102) reached in session 1'); assert.equal(o.dn[1], null);
  assert.equal(signalOutcome(base({ daily: daily.slice(0, 24) })).h.d5, undefined, 'five sessions have not passed yet');
});
test('signal: a stock split after the find does not look like a crash', () => {
  const o = signalOutcome(base({ daily: flat(() => 10) }));          // 10-for-1: daily history rewritten, saved bars not
  assert.equal(o.h.d5.r, 0); assert.equal(o.e, 100);
});
test('atr uses only the days before', () => { const d = flat(); d[20] = { ...d[20], h: 500 }; assert.equal(atrBefore(d, 20), 2); assert.equal(atrBefore(d, 10), null); });
test('reach: when the rise and the fall come on one later day, the fall counts first', () => {
  const e = (up, dn) => ({ o: { up: [up, up, up, up, up], dn: [dn, dn, dn, dn], h: { d10: {} } } });
  assert.equal(reach([e(3, 3), e(2, 3), e(3, null), e(null, null)])[1].first, 50);
});

test('a stock that stays on the list is one signal; it counts again after a week away', () => {
  const r = (i, ticker = 'A') => ({ day: D[i], ticker });
  assert.deepEqual(episodes([r(0), r(1), r(5), r(10), r(16), r(0, 'B')], D).map((x) => x.ticker + D.indexOf(x.day)), ['A0', 'B0', 'A16']);
});

// synthetic record: n sessions × 4 new stocks a day
const days = (n) => Array.from({ length: n * 2 }, (_, i) => new Date(Date.UTC(2027, 0, 4 + i))).filter((d) => d.getUTCDay() % 6).slice(0, n).map((d) => d.toISOString().slice(0, 10));
const noise = (i) => (i % 2 ? 0.8 : -0.8);
const record = (n, day, hold, o = {}) => { const ds = days(n); return ds.flatMap((d, i) => [0, 1, 2, 3].map((k) => ({ day: d, screener: 's', ticker: `T${i}_${k}`, rules: null, ...o, o: { m: 600, cost: 0.1, atr: 2, d: { r: day + 0.1 + noise(i), up: 1, dn: -1, tu: 5, td: 5, spy: 0, pu: [1, 5, null], pd: [3, null] }, up: [1, 1, 1, 1, 1], dn: [2, 2, 2, 2],
  h: Object.fromEntries([1, 5, 10, 20].filter((h) => i + h < n).map((h) => [`d${h}`, { r: hold + 0.1 + noise(Math.floor(i / h)), up: 3, dn: -2, du: 1, dd: 1, spy: 0, sec: 0 }])) } }))); };
const one = (rows, o = {}) => research(rows, { freshFrom: '2027-01-01', ...o }).rows[0];

test('verdict: day trades, holding, both, or neither', () => {
  assert.equal(one(record(200, 1, 1)).final.label, 'Use for both');
  assert.equal(one(record(200, 1, 0)).final.label, 'Use for day trades');
  assert.equal(one(record(200, 0, 1)).final.label, 'Use for holding');
  assert.equal(one(record(200, 0, 0)).final.label, 'Drop as a buy signal');
});
test('verdict: too little data is never a reason to drop, and never proof', () => {
  assert.equal(one(record(40, 0, 0)).final.key, 'little');
  assert.equal(one(record(40, 1, 0)).final.key, 'hint', 'strong, but only 40 market days');
  assert.equal(one(record(40, -1, 0)).final.label, 'Not for day trades');
  assert.equal(finalVerdict('none', [{ verdict: 'little' }], 500).key, 'little');
});
test('verdict: nothing is proven without days that came after the rules were fixed', () => {
  assert.equal(one(record(200, 1, 1), { freshFrom: '2030-01-01' }).final.key, 'hint');
});
test('holds are judged on separate periods, not on overlapping days', () => {
  const r = one(record(60, 0, 1)); assert.deepEqual(r.holds.map((h) => h.blocks), [59, 11, 5, 2]); assert.equal(r.holds[2].verdict, 'little');
  assert.ok(needT(8, true) > needT(40, true)); assert.equal(needT(3), Infinity);
});
test('a changed screener starts again; finds without a version stay until then', () => {
  const rows = record(60, 1, 1); assert.equal(one(rows).otherRules, 0);
  const cut = rows[100].day, r = one(rows.map((x) => ({ ...x, rules: x.day < cut ? 'old' : 'new' })));
  assert.equal(r.otherRules, 100); assert.equal(r.picks, 140);
});
test('a chosen period changes the numbers but never the final answer', () => {
  const rows = record(200, 0, 0), from = days(200)[150], p = research(rows, { from, freshFrom: '2027-01-01' });
  assert.equal(p.rows[0].days, 50); assert.equal(p.rows[0].final.label, 'Drop as a buy signal'); assert.equal(p.partial, true);
  const stay = rows.map((r) => ({ ...r, ticker: 'SAME' + r.ticker.split('_')[1] }));
  assert.equal(research(stay, { from }).rows[0].episodes, 0, 'a stock already on the list is not a new find on the first day of the period');
});

test('nightly job: works each signal out once a session, then leaves it alone when finished', async () => {
  const now = new Date(`${D[25]}T21:30:00Z`), asBars = (list) => list.map((b) => ({ ...b, t: sec(b.day, '09:30') }));
  const chart = async (s, { interval }) => { if (s === 'BAD') throw new Error('404'); return { bars: interval === '1d' ? asBars(flat()) : base().bars }; };
  const saved = (ticker) => ({ owner_id: 'u', day: DAY, ticker, close: 100, bars: base().bars });
  const reg = (ticker) => ({ owner_id: 'u', day: DAY, screener: 's', ticker, sym: 'NYSE:' + ticker, first_seen: new Date(sec(DAY, '09:42') * 1000).toISOString(), rules: 'r1' });
  const db = fakeDb({ radar_register: [reg('AAA'), reg('BAD'), reg('NOB')], radar_snapshot_label: [saved('AAA'), saved('BAD'), saved('SPY')] });
  const quote = async () => ({ rows: [{ ticker: 'AAA', sector: 'Finance' }] }), run = (o) => updateOutcomes(db, 'u', { now, chart, quote, ...o });
  const a = await run(); assert.deepEqual([a.signals, a.failed, a.noPrices], [1, 1, 1]);
  const row = db.tables.radar_signal_outcome[0]; assert.deepEqual([row.ticker, row.complete, row.rules, row.o.h.d5.r, row.o.h.d5.spy, row.o.sec.etf, row.through], ['AAA', false, 'r1', 0, 0, 'XLF', D[25]]);
  assert.equal((await run()).signals, 0, 'nothing new until the next session');
  row.complete = true; assert.equal((await run({ now: new Date(`${D[26]}T21:30:00Z`) })).signals, 0);
});
test('nightly job: today’s unfinished daily bar is not used', () => {
  const b = [{ t: sec('2026-09-10', '09:30'), c: 1 }, { t: sec('2026-09-11', '09:30'), c: 2 }];
  assert.equal(finished(b, new Date('2026-09-11T18:00:00Z')).length, 1); assert.equal(finished(b, new Date('2026-09-11T20:10:00Z')).length, 2);
});
test('register: the version of the rules that first found a stock is kept', async (t) => {
  const f = stubFetch(() => ({ json: { data: [tvRow('NYSE:AAA', COLUMNS, { close: 5 })] } })); t.after(f.restore);
  const db = fakeDb(), a = { key: 'k', filters: [{ left: 'close', operation: 'greater', right: 1 }], sort: {} }, b = { ...a, filters: [{ left: 'close', operation: 'greater', right: 2 }] };
  assert.notEqual(rulesOf(a), rulesOf(b)); await runScreener(db, 'u', a); await runScreener(db, 'u', b);
  assert.equal(db.tables.radar_register.find((r) => r.ticker === 'AAA').rules, rulesOf(a));
});

test('check period: the last 30% of the time is reported apart', () => {
  const mk = (early, late) => Array.from({ length: 100 }, (_, i) => ({ t: 1e9 + i * 86400, ret: (i < 70 ? early : late) + (i % 2 ? 0.5 : -0.5) })), c = (a, b, n = 100) => checkPeriod(mk(a, b).slice(0, n), (t) => t.t, (t) => t.ret);
  assert.deepEqual([c(1, 1).verdict, c(1, -1).verdict, c(-1, 1).verdict, c(1, 1, 20).verdict, c(1, 1, 5)], ['held', 'failed', 'none', 'few', null]);
  assert.equal(c(1, -1).after.trades, 30);
});
test('backtest: a cost per stock is taken off that trade, both ways', () => {
  const bars = [[99, 99], [99, 101], [102, 103], [103, 104]].map(([o, c], i) => ({ t: 1e9 + i * 86400, o, h: Math.max(o, c), l: Math.min(o, c), c, v: 1 }));
  const strat = { side: 'long', entry: { logic: 'AND', rules: [{ left: { kind: 'price', source: 'close' }, op: 'cross_above', right: { kind: 'const', value: 100 } }] }, risk: { tp: { type: 'points', value: 2 } } };
  const run = (costBps) => simulate(bars, strat, { fill: 'desk', costBps }).trades[0], free = run(0), paid = run((i) => (i === 2 ? 50 : 999));
  assert.equal(+(free.ret - paid.ret).toFixed(4), 1); assert.equal(paid.cost, 1);
});
test('a session missing from the daily feed is rebuilt, so later sessions keep their place', async () => {
  const now = new Date('2026-12-23T21:30:00Z'), at = (d, hm = '09:30') => Date.parse(`${d}T${hm}:00-05:00`) / 1000, bar = (t, c) => ({ t, o: c, h: c + 1, l: c - 1, c, v: 5 });
  const chart = (five) => async (s, { interval }) => ({ bars: interval === '1d' ? [bar(at('2026-12-18'), 1), bar(at('2026-12-21'), 2), bar(at('2026-12-23'), 4)] : five });
  const s = recentSessions(now); assert.deepEqual(s.slice(-4), ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23']); assert.ok(!recentSessions(new Date('2026-12-23T20:00:00Z')).includes('2026-12-23')); assert.ok(!s.includes('2026-11-26'), 'Thanksgiving');
  const a = await wholeDaily('X', s, { now, chart: chart([bar(at('2026-12-22'), 7), bar(at('2026-12-22', '15:55'), 3)]) });
  assert.deepEqual(a.map((d) => d.c), [1, 2, 3, 4]); assert.deepEqual([a[2].h, a[2].l, a[2].v], [8, 2, 10]);
  assert.deepEqual((await wholeDaily('X', s, { now, chart: chart([]) })).map((d) => d.c), [1, 2, 2, 4], 'no trades that day: last price kept');
});
