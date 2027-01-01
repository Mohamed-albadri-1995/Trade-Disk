// Trade-Disk — testing a strategy on futures: joining two contracts, the price levels, the strategy the other way round,
// trades and dollars worked out by hand, and the whole run with a stand-in for the internet. All prices here are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinContracts, levelSeries, longer, testMarket, turnAround } from '../core/lab/futures.mjs';
import { FUTURES_TEMPLATES } from '../core/lab/templates.mjs';
import { checkStrategy } from '../core/lab/validate.mjs';
import { summaryOf } from '../core/lab/summary.mjs';
import { marketOf } from '../core/futuresMarkets.mjs';
import { futuresMeta, futuresTrade, lastWhole, runFutures } from '../api/labFutures.mjs';
import { runBacktestApi, validate } from '../api/lab.mjs';
import { sayStrategy } from '../ui-shared/say.js';
import { fakeDb } from './helpers.mjs';

const ES = marketOf('ES'), HE = marketOf('HE'), ZT = marketOf('ZT'), SI = marketOf('SI'), FIRST = FUTURES_TEMPLATES.find((t) => t.id === 'fut-first30').doc, MICRO = { point: 5, fee: 0.95, slip: 1, tick: 0.25 };
const clock = (min) => { const m = (min + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
// a futures day in 5-minute candles. given: { 'HH:MM': [open, high, low, close] }; in between the price stays where it was, one step of `wide` up and down
function day(iso, given = {}, { from = -360, to = 1020, start = 5005, wide = 1 } = {}) {
  const out = [], t0 = Date.parse(`${iso}T05:00:00Z`) / 1000; let p = start;
  for (let min = from; min < to; min += 5) { const [o, h, l, c] = given[clock(min)] || [p, p + wide, p - wide, p]; out.push({ t: t0 + min * 60, o, h, l, c, v: 10 }); p = c; }
  return out;
}
const open30 = { '09:30': [5005, 5010, 5000, 5005] }, run = (bars, o = {}, doc = FIRST, m = ES) => testMarket(m, bars, doc, { ...MICRO, ...o });
const short = (t) => [t.side, t.entryEt, t.entry, t.exitEt, t.exit, t.reason, t.ret];

test('a change of contract: the older prices move onto the new contract, and the jump is no gain', () => {
  // the true price of the new contract, and a history that stood 40 points lower until the change
  const truth = Array.from({ length: 900 }, (_, i) => 5000 + Math.round(40 * Math.sin(i / 60)) / 4), change = 620, wobble = (i) => (Math.floor(i / 3) % 3 - 1) * 0.25;
  const bar = (i, p) => ({ t: 1_790_000_100 + i * 300, o: p, h: p + 1, l: p - 1, c: p, v: 5 });
  const front = truth.map((p, i) => bar(i, i < change ? p - 40 + wobble(i) : p)), own = truth.map((p, i) => bar(i, p)).filter((_, i) => i >= change || i % 3 === 0);
  const j = joinContracts(front, own, 0.25); assert.equal(j.patchy, false); assert.equal(j.changes.length, 1); assert.equal(j.changes[0].t, front[change].t); assert.equal(Math.abs(j.changes[0].gap), 40);
  assert.ok(Math.max(...j.bars.map((b, i) => Math.abs(b.c - truth[i]))) <= 0.25); assert.ok(j.bars.every((b) => Number.isInteger(b.c / 0.25))); assert.equal(front[0].c, truth[0] - 40 + wobble(0));   // the input stays as it was
  // the contract itself is traded well all the time: its own candles are enough
  const all = joinContracts(front, truth.map((p, i) => bar(i, p)), 0.25); assert.equal(all.changes.length, 0); assert.deepEqual(all.bars[0], bar(0, truth[0]));
  // no candles of its own, or a history that steps again and again: not good enough for a test
  assert.equal(joinContracts(front, [], 0.25).patchy, true); const steps = truth.map((p, i) => bar(i, i < 250 ? p - 40 : i < 620 ? p + 40 : p)); assert.equal(joinContracts(steps, own, 0.25).patchy, true);
});

test('longer candles keep first, highest, lowest and last', () => {
  const b = longer(day('2026-12-16', open30), 15), x = b.find((c) => c.t === Date.parse('2026-12-16T14:30:00Z') / 1000); assert.deepEqual(x, { t: x.t, o: 5005, h: 5010, l: 5000, c: 5005, v: 30 }); assert.equal(b.length, 92);
});

test('a level is known when its time is over, and never changes because of what comes later', () => {
  const bars = [...day('2026-12-15', { '11:00': [5005, 5050, 4950, 5008] }), ...day('2026-12-16', { ...open30, '03:00': [5005, 5020, 4990, 5005] })], s = levelSeries(bars, ES.day), i = (hm) => bars.findIndex((b) => b.t === Date.parse(`2026-12-16T${hm}:00Z`) / 1000);
  assert.ok(Number.isNaN(s['first_range.high.30'][i('14:50')])); assert.equal(s['first_range.high.30'][i('14:55')], 5010); assert.equal(s['first_range.low.30'][i('20:00')], 5000); assert.equal(s['first_range.high.5'][i('14:30')], 5010);
  assert.ok(Number.isNaN(s['night_range.high'][i('14:20')])); assert.equal(s['night_range.high'][i('14:25')], 5020); assert.equal(s['night_range.low'][i('20:00')], 4990);
  assert.equal(s['yesterday.high'][i('05:00')], 5050); assert.equal(s['yesterday.low'][i('20:00')], 4950); assert.ok(Number.isNaN(s['yesterday.high'][10])); assert.ok(Number.isNaN(s['first_range.high.30'][i('05:00')]));
  for (const n of [40, 200, 276, 300, 460, 470, 480, 552]) { const cut = levelSeries(bars.slice(0, n), ES.day); for (const k of Object.keys(s)) assert.ok(Object.is(cut[k]?.[n - 1] ?? NaN, s[k][n - 1]), `${k} at ${n}`); }
});

test('one trade by hand: the next open, a target that must be passed, fees and worse prices, in dollars', () => {
  // closes above 5010 at 10:05 → bought at 5012; risk 12 points → target 5030, only touched at 10:30, passed at 10:40
  const d = day('2026-12-16', { ...open30, '10:05': [5005, 5013, 5004, 5012], '10:30': [5012, 5030, 5011, 5020], '10:40': [5020, 5030.25, 5019, 5025] }), r = run(d), t = r.trades[0];
  assert.equal(r.trades.length, 1); assert.deepEqual(short(t), ['long', '10:10', 5012, '10:40', 5030, 'TP', 85.6]);   // (18 − 0.38 fees − 0.5 worse price) × $5
  assert.equal(t.stop, 5000); assert.equal(t.targets[0].price, 5030); assert.equal(t.risk, 60); assert.equal(t.cost, 4.4); assert.equal(t.points, 17.12); assert.equal(t.r, 1.427); assert.ok(Math.abs(t.mfe - 91.25) < 0.2); assert.equal(Math.round(t.mae), -5); assert.equal(t.day, '2026-12-16');
  assert.equal(run(d, { fee: 0, slip: 0 }).trades[0].ret, 90); assert.equal(run(d, { point: 50, fee: 2.9 }).trades[0].ret, 50 * 18 - 5.8 - 25);
});

test('stop first when one candle reached both, a gap costs more, and the day ends at 16:00', () => {
  const up = { ...open30, '10:05': [5005, 5013, 5004, 5012] }, one = (x, o) => short(run(day('2026-12-16', { ...up, ...x }), o).trades[0]);
  assert.deepEqual(one({ '10:30': [5012, 5031, 4999, 5012] }), ['long', '10:10', 5012, '10:30', 5000, 'SL', -64.4]); assert.deepEqual(one({ '10:30': [4995, 4996, 4990, 4992] }), ['long', '10:10', 5012, '10:30', 4995, 'SL', -89.4]);
  assert.deepEqual(one({ '11:00': [5012, 5016, 5012, 5015] }), ['long', '10:10', 5012, '16:00', 5015, 'end', 10.6]); assert.deepEqual(one({ '16:20': [5012, 5040, 5012, 5039] }, { hours: 'full' }), ['long', '10:10', 5012, '16:20', 5030, 'TP', 85.6]);
});

test('equal prices count as reached, on steps that computers cannot write exactly', () => {
  // silver moves in 0.005: sold short at 53.17, stop at the high of the first 30 minutes, 53.47, which is touched exactly
  const down = { '08:20': [53.3, 53.47, 53.22, 53.3], '08:55': [53.3, 53.3, 53.15, 53.17] }, o = { tick: 0.005, point: 1000, fee: 0, slip: 0 }, doc = turnAround(FIRST), base = { start: 53.3, wide: 0.01 };
  assert.deepEqual(short(run(day('2026-12-16', { ...down, '09:30': [53.17, 53.47, 53.17, 53.2] }, base), o, doc, SI).trades[0]), ['short', '09:00', 53.17, '09:30', 53.47, 'SL', -300]);
  assert.deepEqual(short(run(day('2026-12-16', { ...down, '09:30': [53.17, 53.17, 52.715, 52.8] }, base), o, doc, SI).trades[0]), ['short', '09:00', 53.17, '09:30', 52.72, 'TP', 450]);
  // the 2-year bond moves in 1/256: eleven digits, and the stop still stands exactly on the high
  const s = 1 / 256, z = run(day('2026-12-16', { '08:20': [101.765625, 101.76953125, 101.75, 101.765625], '08:55': [101.765625, 101.765625, 101.74, 101.7421875] }, { start: 101.765625, wide: s }), { tick: s, point: 2000, fee: 0, slip: 0 }, doc, ZT).trades[0];
  assert.equal(z.stop, 101.76953125); assert.equal(z.entry, 101.7421875);
});

test('both ways: one position at a time, and the one that came first stays', () => {
  // sold short at 4998, stopped out at 5010 in the candle that also closes above the range: bought at the next open
  const d = day('2026-12-16', { ...open30, '10:05': [5005, 5005, 4997, 4998], '10:30': [4998, 5011, 4997, 5010.5] }), r = run(d, { both: true });
  assert.deepEqual(r.trades.map(short), [['short', '10:10', 4998, '10:30', 5010, 'SL', -64.4], ['long', '10:35', 5010.5, '16:00', 5010.5, 'end', -4.4]]); assert.equal(run(d).trades.length, 1);
  // a stop far away: the long position is still open when the short signal comes, so that signal is left alone
  const far = { ...FIRST, risk: { sl: { type: 'points', value: 100 }, max_entries_per_day: 1 } }, two = run(day('2026-12-16', { ...open30, '10:05': [5005, 5013, 5004, 5012], '10:30': [5012, 5012, 4990, 4995] }), { both: true }, far);
  assert.deepEqual(two.trades.map(short), [['long', '10:10', 5012, '16:00', 4995, 'end', -89.4]]);
});

test('hours: between two times, until a day, and yesterday’s last candle opens nothing this morning', () => {
  const d = [...day('2026-12-15', { ...open30, '10:05': [5005, 5013, 5004, 5012] }), ...day('2026-12-16', { ...open30, '10:05': [5005, 5013, 5004, 5012] })];
  assert.deepEqual(run(d).trades.map((t) => t.day), ['2026-12-15', '2026-12-16']); assert.equal(run(d, { until: '2026-12-15' }).trades.length, 1); assert.equal(run(d, { window: [660, 720] }).trades.length, 0); assert.equal(run(d, { window: [600, 615] }).trades.length, 2);
  // lean hogs have no night: the last candle of the day breaks the range, the next candle is tomorrow's first
  const hours = { from: HE.day[0], to: HE.day[1], start: 60, wide: 0.05 }, last = clock(HE.day[1] - 5), first = { '09:30': [60, 60.2, 59.8, 60] }, o = { tick: 0.025, point: 400, fee: 0, slip: 0 };
  const hogs = [...day('2026-12-15', { ...first, [last]: [60, 60.5, 60, 60.4] }, hours), ...day('2026-12-16', first, hours)]; assert.equal(run(hogs, o, FIRST, HE).trades.length, 0); assert.equal(run(hogs, { ...o, hours: 'hold' }, FIRST, HE).trades[0].entryEt, '09:30');
});

test('open overnight, and longer candles', () => {
  const d = [...day('2026-12-15', { ...open30, '10:05': [5005, 5013, 5004, 5012] }), ...day('2026-12-16', { '03:00': [5005, 5031, 5005, 5030] })];
  assert.deepEqual(short(run(d, { hours: 'hold' }).trades[0]), ['long', '10:10', 5012, '03:00', 5030, 'TP', 85.6]); assert.equal(run(d.slice(0, 300), { hours: 'hold' }).trades[0].reason, 'open');
  const q = run(day('2026-12-16', { ...open30, '10:10': [5005, 5013, 5004, 5012] }), { minutes: 15 }).trades[0]; assert.deepEqual([q.entryEt, q.entry, q.reason], ['10:15', 5012, 'end']);   // the 10:00 candle of 15 minutes closes at 5012
  assert.deepEqual(run(d.slice(0, 20)), { trades: [], days: 0, alreadyTrue: 0, bars: d.slice(0, 20), prims: new Map() });
});

test('the other way round: highs become lows, 30 becomes 70, and a fixed price cannot be turned', () => {
  const t = turnAround(FIRST), c = { kind: 'price', source: 'close' }, rule = (left, op, right) => ({ side: 'long', entry: { logic: 'AND', rules: [{ left, op, right }] } }), rsi = { kind: 'primitive', name: 'rsi', params: { length: 14 } };
  assert.equal(t.side, 'short'); assert.equal(t.entry.rules[0].op, 'cross_below'); assert.equal(t.entry.rules[0].right.sub, 'low'); assert.equal(t.risk.sl.sub, 'high'); assert.deepEqual(turnAround(t), FIRST);
  assert.equal(turnAround(rule(rsi, 'lt', { kind: 'const', value: 30 })).entry.rules[0].right.value, 70); assert.equal(turnAround(rule(c, 'gt', { kind: 'const', value: 5000 })), null);
  const busy = rule({ kind: 'primitive', name: 'rel_volume', params: {} }, 'gt', { kind: 'const', value: 2 }); assert.deepEqual(turnAround(busy).entry, busy.entry);
  for (const x of FUTURES_TEMPLATES) { const o = turnAround(x.doc); assert.ok(o, x.id); assert.equal(checkStrategy(x.doc).ok, true, x.id); assert.equal(checkStrategy(o).ok, true, x.id); assert.deepEqual(turnAround(o), x.doc, x.id); assert.equal(x.doc.market, 'futures'); }
  assert.equal(validate(FIRST, '5m').turned.side, 'short'); assert.equal('turned' in validate({ ...rule(c, 'gt', rsi) }, '5m'), false);
});

test('the futures levels exist only on futures, in plain words, and the two sides do not mix', async () => {
  assert.match(checkStrategy({ ...FIRST, market: undefined }).errors.join(' '), /only on futures/); await assert.rejects(runBacktestApi(fakeDb(), 'me', { strategy: FIRST, symbols: ['AAPL'] }), /futures side/);
  const words = Object.fromEntries(sayStrategy(FIRST, { primitives: [] })); assert.equal(words['Buys when'], 'close crosses above the high of the first 30 minutes'); assert.match(words.Risk, /^Stop at the low of the first 30 minutes, fixed at entry\./);
  const m = futuresMeta(); assert.ok(!m.markets.some((x) => ['BTC', 'ETH'].includes(x.key)) && !m.groups.crypto); assert.equal(m.markets.find((x) => x.key === 'ES').micro.point, 5);
});

test('the summary of a futures test speaks dollars, that of a stock test still percent', () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ symbol: 'ES', side: 'long', day: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), entry_ts: Date.UTC(2026, 9, 1 + i, 15) / 1000, ret: i % 2 ? -30 : 10, r: i % 2 ? -1 : 0.3, cost: 4.4, reason: 'end', bars_held: 3 }));
  const s = summaryOf(rows, { intraday: true, unit: '$' }); assert.equal(s.unit, '$'); assert.equal(s.avg, -10); assert.deepEqual(s.verdict.why, ['An average of −$10.00 a trade after costs.']); assert.match(s.basis, /one contract/); const p = summaryOf(rows, { intraday: true }); assert.equal('unit' in p, false); assert.deepEqual(p.verdict.why, ['An average of -10% a trade after costs.']);
});

test('which day is over: the day session at 16:00, the whole day at 17:00, candles half an hour late', () => {
  for (const [t, a, b] of [['2026-12-30T21:40:00Z', '2026-12-29', '2026-12-29'], ['2026-12-30T21:50:00Z', '2026-12-30', '2026-12-29'], ['2026-12-30T22:50:00Z', '2026-12-30', '2026-12-30'], ['2026-12-31T04:00:00Z', '2026-12-30', '2026-12-30'], ['2027-01-03T12:00:00Z', '2026-12-31', '2026-12-31'], ['2027-01-04T15:00:00Z', '2026-12-31', '2026-12-31']]) assert.deepEqual([lastWhole(Date.parse(t)), lastWhole(Date.parse(t), 'full')], [a, b], t);
});

test('a whole run: fetched, tested, saved as its own kind, and one trade shown again with its levels', async () => {
  const days = ['2026-12-14', '2026-12-15', '2026-12-16'], up = { ...open30, '10:05': [5005, 5013, 5004, 5012], '10:40': [5012, 5031, 5012, 5030] }, prices = days.flatMap((d) => day(d, up)), asked = [], sb = fakeDb(), now = Date.parse('2026-12-17T06:00:00Z');
  const deps = { now, chart: async (s) => { asked.push(s); if (s.startsWith('GC')) throw new Error('no answer'); return { bars: prices }; }, contracts: async () => [{ key: 'ES', tick: 0.25, contract: { month: 'Mar 2027', yahoo: 'ESH27.CME' } }, { key: 'GC', tick: 0.1, contract: null }] };
  const r = await runFutures(sb, 'me', { markets: ['ES', 'GC', 'CL', 'BTC', 'nothing'], strategy: FIRST, direction: 'both', start: '2026-12-15' }, deps), row = sb.tables.lab_backtest[0], [es, gc, cl] = r.report.coverage.markets;
  assert.match(r.id, /^ft-/); assert.equal(row.spec.kind, 'futures'); assert.equal(row.owner_id, 'me'); assert.deepEqual(row.spec.markets, ['ES', 'GC', 'CL']); assert.deepEqual(asked.sort(), ['ES=F', 'ESH27.CME', 'GC=F']);
  assert.deepEqual([es.trades, es.days, es.contract, es.size, es.from, es.to], [2, 2, 'Mar 2027', 'MES', '2026-12-15', '2026-12-16']); assert.equal(gc.error, 'no answer'); assert.equal(cl.error, 'no price right now'); assert.equal(r.report.run.status, 'partial'); assert.equal(r.report.summary.unit, '$'); assert.equal(r.report.summary.trades, 2);
  assert.deepEqual(r.trades.map(short), [['long', '10:10', 5012, '10:40', 5030, 'TP', 85.6], ['long', '10:10', 5012, '10:40', 5030, 'TP', 85.6]]);
  const c = await futuresTrade(sb, row, r.trades[1], deps); assert.equal(c.changed, false); assert.equal(c.bars.length, 276); assert.deepEqual(c.levels.map((l) => [l.label, l.price]), [['First 30 min: high', 5010], ['First 30 min: low', 5000]]); assert.ok(c.conditions); assert.equal(c.contract, 'Mar 2027');
  const other = await futuresTrade(sb, row, r.trades[1], { ...deps, chart: async () => ({ bars: days.flatMap((d) => day(d, { ...up, '10:40': [5012, 5013, 5011, 5012] })) }) }); assert.equal(other.changed, true);
  await assert.rejects(runFutures(sb, 'me', { markets: [], strategy: FIRST }, deps), /at least one market/); await assert.rejects(runFutures(sb, 'me', { markets: ['GC'], strategy: FIRST }, deps), /no prices for GC/);
  await assert.rejects(runFutures(sb, 'me', { markets: ['ES'], direction: 'turned', strategy: { side: 'long', entry: { logic: 'AND', rules: [{ left: { kind: 'price', source: 'close' }, op: 'gt', right: { kind: 'const', value: 5000 } }] }, risk: {} } }, deps), /cannot be turned around/);
});
