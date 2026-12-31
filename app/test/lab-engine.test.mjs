// Lab — the strategy simulator and the backtest report: fills, stops, targets and the
// cases where a backtest can quietly flatter itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../core/lab/evaluate.mjs';
import { checkStrategy as validateStrategy } from '../core/lab/validate.mjs';
import { report } from '../core/lab/report.mjs';
import { runBacktest } from '../core/lab/backtest.mjs';

const DAY = 86400, T0 = Date.UTC(2026, 0, 5) / 1000;
// bars from [o,h,l,c] rows, one per day
const mk = (rows) => rows.map(([o, h, l, c], i) => ({ t: T0 + i * DAY, o, h, l, c, v: 1000 }));
// enter long when the close crosses above `level`
const strat = (risk = {}, extra = {}) => ({
  side: 'long',
  entry: { logic: 'AND', rules: [{ left: { kind: 'price', source: 'close' }, op: 'cross_above', right: { kind: 'const', value: 100 } }] },
  risk, ...extra,
});
const flat = (n, px = 99) => Array.from({ length: n }, () => [px, px + 0.5, px - 0.5, px]);

test('desk fill: enters at the next open; stop and target priced off the decision close', () => {
  const bars = mk([...flat(3), [99, 101, 99, 101], [102, 103, 101.5, 102.5], [102.5, 104.5, 102, 104]]);
  const { trades } = simulate(bars, strat({ sl: { type: 'points', value: 2 }, tp: { type: 'points', value: 3 } }), { fill: 'desk' });
  assert.equal(trades.length, 1);
  const t = trades[0];
  assert.deepEqual([t.entry, t.stop, t.exit, t.reason, t.entryBar, t.exitBar], [102, 99, 104, 'TP', 4, 5]);
  assert.equal(t.r, +((104 - 102) / (102 - 99)).toFixed(3));
});

test('close fill: the entry bar’s own high and low cannot hit the brackets (no look-ahead)', () => {
  // decision bar closes at 101 but its high was 110 — a target at 104 must NOT be filled on it
  const bars = mk([...flat(3), [99, 110, 99, 101], [101, 101.5, 100.5, 101], [101, 101.2, 100.8, 101]]);
  const { trades } = simulate(bars, strat({ sl: { type: 'points', value: 5 }, tp: { type: 'points', value: 3 } }), { fill: 'close' });
  assert.equal(trades.length, 1);
  assert.equal(trades[0].reason, 'open', 'the target was only reached BEFORE the entry');
  assert.equal(trades[0].entry, 101);
});

test('close fill on the last bar is reported as an open position, not dropped', () => {
  const bars = mk([...flat(3), [99, 101, 99, 101]]);
  const { trades } = simulate(bars, strat({ sl: { type: 'points', value: 2 } }), { fill: 'close' });
  assert.deepEqual(trades.map((t) => [t.reason, t.entry, t.exit]), [['open', 101, 101]]);
});

test('a bar that reaches both stop and target counts as a stop (the backtest must not flatter)', () => {
  const both = [102, 106, 98, 103];                         // after entry at 102: stop 99, target 105 — both inside this bar
  const bars = mk([...flat(3), [99, 101, 99, 101], both, [103, 103, 103, 103]]);
  const risk = { sl: { type: 'points', value: 2 }, tp: { type: 'points', value: 4 } };
  assert.equal(simulate(bars, strat(risk), { fill: 'desk' }).trades[0].reason, 'SL');
  assert.equal(simulate(bars, strat({ ...risk, stop_first: false }), { fill: 'desk' }).trades[0].reason, 'TP', 'optimistic order only on request');
});

test('a bar that opens beyond the target fills the target at that open', () => {
  const bars = mk([...flat(3), [99, 101, 99, 101], [101, 101.5, 100.5, 101], [108, 109, 97, 100]]);
  const t = simulate(bars, strat({ sl: { type: 'points', value: 2 }, tp: { type: 'points', value: 4 } }), { fill: 'desk' }).trades[0];
  assert.deepEqual([t.reason, t.exit], ['TP', 108]);
});

test('a gap through the stop fills at the open, not at the stop', () => {
  const bars = mk([...flat(3), [99, 101, 99, 101], [101, 101.5, 100.5, 101], [95, 96, 94, 95]]);
  const t = simulate(bars, strat({ sl: { type: 'points', value: 2 } }), { fill: 'desk' }).trades[0];
  assert.deepEqual([t.reason, t.exit], ['SL', 95]);
});

test('a trailing indicator stop moves on the last closed bar, never the bar it is tested on', () => {
  // trail = lowest low of 1 bar. Entry at bar 4's open. Bar 5's low is 104, so the stop
  // ENTERING bar 6 is 104, and bar 6 (low 103.5) stops out there. Using each bar's own low
  // would have set a 104 stop during bar 5 and "hit" it on that same bar (exit at bar 5).
  const bars = mk([...flat(3), [99, 101, 99, 101], [101, 105, 100.8, 105], [105, 106, 104, 105.8], [105.8, 108, 103.5, 107.5], [107.5, 108, 107, 108]]);
  const s = strat({ sl: { type: 'prim', anchor: 'lowest', source: 'low', params: { length: 1 } } });
  const t = simulate(bars, s, { fill: 'desk' }).trades[0];
  assert.deepEqual([t.reason, t.exit, t.exitBar], ['trail', 104, 6]);
});

test('costs are charged on both sides of every trade', () => {
  const bars = mk([...flat(3), [99, 101, 99, 101], [102, 103, 101.5, 102.5], [102.5, 104.5, 102, 104]]);
  const t = simulate(bars, strat({ sl: { type: 'points', value: 2 }, tp: { type: 'points', value: 3 } }), { fill: 'desk', costBps: 10 }).trades[0];
  assert.equal(t.gross, +((104 / 102 - 1) * 100).toFixed(4));
  assert.equal(t.ret, +(t.gross - 0.2).toFixed(4));
});

test('validation catches a strategy that cannot be run as written', () => {
  assert.equal(validateStrategy(strat()).ok, true);
  assert.match(validateStrategy({ ...strat(), side: 'up' }).errors.join(), /side/);
  assert.match(validateStrategy(strat({ targets: [{ fraction: 0.5, r_multiple: 2 }] })).errors.join(), /needs a stop/);
  assert.match(validateStrategy(strat({ sl: { type: 'points', value: 1 }, targets: [{ fraction: 0.7, r_multiple: 1 }, { fraction: 0.6, r_multiple: 2 }] })).errors.join(), /over 1/);
});

// ── report ──
const tr = (ret, i, o = {}) => ({ ret, r: ret / 2, reason: ret ? (ret > 0 ? 'TP' : 'SL') : 'exit', side: 'long', symbol: 'A', entry_ts: T0 + i * DAY, exit_ts: T0 + (i + 1) * DAY, bars_held: 1, ...o });

test('report: open positions stay out of the win rate; the numbers add up', () => {
  const r = report([tr(4, 0), tr(-2, 1), tr(0, 2), tr(9, 3, { reason: 'open' })]);
  assert.deepEqual([r.headline.trades, r.headline.wins, r.headline.losses, r.headline.breakeven], [3, 1, 1, 1]);
  assert.equal(r.headline.profitFactor, 2); assert.equal(r.headline.netProfit, 2);
  assert.equal(r.open.length, 1);
  assert.equal(r.equity.end, +(100 * 1.04 * 0.98).toFixed(2));
  assert.ok(r.warnings.some((w) => /still open/.test(w)) && r.warnings.some((w) => /small sample/.test(w)));
});

test('report: Sharpe annualises a calendar-daily series by 365', () => {
  const trades = Array.from({ length: 80 }, (_, i) => tr(i % 2 ? 1 : -0.5, i));
  const r = report(trades);
  const curve = [100]; for (const t of trades) curve.push(curve.at(-1) * (1 + t.ret / 100));
  const rets = curve.slice(1).map((e, i) => e / curve[i] - 1);
  const m = rets.reduce((a, b) => a + b, 0) / rets.length, sd = Math.sqrt(rets.reduce((a, x) => a + (x - m) ** 2, 0) / rets.length);
  assert.ok(Math.abs(r.ratios.sharpe - m / sd * Math.sqrt(365)) < 0.05, `${r.ratios.sharpe} vs ${m / sd * Math.sqrt(365)}`);   // the curve is kept in cents
});

// ── backtest runner ──
test('backtest: only trades entered inside the range count; account sizing risks the set budget', async () => {
  const rows = [...flat(70), [99, 101, 99, 101], [102, 103, 101.5, 102.5], [102.5, 104.5, 102, 104], ...flat(10, 104)];
  const bars = mk(rows);
  const day = (i) => new Date((T0 + i * DAY) * 1000).toISOString().slice(0, 10);
  const run = (start, acct) => runBacktest({ strategy: strat({ sl: { type: 'points', value: 2 }, tp: { type: 'points', value: 3 } }),
    universe: { symbols: ['abc'] }, start, end: day(rows.length - 1), fill: 'desk', accounting: acct }, { getBars: async () => ({ bars }) });
  assert.equal((await run(day(60), { mode: 'unit' })).trades.length, 1);
  assert.equal((await run(day(72), { mode: 'unit' })).trades.length, 0, 'entry before the range start is warm-up, not a trade');
  const acct = await run(day(60), { mode: 'account', startEquity: 10000, riskPct: 1 });
  const t = acct.trades[0];
  assert.equal(t.symbol, 'ABC');
  assert.equal(t.shares, Math.floor(100 / 3));                // $100 risk / $3 per share
  assert.equal(t.pnl, Math.round(t.shares * 2 * 100) / 100);  // +$2 a share
});

test('backtest account: a trade still running elsewhere does not size the next one, and cash is shared', async () => {
  // A: enters day 71, runs to the end (+big). B: enters day 75 while A is open.
  const up = [...flat(70), [99, 101, 99, 101], ...Array.from({ length: 20 }, (_, i) => [102 + i, 103 + i, 101.5 + i, 102.5 + i])];
  const late = [...flat(74), [99, 101, 99, 101], ...Array.from({ length: 16 }, () => [102, 102.5, 101.5, 102])];
  const day = (i) => new Date((T0 + i * DAY) * 1000).toISOString().slice(0, 10);
  const run = (acct) => runBacktest({ strategy: strat({ sl: { type: 'points', value: 2 } }), universe: { symbols: ['A', 'B'] },
    start: day(60), end: day(90), fill: 'desk', accounting: acct }, { getBars: async (s) => ({ bars: mk(s === 'A' ? up : late) }) });
  const r = await run({ mode: 'account', startEquity: 10000, riskPct: 1 });
  const [a, b] = ['A', 'B'].map((s) => r.trades.find((t) => t.symbol === s));
  assert.equal(a.reason, 'open'); assert.equal(b.reason, 'open');
  assert.equal(a.shares, Math.floor(100 / 3)); assert.equal(b.shares, Math.floor(100 / 3), 'B is sized on $10,000, not on A’s unrealised gain');
  // cash: with a $1,000 account and 100% risk, A takes the cash and B cannot be bought
  const small = await run({ mode: 'account', startEquity: 1000, riskPct: 100 });
  assert.equal(small.trades.find((t) => t.symbol === 'A').shares, Math.floor(1000 / 102));
  assert.equal(small.trades.some((t) => t.symbol === 'B'), false);
  assert.equal(small.report.account.skippedNoBuyingPower, 1);
});

// ── screener universes: no trading before the stock was found, no hidden sampling ──
import { runBacktestApi } from '../api/lab.mjs';
import { run as runIntradayEngine } from '../core/intradayBacktest.mjs';
import { spread, takePart } from '../core/sample.mjs';
import { fakeDb } from './helpers.mjs';
// 80 quiet days, then a cross above 100 on days 62 and 70
const twoCrosses = mk(Array.from({ length: 80 }, (_, i) => { const p = i === 62 || i === 70 ? 101 : 99; return [p, p + 0.5, p - 0.5, p]; }));
const dayOf = (i) => new Date((T0 + i * DAY) * 1000 + 15 * 3600e3).toISOString().slice(0, 10);
const noonBars = twoCrosses.map((b) => ({ ...b, t: b.t + 15 * 3600 }));
const exitNext = { left: { kind: 'price', source: 'close' }, op: 'lt', right: { kind: 'const', value: 100 } };
const quick = strat({}, { exit: { logic: 'AND', rules: [exitNext] } });
test('daily test on a screener: a stock is not traded before the screener found it', async () => {
  const go = (min, i, fill = 'desk') => runBacktestApi(fakeDb({ radar_history: [{ screen: 's', ticker: 'AAA', day: dayOf(i), first_seen_min: min }, { screen: 's', ticker: 'AAA', day: dayOf(75), first_seen_min: 0 }] }), 'u', { strategy: quick, universe: { kind: 'screener', screen: 'old:s', start: dayOf(0), end: dayOf(79) }, start: dayOf(0), end: dayOf(79), fill }, { getBars: async () => ({ bars: noonBars }) });
  const days = (r) => r.trades.map((t) => new Date(t.entry_ts * 1000).toISOString().slice(0, 10));
  assert.deepEqual(days(await go(6, 0)), [dayOf(63), dayOf(71)], 'found first: both trades');
  const late = await go(6, 65); assert.deepEqual(days(late), [dayOf(71)], 'the trade before it was found is gone'); assert.equal(late.report.coverage.pointInTime, true);
  assert.deepEqual(days(await go(6, 62)), [dayOf(63), dayOf(71)], 'found that day: buys the next morning');
  assert.deepEqual(days(await go(6, 62, 'close')), [dayOf(62), dayOf(70)]); assert.deepEqual(days(await go(400, 62, 'close')), [dayOf(70)], 'found after the close: cannot buy at that close');
});
test('daily test: a big universe is cut into parts that cover everything once, and says so', async () => {
  const all = Array.from({ length: 130 }, (_, i) => 'S' + i), db = () => fakeDb({ radar_history: all.map((ticker, i) => ({ screen: 's', ticker, day: dayOf(i % 60), first_seen_min: 0 })) });
  const seen = []; for (const part of [1, 2, 3]) { const r = await runBacktestApi(db(), 'u', { part, strategy: quick, universe: { kind: 'screener', screen: 'old:s', start: dayOf(0), end: dayOf(79) }, start: dayOf(0), end: dayOf(79) }, { getBars: async (s) => { seen.push(s); if (s === 'S7') return { bars: noonBars.slice(0, 10) }; return { bars: noonBars }; } }); assert.deepEqual([r.report.coverage.part, r.report.coverage.parts, r.report.coverage.found], [part, 3, 130]); if (r.report.coverage.tooShort.length) assert.deepEqual(r.report.coverage.tooShort, ['S7']); }
  assert.deepEqual([...seen].sort(), [...all].sort());
});
test('parts: each one is spread over the whole period, and always the same', () => {
  const list = Array.from({ length: 900 }, (_, i) => ({ day: i, id: 'k' + i })), k = (x) => x.id;
  for (const part of [1, 2, 3]) { const p = takePart(list, k, 300, part).items; const early = p.filter((x) => x.day < 300).length; assert.ok(early > 70 && early < 130, `part ${part}: ${early} from the first third`); }
  assert.deepEqual(takePart(list, k, 300, 2).items, takePart([...list].reverse(), k, 300, 2).items); assert.equal(takePart(list, k, 300, 99).part, 3); assert.equal(spread(list, k).length, 900);
});
test('minute test: early signals cannot block a real one, positions end at the close, errors are counted', async () => {
  const open = Date.parse('2026-12-22T14:30:00Z') / 1000, up = new Set([10, 40]);
  // closes above 100 at 09:40 and 10:10, stays open (no exit rule); after hours the price doubles
  const day = (d0) => Array.from({ length: 450 }, (_, i) => { const p = i >= 390 ? 200 : up.has(i) ? 101 : 99; return { t: d0 + i * 60, o: p, h: p, l: p, c: p, v: 1 }; });
  const go = (fsm, s = strat(), d = '2026-12-22', d0 = open) => runIntradayEngine([{ day: d, ticker: 'A', firstSeenMin: fsm }], new Map([[`${d}|A`, day(d0)]]), s, { fill: 'next_open' });
  assert.equal((await go(-30)).trades[0].entryEt, '09:41');
  const r = await go(20); assert.deepEqual(r.trades.map((t) => t.entryEt), ['10:11'], 'the 09:41 position would have been held all day'); assert.equal(r.trades[0].exit, 99, 'sold at the close, not after hours');
  assert.equal((await go(41)).trades.length, 0, 'found during that minute: its opening price is gone');
  const half = await go(-30, strat(), '2026-12-24', open + 2 * DAY); assert.equal(half.trades[0].barsHeld, 209 - 11, 'a half day ends at 13:00');
  const bad = await runIntradayEngine([{ day: '2026-12-22', ticker: 'A', firstSeenMin: 0 }], new Map([['2026-12-22|A', day(open)]]), strat(), { fill: 'nonsense' });
  assert.equal(bad.report.coverage.engineErrors, 1); assert.ok(bad.report.notes.some((x) => /NOT in the result/.test(x)));
});

import { runIntraday } from '../api/intraday.mjs';
import { stubFetch } from './helpers.mjs';
test('minute test: parts cover every stock-day once, and new prices are fetched across the period', async (t) => {
  process.env.POLYGON_API_KEY = 'k'.repeat(20); const f = stubFetch(() => ({ json: { results: [] } })); t.after(() => { f.restore(); delete process.env.POLYGON_API_KEY; });
  const db = fakeDb({ radar_screen_catalog: [{ screen: 's', name: 'S', first_day: dayOf(0), last_day: dayOf(79) }], radar_history: Array.from({ length: 700 }, (_, i) => ({ screen: 's', day: dayOf(Math.floor(i / 10)), ticker: 'T' + (i % 10), first_seen_min: 1 })) });
  const r = []; for (const part of [1, 2, 3]) r.push((await runIntraday(db, 'u', { screen: 'old:s', strategy: strat(), part })).report.fetch);
  assert.deepEqual(r.map((x) => [x.part, x.parts, x.universe, x.consideredThisRun]), [[1, 3, 700, 300], [2, 3, 700, 300], [3, 3, 700, 100]]);
  const days = db.tables.polygon_bars.map((x) => x.day).sort(); assert.equal(days.length, 15); assert.ok(days[0] < dayOf(25) && days.at(-1) > dayOf(45), 'not only the first days');
});
