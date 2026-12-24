// The Screener Evaluation engine (core/evaluation): time, ruler, moves, trade, controls, answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METHOD } from '../core/evaluation/method.mjs';
import { candidates, clock, entryBar, entryFor, nextSession, sameEntry, secondsAt } from '../core/evaluation/time.mjs';
import { baseline, intradayWindows, outcome, rank, swingWindows } from '../core/evaluation/movement.mjs';
import { referenceTrade } from '../core/evaluation/trade.mjs';
import { TESTS, matchControls, matchReport } from '../core/evaluation/controls.mjs';
import { blockOf, clustered, falseDiscovery, overlapShare, random, spanOf, tQuantile, tTail } from '../core/evaluation/stats.mjs';
import { assess, decide, evaluate } from '../core/evaluation/verdict.mjs';
import { describe } from '../core/evaluation/report.mjs';
import { SCREENERS } from '../core/screeners.mjs';
import { closeMinute, parts, sessionIsToday } from '../core/calendar.mjs';
import { minuteOf } from '../core/outcomes.mjs';
import { minuteIn, windowDue } from '../core/scheduler.mjs';

const at = (day, h, m, s = 0) => secondsAt(day, h * 60 + m) + s, near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/* ---------------------------------------------------------------- clock changes */
test('clock change: 09:35 New York is the right moment in summer, in winter and on both sides of the change', () => {
  const utc = (d) => new Date(at(d, 9, 35) * 1000).toISOString();
  assert.equal(utc('2026-03-06'), '2026-03-06T14:35:00.000Z'); assert.equal(utc('2026-03-09'), '2026-03-09T13:35:00.000Z');   // clocks go forward on 8 March
  assert.equal(utc('2026-10-30'), '2026-10-30T13:35:00.000Z'); assert.equal(utc('2026-11-02'), '2026-11-02T14:35:00.000Z');   // and back on 1 November
  for (const d of ['2026-03-08', '2026-11-01']) for (const m of [0, 575, 1439]) assert.deepEqual([clock(secondsAt(d, m)).day, clock(secondsAt(d, m)).min], [d, m]);
  assert.throws(() => secondsAt('2026-03-08', 150), /no such/, '02:30 did not exist that day');
});
test('clock change: the schedule, Radar’s session check and the Research clock follow New York', () => {
  for (const [iso, open] of [['2026-10-30T13:35:00Z', true], ['2026-11-02T14:35:00Z', true], ['2026-03-06T14:35:00Z', true], ['2026-03-09T13:35:00Z', true], ['2026-11-02T08:59:00Z', false], ['2026-10-30T08:00:00Z', true]]) {
    const now = new Date(iso); assert.equal(sessionIsToday(now), open, iso);
    if (iso.slice(14, 16) === '35') { assert.equal(minuteIn('America/New_York', now), 575); assert.equal(minuteOf(now / 1000), 575); assert.equal(windowDue(minuteIn('America/New_York', now), { start: '09:30', end: '10:00', every: 5 }), true); }
  }
  assert.equal(parts('America/New_York', new Date('2026-11-01T05:30:00Z')).hh, 1); assert.equal(parts('America/New_York', new Date('2026-11-01T06:30:00Z')).hh, 1, 'the hour that happens twice');
});

/* ---------------------------------------------------------------- entry */
test('entry: before the open → 09:35; during the market → the next minute, never before 09:35; after the close → 09:35 next session', () => {
  const e = (d, h, m, s) => { const x = entryFor(at(d, h, m, s)); return [x.phase, x.session, x.minute, x.rule]; };
  assert.deepEqual(e('2026-12-21', 7, 12), ['premarket', '2026-12-21', 575, 'open-0935']); assert.deepEqual(e('2026-12-21', 9, 29, 59), ['premarket', '2026-12-21', 575, 'open-0935']);
  for (const [m, sec] of [[30, 0], [31, 5], [33, 59], [34, 0], [34, 59]]) assert.deepEqual(e('2026-12-21', 9, m, sec), ['regular', '2026-12-21', 575, 'open-0935'], `found at 09:${m}`);
  assert.deepEqual(e('2026-12-21', 9, 35, 0), ['regular', '2026-12-21', 576, 'next-minute']); for (let m = 0; m < 1440; m++) assert.ok(entryFor(at('2026-11-02', 0, 0) + m * 60).minute >= 575);
  assert.deepEqual(e('2026-12-21', 11, 0, 3), ['regular', '2026-12-21', 661, 'next-minute']); assert.deepEqual(e('2026-12-21', 11, 0, 0), ['regular', '2026-12-21', 661, 'next-minute']);
  assert.deepEqual(e('2026-12-21', 15, 59, 5), ['regular', '2026-12-22', 575, 'next-session-0935']); assert.deepEqual(e('2026-12-21', 17, 0), ['afterhours', '2026-12-22', 575, 'next-session-0935']);
  assert.deepEqual(e('2026-11-27', 13, 5), ['afterhours', '2026-11-30', 575, 'next-session-0935'], 'half day: shut at 13:00, then a weekend');
  assert.deepEqual(e('2026-12-24', 18, 0), ['afterhours', '2026-12-28', 575, 'next-session-0935'], 'Christmas and a weekend'); assert.deepEqual(e('2026-12-26', 12, 0), ['closed', '2026-12-28', 575, 'next-session-0935']);
  assert.equal(nextSession('2025-01-08'), '2025-01-10', 'the day of mourning'); assert.throws(() => entryFor(NaN), /exact time/);
});
test('entry: the past and the controls start at the same minute as the find, never before 09:35', () => {
  const s = Array.from({ length: 30 }, (_, i) => ({ day: `d${10 + i}`, close: 100 })), asked = new Set(), price = (d, m) => { asked.add(m); return 100; };
  swingWindows(s, 5, { session: 'd35', minute: 611 }, price); assert.deepEqual([...asked], [611], 'a find at 10:10 is compared with 10:11 on every past day');
  for (const minute of [570, 572, 574, undefined]) { assert.throws(() => sameEntry({ session: 'x', minute }), /before 09:35/); assert.throws(() => swingWindows(s, 5, { session: 'd35', minute }, price), /before 09:35/); assert.throws(() => intradayWindows([], 60, { session: 'd35', minute }, (t) => t), /before 09:35/); }
  const rows = market({ seed: 1, days: 3 }), bad = (x) => assess([x], 'long', { track: 'swing', horizon: 5, method: M }); assert.throws(() => bad({ ...rows[0], entry: { ...rows[0].entry, minute: 572 } }), /before 09:35/);
  for (const e of [{ session: rows[0].session, minute: 576 }, { session: '2027-01-09', minute: 575 }]) assert.throws(() => bad({ ...rows[0], controls: [{ ...rows[0].controls[0], entry: e }] }), /same minute/);
});
test('entry: the bar in progress is never used, a wait is counted, no trade means no price', () => {
  const e = entryFor(at('2026-12-21', 10, 0, 20)), b = (h, m, v = 5) => ({ t: at('2026-12-21', h, m), o: 10, h: 10, l: 10, c: 10, v });
  assert.equal(entryBar([b(10, 0), b(10, 1)], e).late, 0); assert.equal(entryBar([b(10, 0), b(10, 1, 0), b(10, 9)], e).late, 8); assert.equal(entryBar([b(10, 0)], e), null);
});
test('candidates: repeats are one, rule versions stay apart, unknown rules are labelled, accounts never mix', () => {
  const f = (h, m, x = {}) => ({ account: 'a', screener: 's', symbol: 'AAA', discovered: at('2026-12-21', h, m), rules: 'v1', ...x });
  const c = candidates([f(11, 0), f(8, 0), f(9, 31), f(10, 0, { rules: null }), f(10, 0, { symbol: 'BBB' })]);
  assert.equal(c.length, 3); assert.deepEqual([c[0].seen, c[0].entry.minute, c[0].provenance], [3, 575, 'known']); assert.equal(c.find((x) => !x.rules).provenance, 'unknown');
  assert.throws(() => candidates([f(8, 0), f(8, 0, { account: 'b' })]), /two accounts/);
});

/* ---------------------------------------------------------------- the ruler */
const flat = (rs) => rs.map((r, i) => ({ start: `d${String(i).padStart(4, '0')}`, end: `d${String(i).padStart(4, '0')}`, r }));
const base = (rs, track = 'swing') => baseline(flat(rs), { track, before: 'e' });
test('U: the worked example, 1.4826 × the median distance from the median', () => {
  const rs = Array.from({ length: 121 }, (_, i) => 0.0005 + (i - 60) * 0.00027), b = base(rs), dist = [...rs].map((r) => Math.abs(r - 0.0005)).sort((x, y) => x - y)[60];
  near(b.median, 0.0005); near(b.mad, dist); near(b.U, 1.4826 * dist); assert.equal(b.status, 'short-history'); near(b.mad, 0.0081); near(b.U * 100, 1.2, 0.01);
});
test('U: too little history or no movement gives no U, never zero', () => {
  assert.deepEqual([base(Array(119).fill(0.01)).status, base(Array(119).fill(0.01)).U], ['baseline-insufficient', null]); assert.deepEqual([base(Array(252).fill(0)).status, base(Array(252).fill(0)).U], ['baseline-no-movement', null]);
  assert.equal(baseline(flat(Array(59).fill(0.01)), { track: 'intraday', before: 'e' }).status, 'baseline-insufficient'); assert.equal(base([]).n, 0);
});
test('U: a window that ends on or after the find is refused', () => {
  assert.throws(() => baseline([{ start: '2026-12-18', end: '2026-12-21', r: 0.1 }], { track: 'swing', before: '2026-12-21' }), /looking ahead/);
});
test('U: a few wild days hardly move it, and a change in recent movement is reported', () => {
  const r = random(1), rs = Array.from({ length: 252 }, () => 0.02 * normal(r)), b = base(rs), w = base(rs.map((x, i) => (i % 50 === 0 ? 0.9 : x)));
  near(b.U, 0.02, 0.003); assert.ok(Math.abs(w.U / b.U - 1) < 0.06); assert.equal(b.regime, 'same');
  assert.equal(base(rs.map((x, i) => (i >= 192 ? x * 3 : x))).regime, 'more-volatile'); assert.equal(base(rs.map((x, i) => (i >= 192 ? x / 3 : x))).regime, 'calmer');
});
test('swing past: same minute, closed before the entry day, each length on its own, holes left out', () => {
  const s = Array.from({ length: 300 }, (_, i) => ({ day: `d${String(i).padStart(3, '0')}`, close: 100 + i })), price = (d) => (d === 'd100' ? null : 99 + +d.slice(1)), on = { session: 'd290', minute: 575 };
  const w = swingWindows(s, 5, on, price); assert.equal(w.at(-1).end, 'd289'); assert.equal(w.at(-1).start, 'd284'); near(w.at(-1).r, Math.log(389 / 383)); assert.equal(w.length, 251); assert.ok(!w.some((x) => x.start === 'd100'));
  assert.equal(swingWindows(s, 20, on, price).at(-1).start, 'd269');
});
test('intraday past: same time of day and same length; a half day too short for it is left out', () => {
  const day = (d, close, from = 570) => ({ day: d, close, bars: Array.from({ length: close - from }, (_, i) => ({ t: from + i, o: 100, h: 101, l: 99, c: 100 + (from + i) / 1000, v: 1 })) }), m = (t) => t;
  const w = intradayWindows([day('a', 960), day('b', 780), day('c', 960, 704), day('d', 960, 720)], 120, { session: 'e', minute: 700 }, m); assert.deepEqual(w.map((x) => x.day ?? x.start), ['a', 'c'], 'b ends at 13:00; d first trades too late');
  near(w[0].r, Math.log((100 + 0.819) / 100)); near(intradayWindows([day('a', 960), day('e', 960)], 'close', { session: 'e', minute: 575 }, m)[0].r, Math.log((100 + 0.959) / 100));
});

/* ---------------------------------------------------------------- moves */
const FREE = { roundTripPct: 0, source: 'test', borrow: { status: 'unverified' } };
const B = { U: 0.02, status: 'ok', returns: Array.from({ length: 100 }, (_, i) => (i - 50) / 1000) }, bar = (o, h, l, c, i) => ({ o, h, l, c, at: i });
test('moves: where it ended, how far it went and what it touched first are three separate facts', () => {
  const o = outcome({ entry: 100, base: B, complete: true, steps: [bar(100, 104, 99, 103, 1), bar(103, 103, 95, 96, 2)] }), c = o.closing, x = o.excursion;
  near(c.ret, -0.04); near(c.z, Math.log(0.96) / 0.02); assert.deepEqual([c.band, c.exceptional], ['down', 'down']); near(c.percentile, rank(B.returns, Math.log(0.96)));
  near(x.longMfe, 0.04); near(x.longMae, -0.05); near(x.shortMfe, 0.05); near(x.shortMae, -0.04); near(x.highU, Math.log(1.04) / 0.02); assert.deepEqual([x.reachedUp, x.reachedDown], [1, 2], 'it reached both levels, and ended down');
  // went up 1.5 U, touched the target, and ended where it began: a touch, not a strong closing move
  const steps = [bar(100, 104, 99.5, 103, 1), bar(103, 103, 99.5, 100, 2)], q = outcome({ entry: 100, base: B, complete: true, steps }), t = referenceTrade({ side: 'long', entry: 100, U: 0.02, steps, costs: FREE }); assert.deepEqual([q.closing.band, q.excursion.reachedUp, t.exit], ['inside', 1, 'target']);
  const rows = [{ outcome: o, controls: [{ outcome: q }], trades: { long: t } }, { outcome: q, controls: [{ outcome: q }, { outcome: o }], trades: { long: t } }, { outcome: { status: 'no-prices' } }], d = describe(rows);
  assert.deepEqual([d.closing.finds.completed, d.closing.finds.strongUp, d.closing.finds.strongDown, d.closing.finds.inside], [2, 0, 0.5, 0.5]); assert.deepEqual([d.excursion.finds.reachedUp, d.excursion.finds.reachedDown, d.excursion.finds.reachedBoth], [1, 0.5, 0.5]); assert.deepEqual([d.firstTouch.long.target, d.firstTouch.long.stop, d.firstTouch.long.timeToTarget], [1, 0, 1]);
  assert.equal(d.closing.controls.strongDown, 0.25, 'each find’s controls share one vote'); assert.deepEqual(d.missing, { 'no-prices': 1 });
});
test('moves: unfinished, missing or unruled outcomes are never a zero return', () => {
  assert.equal(outcome({ entry: 100, base: B, complete: false, steps: [bar(1, 1, 1, 1, 1)] }).status, 'horizon-incomplete'); assert.equal(outcome({ entry: 100, base: B, complete: false, steps: [] }).status, 'no-prices');
  const o = outcome({ entry: 100, base: { U: null, status: 'baseline-insufficient' }, complete: true, steps: [bar(100, 101, 99, 100, 1)] }); assert.equal(o.status, 'baseline-insufficient'); assert.equal(o.closing.band, undefined); near(o.excursion.longMfe, 0.01);
});

/* ---------------------------------------------------------------- reference trade */
test('trade: target, stop, end of period, gaps, unknown order, both sides', () => {
  const T = (side, steps, roundTripPct = 0) => referenceTrade({ side, entry: 100, U: 0.02, steps, costs: { ...FREE, roundTripPct } }), up = 100 * Math.exp(0.03), dn = 100 * Math.exp(-0.02);
  let t = T('long', [bar(100, 101, 99, 100, 1), bar(100, 104, 99.9, 103, 2)]); assert.deepEqual([t.exit, t.at, t.ambiguous], ['target', 2, false]); near(t.price, up); near(t.r, (up - 100) / (100 - dn));
  t = T('long', [bar(100, 101, 97, 98, 1)]); assert.equal(t.exit, 'stop'); near(t.r, -1);
  t = T('long', [bar(100, 101, 99, 100.5, 1)]); assert.equal(t.exit, 'time'); near(t.net, 0.005);
  t = T('long', [bar(100, 100, 99, 99, 1), bar(90, 91, 89, 90, 2)]); assert.equal(t.price, 90); assert.ok(t.r < -5, 'a gap costs more than 1 R'); t = T('long', [bar(100, 100, 99, 99, 1), bar(110, 111, 80, 90, 2)]); assert.deepEqual([t.exit, t.price], ['target', 110]);
  t = T('long', [bar(100, 105, 95, 100, 1)]); assert.deepEqual([t.exit, t.ambiguous], ['stop', true]); near(t.r, -1); assert.ok(t.kinderR > 1.4);
  t = T('short', [bar(100, 101, 96, 97, 1)]); assert.equal(t.exit, 'target'); near(t.price, 100 * Math.exp(-0.03)); assert.ok(t.r > 0); assert.equal(t.borrow, 'unverified');
  t = T('short', [bar(100, 103, 99, 102, 1)]); assert.equal(t.exit, 'stop'); near(t.r, -1); t = T('short', [bar(100, 100, 99, 100, 1), bar(108, 109, 107, 108, 2)]); assert.equal(t.price, 108); assert.ok(t.r < -3);
  near(T('long', [bar(100, 101, 97, 98, 1)], 0.5).r, -1 - 0.005 / (1 - Math.exp(-0.02))); assert.equal(referenceTrade({ side: 'long', entry: 100, U: null, costs: FREE, steps: [bar(1, 1, 1, 1, 1)] }).status, 'no-trade');
});

test('trade: costs must be stated for both sides, and a short must say whether it could be borrowed', () => {
  const T = (side, costs, days = 10) => referenceTrade({ side, entry: 100, U: 0.02, costs, steps: [{ ...bar(100, 101, 99, 100, 1), days }] }), c = { roundTripPct: 0.3, source: 'measured spread' };
  for (const side of ['long', 'short']) for (const bad of [undefined, {}, { roundTripPct: 0.3 }, { source: 'x' }, { ...c, roundTripPct: -1 }, { ...c, roundTripPct: NaN }]) assert.throws(() => T(side, bad), /stated cost/);
  assert.throws(() => T('short', c), /borrowing/); assert.throws(() => T('short', { ...c, borrow: { status: 'verified' } }), /yearly fee/); assert.throws(() => T('both', c), /long or short/);
  near(T('long', c).net, -0.003); assert.deepEqual([T('long', c).borrow, T('long', c).costSource], [null, 'measured spread']);
  const no = T('short', { ...c, borrow: { status: 'unverified' } }); near(no.net, -0.003); assert.match(no.label, /borrowing not verified/);
  const yes = T('short', { ...c, borrow: { status: 'verified', feePctPerYear: 36, source: 'broker list' } }); near(yes.net, -0.003 - 0.36 * 10 / 360); assert.equal(yes.label, null); assert.throws(() => T('short', { ...c, borrow: { status: 'verified', feePctPerYear: 36, source: 'x' } }, null), /days held/);
});

/* ---------------------------------------------------------------- controls */
const ev = { symbol: 'EVT', session: '2026-12-21', asOf: '2026-12-18', price: 50, dollarVol: 1e7, volatility: 0.03, sector: 'Tech' }, u = (symbol, x = {}) => ({ symbol, asOf: '2026-12-18', price: 50, dollarVol: 1e7, volatility: 0.03, sector: 'Tech', ...x });
const V = { feature: 'relativeVolume', drop: [] }, pick = (e, all, picked = [], tests = V) => matchControls(e, all, { picked: new Set(picked), tests }), two = [u('X1'), u('X2')];
test('controls: similar, not picked, not itself, nearest first, never forced; every reason is counted', () => {
  const m = pick(ev, [u('EVT'), u('PICKED'), u('FAR', { price: 500 }), u('OTHER', { sector: 'Energy' }), u('B', { price: 55 }), u('A', { price: 55 }), u('C'), u('NOVOL', { volatility: null }), u('NOSEC', { sector: null })], ['EVT', 'PICKED']);
  assert.deepEqual(m.controls.map((c) => c.symbol), ['C', 'A', 'B']); assert.deepEqual([m.matched, m.available], [3, 3]); assert.deepEqual(m.left, { picked: 1, 'sector-unknown': 1, 'other-sector': 1, 'facts-missing': 1, 'not-similar': 1 });
  assert.match(pick({ ...ev, volatility: null }, [u('C')]).why, /volatility/); assert.deepEqual([pick(ev, Array.from({ length: 9 }, (_, i) => u(`S${i}`))).matched, pick(ev, Array.from({ length: 9 }, (_, i) => u(`S${i}`))).available], [5, 9]);
  const few = pick(ev, two); assert.deepEqual([few.status, few.matched, few.available], ['unmatched', 0, 2]); assert.match(few.why, /only 2 similar stocks, 3 are needed/);
});
test('controls: an unknown sector never passes as the same sector', () => {
  for (const sector of [null, undefined, '']) { const m = pick(ev, [...two, u('X3'), u('NOSEC', { sector })]); assert.ok(!m.controls.some((c) => c.symbol === 'NOSEC')); assert.equal(m.left['sector-unknown'], 1); const own = pick({ ...ev, sector }, [...two, u('X3')]); assert.equal(own.status, 'unmatched'); assert.match(own.why, /sector is unknown/); }
  const cap = pick({ ...ev, marketCap: 1e9 }, [...two.map((x) => ({ ...x, marketCap: 1.5e9 })), u('NOCAP'), u('BIG', { marketCap: 9e9 })]); assert.deepEqual(cap.controls.map((c) => [c.symbol, c.unverified]), [['X1', []], ['X2', []], ['NOCAP', ['marketCap']]], 'an unknown company size is shown, and comes last');
});
test('controls: background facts come from before the session, for the find too, and never include what is tested', () => {
  for (const asOf of ['2026-12-21', '2026-12-22', undefined]) { assert.throws(() => pick(ev, [u('C', { asOf })]), /dated before/); assert.throws(() => pick({ ...ev, asOf }, [u('C')]), /before the session/); }
  assert.throws(() => matchControls(ev, [u('C')], { tests: V }), /picked/); assert.throws(() => matchControls(ev, [u('C')], { picked: new Set() }), /what this screener tests/); assert.throws(() => pick(ev, two, [], { feature: 'volatility', drop: [] }), /cannot be matched on/); assert.throws(() => pick(ev, two, [], { feature: 'x', drop: ['shoes'] }), /unknown measure/);
  const m = pick(ev, [u('W1', { volatility: 0.2 }), u('W2', { volatility: 0.2 }), u('W3', { volatility: 0.2 })], [], { feature: 'volatility', drop: ['volatility'] }); assert.equal(m.status, 'ok'); assert.ok(!m.on.includes('volatility'));
  assert.deepEqual(Object.keys(TESTS).sort(), SCREENERS.map((x) => x.key).sort(), 'every built-in screener says what it tests');
});
test('controls: the report shows how many matched, how alike they are, repeats, and whether the tested feature still differs', () => {
  const pair = (i, x = {}, f = 1, own = 12) => ({ event: { ...u('E'), price: 50 + i, feature: own }, controls: Array.from({ length: 1 + (i % 5) }, (_, k) => ({ symbol: k ? `C${i}${k}` : 'SAME', feature: f, measures: { ...u('C'), price: 50 + i, ...x } })) }), all = (x, f, own) => matchReport([...Array.from({ length: 10 }, (_, i) => pair(i, x, f, own)), { event: u('Z'), controls: [] }]);
  const good = all(); assert.deepEqual([good.events, good.matched, good.averagePerEvent, good.balance, good.sameSector], [11, 10, 3, 'good', 1]); assert.deepEqual(good.perEvent, [1, 2, 2, 2, 2, 2]); near(good.mostUsed, 10 / 30); assert.equal(good.controlStocks, 21); assert.ok(good.worthControls < 9, 'one control used ten times is not ten controls');
  assert.deepEqual([good.feature.above, good.feature.state], [1, 'differs']); assert.equal(all({}, 12).feature.state, 'matched-away'); assert.equal(all({}, null).feature.state, 'unknown'); assert.equal(all({}, 5, 1).feature.state, 'differs', 'lower is a difference too');
  assert.equal(all({ price: 40 }).balance, 'poor'); assert.equal(all({ sector: 'Energy' }).sameSector, 0); assert.ok(Math.abs(all({ price: 40 }).measures.price.gap) > 1);
});

/* ---------------------------------------------------------------- statistics */
test('statistics: Student’s t against printed tables, false-discovery against a worked case', () => {
  for (const [q, df, t] of [[0.975, 1, 12.706], [0.975, 9, 2.262], [0.975, 29, 2.045], [0.95, 10, 1.812], [0.995, 5, 4.032]]) near(tQuantile(q, df), t, 0.001); near(tTail(0, 7), 0.5, 1e-9);
  assert.deepEqual(falseDiscovery([0.01, 0.04, 0.03, null, 0.5]).map((x) => x && +x.toFixed(4)), [0.05, 0.0667, 0.0667, null, 0.625], 'the unanswered question was asked too');
});
const facts = (n, f) => Array.from({ length: n }, (_, i) => ({ x: 0, block: i % 40, find: `f${i % 80}`, id: i, ...f(i) }));
test('statistics: same input, same answer; one busy day or one stock is not a hundred facts', () => {
  const r = random(5), free = facts(400, () => ({ x: normal(r) })), a = clustered(free); assert.deepEqual(clustered(free), a); near(a.se, 1 / 20, 0.012); assert.ok(a.effective > 200);
  for (const [k, n] of [['block', 40], ['find', 80]]) { const own = new Map(), rows = free.map((q) => { if (!own.has(q[k])) own.set(q[k], normal(r)); return { ...q, x: own.get(q[k]) + 0.1 * normal(r) }; }), b = clustered(rows); assert.ok(b.effective < n * 1.6, `${k} ${b.effective}`); assert.ok(b.se > 1.7 * a.se); }
});
test('statistics: several controls of one find are one vote, and a control shared by many finds is one stock', () => {
  const r = random(6), one = facts(400, () => ({ x: normal(r) })), five = one.flatMap((q) => Array.from({ length: 5 }, (_, k) => ({ ...q, w: 0.2, control: `c${q.id}-${k}` }))), a = clustered(one), b = clustered(five); assert.equal(b.n, 400); near(b.mean, a.mean); near(b.se, a.se, 0.002);
  const bad = Array.from({ length: 8 }, () => normal(r)), which = (q) => (q.id + Math.floor(q.id / 40)) % 8, shared = one.map((q) => ({ ...q, control: `c${which(q)}`, x: bad[which(q)] + 0.1 * normal(r) })), c = clustered(shared), blind = clustered(shared.map((q) => ({ ...q, control: `c${q.id}` }))); near(c.worth, 8); assert.ok(c.effective < 12, `${c.effective}`); assert.ok(c.se > 2.5 * blind.se);
  const swap = facts(300, (i) => ({ find: i % 2 ? 'HOT' : `f${i}`, control: i % 2 ? `c${i}` : 'HOT', x: i % 2 ? 1 : -1 })), split = clustered(swap.map((q) => ({ ...q, control: q.control === 'HOT' ? 'OTHER' : q.control }))); assert.ok(Math.abs(clustered(swap).se - split.se) > 1e-3, 'the same stock as find and as control is one stock');
});
test('statistics: holds that overlap are not separate; the range widens by the right amount', () => {
  assert.deepEqual([spanOf('swing', 5), spanOf('swing', 1), spanOf('intraday', 60)], [6, 2, 1]); assert.deepEqual([0, 5, 6, 11, 12].map((i) => blockOf(i, 6)), [0, 0, 1, 1, 2]); assert.equal(overlapShare(1), 1); near(overlapShare(200), 2 / 3, 0.01);
  // 400 made-up histories of one overlapping 6-session sum a day: how wrong is the average really, and what do we claim?
  const r = random(7); let real = 0, ours = 0, blind = 0; const N = 400, D = 240; for (let k = 0; k < N; k++) { const day = Array.from({ length: D + 6 }, () => normal(r)), rows = Array.from({ length: D }, (_, d) => ({ x: day.slice(d, d + 6).reduce((a, b) => a + b, 0), find: `f${d}`, id: d })), a = clustered(rows.map((q) => ({ ...q, block: blockOf(q.id, 6) })), undefined, { span: 6 }), b = clustered(rows.map((q) => ({ ...q, block: q.id }))); real += a.mean ** 2; ours += a.se ** 2; blind += b.se ** 2; }
  near(Math.sqrt(ours / real), 1, 0.12); assert.ok(Math.sqrt(blind / real) < 0.5, 'forgetting the overlap would claim less than half the real error');
});

/* ---------------------------------------------------------------- answers, on made-up markets */
// Every day and every stock has its own shock. lift = extra chance of a strong move the screener finds.
function market({ seed, days = 60, perDay = 10, lift = 0, edge = 0, down = 0, rules = 'v1', first = 0, borrow = 'unverified', pool = 150 }) {
  const r = random(seed), sticky = new Map(), rows = [], excursion = { longMfe: 0.01, longMae: -0.01, shortMfe: 0.01, shortMae: -0.01, reachedUp: null, reachedDown: null };
  for (let d = 0; d < days; d++) { const shock = 0.08 * normal(r); for (let i = 0; i < perDay; i++) {
    const symbol = `S${Math.floor(r() * pool / perDay) * perDay + i}`, session = new Date(Date.UTC(2027, 0, 1 + first + d)).toISOString().slice(0, 10), entry = { session, minute: 575 }; if (!sticky.has(symbol)) sticky.set(symbol, 0.05 * normal(r));
    const draw = (more) => { const x = r(), p = Math.min(0.9, Math.max(0.01, 0.13 + shock + more)), q = 0.09 + (more ? down : 0); return { status: 'ok', closing: { band: x < p ? 'up' : x > 1 - q ? 'down' : 'inside', ret: 0 }, excursion }; };
    const o = draw(lift + sticky.get(symbol)), t = (s) => ({ status: 'ok', exit: 'time', ambiguous: false, r: (s === 'long' ? 1 : -1) * edge + normal(r), kinderR: 0, costR: 0.1, costSource: 'test', borrow: s === 'short' ? borrow : null }), measures = { price: 50 + i, dollarVol: 1e7, volatility: 0.03, sector: 'Tech' };
    rows.push({ account: 'a', rules, symbol, session, sessionIndex: first + d, entry, measures, feature: 9 + r(), outcome: o, controls: Array.from({ length: 4 }, () => ({ symbol: `K${Math.floor(r() * 200)}`, entry, measures, feature: r(), outcome: draw(0) })), trades: { long: t('long'), short: t('short') } });
  } }
  return rows;
}
// a method that passed everything, to test what comes after; the real one is a draft and stays one
const M = { ...METHOD, status: 'frozen', frozenOn: '2027-03-01', calibration: { status: 'validated' } }, AT = (m) => ({ track: 'swing', horizon: 5, method: m }), long = (rows, m = M) => { const a = assess(rows, 'long', AT(m)); return decide(a, a.all.lift.p, { method: m }); };
test('answers: with no advantage in the market, one is hardly ever claimed', () => {
  let claims = 0, good = 0, covered = 0; const N = 120;
  for (let s = 0; s < N; s++) { const a = assess(market({ seed: 1000 + s, days: 66 }), 'long', AT(M)), k = decide(a, a.all.lift.p, { method: M }).key; if (k === 'preliminary' || k === 'good') claims++; if (k === 'good') good++; if (a.all.lift.low <= 0 && a.all.lift.high >= 0) covered++; }
  assert.equal(good, 0); assert.ok(claims <= N * 0.05, `${claims} of ${N}`); assert.ok(covered / N >= 0.92, `the 95% range held the truth ${covered} of ${N} times`);
});
test('answers: a real advantage is found, and only called good once unseen days confirm it', () => {
  let found = 0; for (let s = 0; s < 20; s++) if (['good', 'preliminary'].includes(long(market({ seed: 50 + s, days: 130, lift: 0.2, edge: 0.4 })).key)) found++; assert.ok(found >= 19, `${found}`);
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }); assert.equal(long(rows).key, 'good');
  assert.deepEqual(long(rows, { ...M, frozenOn: null }).key, 'preliminary', 'a method that is not frozen can prove nothing'); assert.ok(long(rows, { ...M, frozenOn: '2027-06-01' }).why.includes('few-unseen-finds'));
  const faded = [...market({ seed: 8, days: 60, lift: 0.35, edge: 0.6 }), ...market({ seed: 9, days: 80, first: 60, lift: 0, edge: 0 })]; assert.notEqual(long(faded).key, 'good', 'it stopped working on the unseen days');
});
test('answers: old finds with unknown rules, and a losing reference trade, cannot be good', () => {
  const k = long(market({ seed: 7, days: 160, lift: 0.25, edge: 0.5, rules: null })); assert.equal(k.key, 'preliminary'); assert.ok(k.why.includes('unknown-rules'));
  const l = long(market({ seed: 7, days: 160, lift: 0.25, edge: -0.6 })); assert.deepEqual([l.key, l.why[0]], ['none', 'moves-more-but-the-reference-trade-loses']);
});
test('answers: too little is "insufficient", a sure absence is "none", a sure disadvantage is "unfavorable"', () => {
  assert.equal(long(market({ seed: 3, days: 20, lift: 0.3 })).key, 'insufficient'); assert.equal(long([]).key, 'insufficient');
  assert.equal(long(market({ seed: 4, days: 300, perDay: 25, lift: 0 })).key, 'none'); assert.equal(long(market({ seed: 4, days: 300, perDay: 25, lift: -0.12 })).key, 'unfavorable');
  const one = market({ seed: 12, days: 160, lift: 0, edge: 0.5 }).map((x, i) => (i % 10 === 0 ? { ...x, symbol: 'ONE', outcome: { ...x.outcome, closing: { band: 'up', ret: 0.1 } } } : x)); assert.notEqual(long(one).key, 'good', 'owed to one stock');
  const gone = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }).map((x, i) => (i % 5 === 0 ? { ...x, outcome: { status: 'no-prices' } } : x)); assert.ok(long(gone).why.includes('missing-outcomes'));
});
test('answers: a short is never good while borrowing is unverified, however strong it looks', () => {
  const ask = (borrow, some = borrow) => { const rows = market({ seed: 7, days: 160, down: 0.3, lift: 0.0001, edge: -0.6, borrow }); rows[0].trades.short.borrow = some; const a = assess(rows, 'short', AT(M)); return decide(a, a.all.lift.p, { method: M }); };
  assert.deepEqual(ask('verified').key, 'good'); assert.deepEqual(ask('unverified'), { key: 'preliminary', why: ['borrow-not-verified'] }); assert.equal(ask('verified', 'unverified').key, 'preliminary', 'one unverified trade is enough'); assert.equal(ask('verified', null).key, 'preliminary');
});
test('answers: the method as it stands is a draft, so nothing can be good', () => {
  assert.deepEqual([METHOD.status, METHOD.frozenOn, METHOD.calibration.status], ['draft', null, 'exploratory']); const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 });
  const k = long(rows, METHOD); assert.equal(k.key, 'preliminary'); for (const w of ['method-is-a-draft', 'method-not-frozen', 'U-not-validated-at-the-entry-minute']) assert.ok(k.why.includes(w), w);
  assert.deepEqual(long(rows, { ...M, status: 'draft' }).why, ['method-is-a-draft']); assert.deepEqual(long(rows, { ...M, calibration: METHOD.calibration }).why, ['U-not-validated-at-the-entry-minute'], 'a date alone does not make it valid');
});
test('answers: the same few controls again and again, or controls that share the tested feature, are not proof', () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }), same = rows.map((x) => ({ ...x, controls: x.controls.map((c, i) => ({ ...c, symbol: `K${i}` })) })); assert.ok(long(same).why.includes('too-much-repeated-evidence'));
  assert.ok(long(rows.map((x) => ({ ...x, controls: x.controls.map((c) => ({ ...c, feature: x.feature })) }))).why.includes('feature-matched-away')); assert.ok(long(rows.map((x) => ({ ...x, controls: x.controls.map((c) => ({ ...c, feature: null })) }))).why.includes('feature-difference-not-shown'));
  assert.ok(long(rows.map((x) => ({ ...x, controls: x.controls.map((c) => ({ ...c, measures: { ...c.measures, price: 40 } })) }))).why.includes('controls-not-alike')); assert.ok(long(rows.map((x) => ({ ...x, controls: x.controls.slice(0, 2) }))).why.includes('few-controls'));
});
test('answers: accounts, rule versions and repeats cannot be mixed; every holding time is asked; the main one is chosen in advance', () => {
  const rows = market({ seed: 1 }), ask = (r) => assess(r, 'long', AT(M)); assert.throws(() => ask([...rows, { ...rows[0], account: 'b' }]), /two accounts/); assert.throws(() => ask([...rows, { ...rows[0], symbol: 'NEW', rules: 'v2' }]), /different rules/); assert.throws(() => ask([...rows, rows[0]]), /twice/);
  const weak = market({ seed: 2, days: 160 }), strong = market({ seed: 7, days: 160, lift: 0.3, edge: 0.5 }), group = (track, best) => METHOD.tracks[track].horizons.map((horizon) => ({ screener: 's', rules: 'v1', track, horizon, rows: horizon === best ? strong : weak })), e = evaluate([...group('swing', 1), ...group('intraday', 60)], { method: M });
  assert.equal(e.questions, 18); assert.equal(e.answers.find((x) => x.track === 'swing' && x.horizon === 1 && x.side === 'long').key, 'good'); assert.equal(e.verdicts.length, 2, 'swing and intraday stay apart'); assert.equal(e.reports.length, 9);
  assert.ok(!e.verdicts.find((v) => v.track === 'swing').key.startsWith('good'), 'the 1-session result cannot stand in for the 5-session one'); assert.equal(e.verdicts.find((v) => v.track === 'intraday').key, 'good-long');
  assert.throws(() => evaluate(group('swing', 1).slice(1), { method: M }), /every holding time/); assert.throws(() => evaluate([...group('swing', 1), ...group('swing', 1)], { method: M }), /every holding time/);
});
test('the method cannot be changed by accident', () => { assert.throws(() => { METHOD.minLift = 0; }); assert.throws(() => { METHOD.tracks.swing.minHistory = 1; }); assert.equal(METHOD.minLift, 0.05); });
test('good needs every single condition: take any one away and it is not good', () => {
  const full = () => ({ completed: 400, days: 60, symbols: 80, blocks: 40, coverage: 0.99, controlCoverage: 0.95, lift: { mean: 0.12, low: 0.07, high: 0.17, worth: 30 }, trade: { mean: 0.2, low: 0.05, high: 0.35, costed: true, borrow: 'verified' }, withoutBest: { symbol: 0.1, session: 0.1, control: 0.1 }, match: { balance: 'good', feature: { state: 'differs' } } });
  const ask = (change = () => {}, q = 0.001, m = M) => { const a = { side: 'long', provenance: 'known', all: full(), development: full(), unseen: full() }; change(a); return decide(a, q, { method: m }); };
  assert.equal(ask().key, 'good');
  const cases = { 'under 5 points': [(a) => { a.all.lift = { mean: 0.045, low: 0.01, high: 0.08, worth: 30 }; }, 'insufficient', 'too-uncertain'], 'range touches zero': [(a) => { a.all.lift.low = -0.01; }, 'insufficient', 'too-uncertain'],
    'no more on unseen days': [(a) => { a.unseen.lift = { mean: 0.02, low: -0.03, high: 0.07, worth: 30 }; }, 'preliminary', 'not-confirmed-on-unseen-days'], 'under 5 points on unseen days': [(a) => { a.unseen.lift = { mean: 0.04, low: 0.01, high: 0.07, worth: 30 }; }, 'preliminary', 'not-confirmed-on-unseen-days'],
    'trade unsure on unseen days': [(a) => { a.unseen.trade.low = -0.01; }, 'preliminary', 'reference-trade-not-confirmed-on-unseen-days'], 'trade lost before': [(a) => { a.development.trade.mean = -0.01; }, 'preliminary', 'reference-trade-not-positive'], 'trade loses': [(a) => { a.all.trade.high = -0.01; }, 'none', 'moves-more-but-the-reference-trade-loses'],
    'one stock': [(a) => { a.all.withoutBest.symbol = 0; }, 'preliminary', 'owed-to-one-stock-day-or-control'], 'one day': [(a) => { a.all.withoutBest.session = -0.01; }, 'preliminary', 'owed-to-one-stock-day-or-control'], 'unknown rules': [(a) => { a.provenance = 'unknown'; }, 'preliminary', 'unknown-rules'], 'few unseen': [(a) => { a.unseen.completed = 99; }, 'preliminary', 'few-unseen-finds'],
    'one control': [(a) => { a.all.withoutBest.control = 0; }, 'preliminary', 'owed-to-one-stock-day-or-control'], 'no stated costs': [(a) => { a.all.trade.costed = false; }, 'preliminary', 'costs-not-stated'], 'short not borrowed': [(a) => { a.side = 'short'; a.all.trade.borrow = 'unverified'; }, 'preliminary', 'borrow-not-verified'],
    'poor controls': [(a) => { a.all.match.balance = 'poor'; }, 'insufficient', 'controls-not-alike'], 'feature gone': [(a) => { a.all.match.feature.state = 'matched-away'; }, 'insufficient', 'feature-matched-away'], 'repeats': [(a) => { a.all.lift.worth = 9; }, 'insufficient', 'too-much-repeated-evidence'],
    '99 finds': [(a) => { a.all.completed = 99; }, 'insufficient', 'few-finds'], '29 days': [(a) => { a.all.days = 29; }, 'insufficient', 'few-days'], '29 stocks': [(a) => { a.all.symbols = 29; }, 'insufficient', 'few-stocks'], '9 periods': [(a) => { a.all.blocks = 9; }, 'insufficient', 'few-separate-periods'], 'missing results': [(a) => { a.all.coverage = 0.89; }, 'insufficient', 'missing-outcomes'], 'few controls': [(a) => { a.all.controlCoverage = 0.79; }, 'insufficient', 'few-controls'] };
  for (const [name, [change, key, why]] of Object.entries(cases)) { const k = ask(change); assert.equal(k.key, key, name); assert.ok(k.why.includes(why), `${name}: ${k.why}`); }
  assert.deepEqual(ask(undefined, 0.06), { key: 'insufficient', why: ['too-uncertain'] }, 'one lucky answer among many questions'); assert.deepEqual(ask(undefined, null).key, 'insufficient'); assert.deepEqual(ask(undefined, 0.001, { ...M, frozenOn: null }).why, ['method-not-frozen']);
});
