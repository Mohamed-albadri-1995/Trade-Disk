// The Screener Evaluation engine (core/evaluation): time, ruler, moves, trade, controls, answers.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { METHOD } from '../core/evaluation/method.mjs';
import { candidates, clock, entryBar, entryFor, nextSession, sameEntry, secondsAt } from '../core/evaluation/time.mjs';
import { baseline, intradayWindows, outcome, rank, swingWindows } from '../core/evaluation/movement.mjs';
import { heldTrade, referenceTrade } from '../core/evaluation/trade.mjs';
import { ageOf, matchControls, matchReport } from '../core/evaluation/controls.mjs';
import { TESTS } from '../core/evaluation/tests.mjs';
import { checkBorrow } from '../core/evaluation/borrow.mjs';
import { SIDES, checkPlan, planOf, plannedQuestions, testsOf } from '../core/evaluation/plan.mjs';
import { RELEASE } from '../core/evaluation/release.mjs';
import { trustedMethod } from '../core/evaluation/trusted.mjs';
import { EVIDENCE, engine } from './evaluation-release.mjs';
import { finalLook, freeze, intact } from '../core/evaluation/freeze.mjs';
import { blockOf, clustered, falseDiscovery, overlapShare, random, reaches, spanOf, tQuantile, tTail } from '../core/evaluation/stats.mjs';
import * as VERDICT from '../core/evaluation/verdict.mjs';
import { describe } from '../core/evaluation/report.mjs';
import { SCREENERS } from '../core/screeners.mjs';
const { assess, decide, evaluate } = VERDICT;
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
test('clock: the engine’s own clock agrees with the calendar’s, every hour of a year', () => {
  for (let s = Date.UTC(2026, 0, 1) / 1000; s < Date.UTC(2027, 0, 2) / 1000; s += 3600 * 1.75) { const p = parts('America/New_York', new Date(s * 1000)); assert.deepEqual(clock(s), { day: p.date, min: p.hh * 60 + p.mm, weekday: p.weekday }); }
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
  const rows = market({ seed: 1, days: 3 }), bad = (x) => assess([x], 'long', AT(M)); assert.throws(() => bad({ ...rows[0], entry: { ...rows[0].entry, minute: 572 } }), /before 09:35/);
  for (const e of [{ session: rows[0].session, minute: 576 }, { session: '2027-01-11', minute: 575 }]) assert.throws(() => bad({ ...rows[0], controls: [{ ...rows[0].controls[0], entry: e }] }), /same minute/);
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
const FREE = { roundTripPct: 0, source: 'test', borrow: { records: [] } };
const B = { U: 0.02, status: 'ok', returns: Array.from({ length: 100 }, (_, i) => (i - 50) / 1000) }, bar = (o, h, l, c, i) => ({ o, h, l, c, at: i, day: '2026-12-21' });
test('moves: where it ended, how far it went and what it touched first are three separate facts', () => {
  const o = outcome({ entry: 100, base: B, complete: true, steps: [bar(100, 104, 99, 103, 1), bar(103, 103, 95, 96, 2)] }), c = o.closing, x = o.excursion;
  near(c.ret, -0.04); near(c.z, Math.log(0.96) / 0.02); assert.deepEqual([c.band, c.exceptional], ['down', 'down']); near(c.percentile, rank(B.returns, Math.log(0.96)));
  near(x.longMfe, 0.04); near(x.longMae, -0.05); near(x.shortMfe, 0.05); near(x.shortMae, -0.04); near(x.highU, Math.log(1.04) / 0.02); assert.deepEqual([x.reachedUp, x.reachedDown], [1, 2], 'it reached both levels, and ended down');
  // went up 1.5 U, touched the target, and ended where it began: a touch, not a strong closing move
  const steps = [bar(100, 104, 99.5, 103, 1), bar(103, 103, 99.5, 100, 2)], q = outcome({ entry: 100, base: B, complete: true, steps }), t = referenceTrade({ side: 'long', entry: 100, U: 0.02, steps, costs: FREE }); assert.deepEqual([q.closing.band, q.excursion.reachedUp, t.exit], ['inside', 1, 'target']);
  const rows = [{ outcome: o, controls: [{ outcome: q }], trades: { long: t } }, { outcome: q, controls: [{ outcome: q }, { outcome: o }], trades: { long: t } }, { outcome: { status: 'no-prices' } }], d = describe(rows, { fewest: 1 }); assert.equal(describe(rows).closing.controls, null, 'fewer than 3 controls are not described');
  assert.deepEqual([d.closing.finds.completed, d.closing.finds.strongUp, d.closing.finds.strongDown, d.closing.finds.inside], [2, 0, 0.5, 0.5]); assert.deepEqual([d.excursion.finds.reachedUp, d.excursion.finds.reachedDown, d.excursion.finds.reachedBoth], [1, 0.5, 0.5]); assert.deepEqual([d.firstTouch.long.target, d.firstTouch.long.stop, d.firstTouch.long.timeToTarget], [1, 0, 1]);
  assert.equal(d.closing.controls.strongDown, 0.25, 'each find’s controls share one vote'); assert.deepEqual(d.missing, { 'no-prices': 1 });
});
test('moves: the space above the entry is the share of the way that lies above it, whatever U is', () => {
  const at = (steps, U = 0.02) => outcome({ entry: 100, base: { ...B, U }, complete: true, steps }).excursion, up = Math.log(1.04), down = -Math.log(0.95), path = [bar(100, 104, 99, 103, 1), bar(103, 103, 95, 96, 2)];
  near(at(path).above, up / (up + down)); near(at(path, 0.07).above, up / (up + down)); near(at(path).highU / (at(path).highU - at(path).lowU), up / (up + down));
  assert.equal(at([bar(100, 100, 100, 100, 1)]).above, 0.5, 'it never moved: no side'); assert.equal(at([bar(100, 103, 100, 101, 1)]).above, 1); assert.equal(at([bar(100, 100, 97, 99, 1)]).above, 0);
  // the same path upside down: the same share, on the other side
  const flip = path.map((s) => ({ ...s, o: 1e4 / s.o, h: 1e4 / s.l, l: 1e4 / s.h, c: 1e4 / s.c })); near(at(flip).above, 1 - at(path).above); near(at(flip).highU, -at(path).lowU);
});
test('moves: unfinished, missing or unruled outcomes are never a zero return', () => {
  assert.equal(outcome({ entry: 100, base: B, complete: false, steps: [bar(1, 1, 1, 1, 1)] }).status, 'horizon-incomplete'); assert.equal(outcome({ entry: 100, base: B, complete: false, steps: [] }).status, 'no-prices');
  const o = outcome({ entry: 100, base: { U: null, status: 'baseline-insufficient' }, complete: true, steps: [bar(100, 101, 99, 100, 1)] }); assert.equal(o.status, 'baseline-insufficient'); assert.equal(o.closing.band, undefined); near(o.excursion.longMfe, 0.01);
});

/* ---------------------------------------------------------------- reference trade */
test('trade: target, stop, end of period, gaps, unknown order, both sides', () => {
  const T = (side, steps, roundTripPct = 0) => referenceTrade({ side, entry: 100, U: 0.02, steps, costs: { ...FREE, roundTripPct }, at: { symbol: 'AAA', session: '2026-12-21', minute: 575 } }), up = 100 * Math.exp(0.03), dn = 100 * Math.exp(-0.02);
  let t = T('long', [bar(100, 101, 99, 100, 1), bar(100, 104, 99.9, 103, 2)]); assert.deepEqual([t.exit, t.at, t.ambiguous], ['target', 2, false]); near(t.price, up); near(t.r, (up - 100) / (100 - dn));
  t = T('long', [bar(100, 101, 97, 98, 1)]); assert.equal(t.exit, 'stop'); near(t.r, -1);
  t = T('long', [bar(100, 101, 99, 100.5, 1)]); assert.equal(t.exit, 'time'); near(t.net, 0.005);
  t = T('long', [bar(100, 100, 99, 99, 1), bar(90, 91, 89, 90, 2)]); assert.equal(t.price, 90); assert.ok(t.r < -5, 'a gap costs more than 1 R'); t = T('long', [bar(100, 100, 99, 99, 1), bar(110, 111, 80, 90, 2)]); assert.deepEqual([t.exit, t.price], ['target', 110]);
  t = T('long', [bar(100, 105, 95, 100, 1)]); assert.deepEqual([t.exit, t.ambiguous], ['stop', true]); near(t.r, -1); assert.ok(t.kinderR > 1.4);
  t = T('short', [bar(100, 101, 96, 97, 1)]); assert.equal(t.exit, 'target'); near(t.price, 100 * Math.exp(-0.03)); assert.ok(t.r > 0); assert.deepEqual([t.borrow.status, t.borrow.why], ['unverified', 'no-record-of-this-stock']);
  t = T('short', [bar(100, 103, 99, 102, 1)]); assert.equal(t.exit, 'stop'); near(t.r, -1); t = T('short', [bar(100, 100, 99, 100, 1), bar(108, 109, 107, 108, 2)]); assert.equal(t.price, 108); assert.ok(t.r < -3);
  near(T('long', [bar(100, 101, 97, 98, 1)], 0.5).r, -1 - 0.005 / (1 - Math.exp(-0.02))); assert.equal(referenceTrade({ side: 'long', entry: 100, U: null, costs: FREE, steps: [bar(1, 1, 1, 1, 1)] }).status, 'no-trade');
});

test('held to the end: in at the entry, out at the last price, after costs; no stop, no target', () => {
  const day = (i) => ['2026-12-21', '2026-12-22', '2026-12-23'][i], steps = [{ ...bar(100, 101, 60, 70, 0), day: day(0) }, { ...bar(70, 200, 70, 150, 1), day: day(1) }, { ...bar(150, 151, 108, 110, 2), day: day(2) }], T = (side, costs = { ...FREE, roundTripPct: 0.4 }) => heldTrade({ side, entry: 100, steps, costs, at: { symbol: 'AAA', session: day(0), minute: 575 } });
  const l = T('long'), s = T('short'); near(l.gross, 0.1); near(l.net, 0.096); near(s.gross, -0.1); near(s.net, -0.104); assert.deepEqual([l.exit, l.price, l.held.length, l.borrow, l.label], ['time', 110, 3, null, null], 'it fell 40% and rose 100% on the way: that changes nothing'); assert.match(s.label, /borrowing not verified/);
  // a short pays the fee of every night it is held
  const at = (d) => ({ symbol: 'AAA', date: d, recordedAt: secondsAt(d, 540), available: 5000, feePctPerYear: 36, source: 'broker list' }), paid = T('short', { roundTripPct: 0.4, source: 'test', borrow: { records: [0, 1, 2].map((i) => at(day(i))) } }); assert.equal(paid.borrow.status, 'verified'); near(paid.net, -0.104 - 0.36 * 2 / 360, 1e-12);
  assert.throws(() => heldTrade({ side: 'long', entry: 100, steps, costs: {} }), /stated cost/); assert.throws(() => heldTrade({ side: 'short', entry: 100, steps, costs: { roundTripPct: 0, source: 'x' } }), /borrow records/); assert.equal(heldTrade({ side: 'long', entry: 100, steps: [], costs: FREE }).status, 'no-trade');
});

/* ---------------------------------------------------------------- borrowing a short */
const HELD = ['2026-12-23', '2026-12-24', '2026-12-28'], WHERE = { symbol: 'AAA', session: HELD[0], minute: 611 }, look = (date, x = {}) => ({ symbol: 'AAA', date, recordedAt: at(date, 9, 0), available: 5000, feePctPerYear: 36, source: 'broker list', ...x }), LEDGER = HELD.map((d) => look(d));
const lend = (records, x = {}) => checkBorrow({ at: WHERE, price: 100, held: HELD, records, ...x }), other = (i, x) => LEDGER.map((q, k) => (k === i ? { ...q, ...x } : q));
test('trade: costs must be stated for both sides, and a flag that says "verified" is worth nothing', () => {
  const steps = HELD.map((day, i) => ({ ...bar(100, 101, 99, 100, i), day })), T = (side, costs) => referenceTrade({ side, entry: 100, U: 0.02, costs, steps, at: WHERE }), c = { roundTripPct: 0.3, source: 'measured spread' };
  for (const side of ['long', 'short']) for (const bad of [undefined, {}, { roundTripPct: 0.3 }, { source: 'x' }, { ...c, roundTripPct: -1 }, { ...c, roundTripPct: NaN }]) assert.throws(() => T(side, bad), /stated cost/);
  for (const borrow of [undefined, true, 'verified', { status: 'verified' }, { status: 'verified', feePctPerYear: 5, source: 'x' }]) assert.throws(() => T('short', { ...c, borrow }), /borrow records/); assert.throws(() => T('both', c), /long or short/);
  near(T('long', c).net, -0.003); assert.deepEqual([T('long', c).borrow, T('long', c).costSource], [null, 'measured spread']);
  const no = T('short', { ...c, borrow: { status: 'verified', records: [] } }); assert.equal(no.borrow.status, 'unverified'); near(no.net, -0.003); assert.match(no.label, /borrowing not verified/);
  const yes = T('short', { ...c, borrow: { records: LEDGER } }); assert.deepEqual([yes.borrow.status, yes.borrow.shares, yes.label, yes.held], ['verified', 100, null, HELD]); near(yes.net, -0.003 - 0.36 * 5 / 360, 1e-12);
  assert.equal(referenceTrade({ side: 'short', entry: 100, U: 0.02, costs: { ...c, borrow: { records: LEDGER } }, steps }).borrow.status, 'unverified', 'a trade that does not say which stock and day');
});
test('borrowing: this stock, this day, before the entry, enough shares, a fee for every day held', () => {
  const ok = lend(LEDGER); assert.deepEqual([ok.status, ok.records.length], ['verified', 3]); near(ok.feePct, 36 * 5 / 360);
  const bad = { 'no records': [[], 'no-record-of-this-stock'], 'another stock': [LEDGER.map((q) => ({ ...q, symbol: 'BBB' })), 'no-record-of-this-stock'], 'the day before': [other(0, { date: '2026-12-22', recordedAt: at('2026-12-22', 9, 0) }), 'no-record-before-the-entry-that-day'], 'looked up after the entry': [other(0, { recordedAt: at(HELD[0], 10, 12) }), 'no-record-before-the-entry-that-day'],
    'date and timestamp disagree': [other(0, { recordedAt: at('2026-12-22', 9, 0) }), 'no-record-before-the-entry-that-day'], 'too few shares': [other(0, { available: 99 }), 'not-enough-shares'], 'a held day without a record': [LEDGER.slice(0, 2), 'no-record-for-a-held-day'] };
  for (const k of ['recordedAt', 'available', 'feePctPerYear', 'source']) for (const i of [0, 1]) bad[`no ${k} on day ${i}`] = [other(i, { [k]: undefined }), i ? 'no-record-for-a-held-day' : 'no-record-before-the-entry-that-day']; for (const v of [null, '5000', 12.5, -1]) for (const i of [0, 1]) bad[`quantity ${JSON.stringify(v)} on day ${i}`] = [other(i, { available: v }), i ? 'no-record-for-a-held-day' : 'no-record-before-the-entry-that-day']; bad['blank source'] = [other(0, { source: ' ' }), 'no-record-before-the-entry-that-day']; bad['negative fee'] = [other(0, { feePctPerYear: -1 }), 'no-record-before-the-entry-that-day'];
  for (const [name, [records, why]] of Object.entries(bad)) { const x = lend(records); assert.deepEqual([x.status, x.why], ['unverified', why], name); }
  assert.equal(lend(other(0, { recordedAt: at(HELD[0], 10, 11) })).status, 'verified', 'at the entry minute is in time'); assert.equal(lend(LEDGER, { held: [HELD[0], HELD[2]] }).why, 'a-held-day-is-missing'); assert.equal(lend(LEDGER, { price: 1 }).why, 'not-enough-shares', 'a cheap stock needs more shares');
  near(lend([...LEDGER, look(HELD[1], { feePctPerYear: 90 })]).feePct, (36 * 1 + 90 * 4) / 360, 1e-12); assert.equal(lend([...LEDGER, look(HELD[0], { recordedAt: at(HELD[0], 10, 5), available: 10 })]).why, 'not-enough-shares', 'the last look before the entry decides');
});

/* ---------------------------------------------------------------- controls */
const ev = { symbol: 'EVT', session: '2026-12-21' }, u = (symbol, x = {}) => ({ symbol, asOf: '2026-12-18', price: 50, dollarVol: 1e7, volatility: 0.03, sector: 'Tech', ...x }), list = (stocks, asOf = '2026-12-18') => ({ id: `market ${asOf}`, asOf, stocks });
const V = { features: [{ key: 'relativeVolume', name: 'Volume', main: true }], drop: [] }, pick = (own, all, picked = [], tests = V) => matchControls(ev, list([u('EVT', own), ...all]), { picked: new Set(picked), tests }), two = [u('X1'), u('X2')], three = [...two, u('X3')];
test('controls: similar, not picked, not itself, nearest first, never forced; every reason is counted', () => {
  const m = pick({}, [u('PICKED'), u('FAR', { price: 500 }), u('OTHER', { sector: 'Energy' }), u('B', { price: 55 }), u('A', { price: 55 }), u('C'), u('NOVOL', { volatility: null }), u('NOSEC', { sector: null }), u('OLD', { asOf: '2026-12-17' })], ['EVT', 'PICKED']);
  assert.deepEqual(m.controls.map((c) => c.symbol), ['C', 'A', 'B']); assert.deepEqual([m.matched, m.available], [3, 3]); assert.deepEqual(m.left, { picked: 1, stale: 1, 'sector-unknown': 1, 'other-sector': 1, 'facts-missing': 1, 'not-similar': 1 });
  assert.match(pick({ volatility: null }, three).why, /volatility/); const nine = pick({}, Array.from({ length: 9 }, (_, i) => u(`S${i}`))); assert.deepEqual([nine.matched, nine.available], [5, 9]);
  const few = pick({}, two); assert.deepEqual([few.status, few.matched, few.available], ['unmatched', 0, 2]); assert.match(few.why, /only 2 similar stocks, 3 are needed/);
});
test('controls: an unknown sector never passes as the same sector', () => {
  for (const sector of [null, undefined, '']) { const m = pick({}, [...three, u('NOSEC', { sector })]); assert.ok(!m.controls.some((c) => c.symbol === 'NOSEC')); assert.equal(m.left['sector-unknown'], 1); const own = pick({ sector }, three); assert.equal(own.status, 'unmatched'); assert.match(own.why, /sector is unknown/); }
  const cap = pick({ marketCap: 1e9 }, [...two.map((x) => ({ ...x, marketCap: 1.5e9 })), u('NOCAP'), u('BIG', { marketCap: 9e9 })]); assert.deepEqual(cap.controls.map((c) => [c.symbol, c.unverified]), [['X1', []], ['X2', []], ['NOCAP', ['marketCap']]], 'an unknown company size is shown, and comes last');
});
test('snapshot: a find and its controls come from one market list, from the session before', () => {
  const ask = (snapshot, e = ev) => matchControls(e, snapshot, { picked: new Set(), tests: V }), all = (asOf) => [u('EVT', { asOf }), ...three.map((x) => ({ ...x, asOf }))];
  const m = ask(list(all('2026-12-18'))); assert.equal(m.status, 'ok'); assert.deepEqual(m.snapshot, { id: 'market 2026-12-18', asOf: '2026-12-18', age: 1 }, 'Friday’s list on a Monday is one session old'); assert.ok(m.controls.every((c) => c.snapshot === m.snapshot)); assert.equal(m.background.symbol, 'EVT');
  for (const asOf of ['2026-12-21', '2026-12-22', undefined]) assert.throws(() => ask(list(all(asOf), asOf ?? null)), /dated before/);
  const old = ask(list(all('2026-12-17'), '2026-12-17')); assert.deepEqual([old.status, old.snapshot.age, old.controls.length], ['unmatched', 2, 0]); assert.match(old.why, /2 sessions old, 1 allowed/);
  const mixed = ask(list([u('EVT'), ...three, u('OLD', { asOf: '2026-12-17' }), u('NEW', { asOf: '2026-12-21' }), u('NODATE', { asOf: null })])); assert.deepEqual([mixed.matched, mixed.left.stale], [3, 3]);
  assert.match(ask(list([u('EVT', { asOf: '2026-12-17' }), ...three])).why, /own facts are stale/); assert.match(ask(list(three)).why, /not in the market list/); assert.throws(() => ask({ asOf: '2026-12-18', stocks: three }), /with a name/); assert.throws(() => ask(list([...all('2026-12-18'), u('X1')])), /twice/);
  assert.deepEqual([ageOf('2026-12-24', '2026-12-28'), ageOf('2026-12-23', '2026-12-28')], [1, 2], 'over Christmas'); assert.throws(() => ageOf('2026-12-24', '2026-12-25'), /not a session/);
  for (const asOf of ['2026-12-19', '2026-12-20']) { assert.throws(() => ageOf(asOf, '2026-12-21'), /which is not a session/, 'a weekend list for a Monday'); assert.throws(() => ask(list(all(asOf), asOf)), /which is not a session/); } assert.throws(() => ageOf('2026-12-25', '2026-12-28'), /which is not a session/, 'a holiday list');
});
test('snapshot: the comparison itself refuses controls from another list or an old one', () => {
  const [row] = market({ seed: 1, days: 3 }).slice(-1), ask = (snapshot, theirs = snapshot) => assess([{ ...row, snapshot, controls: row.controls.map((c, i) => (i ? { ...c, snapshot } : { ...c, snapshot: theirs })) }], 'long', AT(M)), good = row.snapshot;
  assert.equal(ask(good).all.match.listAge.oldest, 1); for (const bad of [{ ...good, id: 'another' }, { ...good, asOf: '2027-01-04' }, {}, null]) assert.throws(() => ask(good, bad), /same market list/);
  assert.throws(() => ask({ id: 'old', asOf: '2027-01-04' }), /2 sessions old, 1 allowed/); assert.throws(() => ask({ id: 'holiday', asOf: '2027-01-01' }), /which is not a session/); assert.throws(() => ask({ id: 'late', asOf: row.session }), /dated before/); assert.throws(() => ask(undefined), /needs the market list/);
});
test('controls: what is tested is never matched on, and must be said', () => {
  assert.throws(() => matchControls(ev, list(three), { tests: V }), /picked/); assert.throws(() => matchControls(ev, list(three), { picked: new Set() }), /what this screener tests/); assert.throws(() => pick({}, two, [], { features: [{ key: 'volatility', main: true }], drop: [] }), /cannot be matched on/); assert.throws(() => pick({}, two, [], { ...V, drop: ['shoes'] }), /unknown measure/); assert.throws(() => pick({}, two, [], { features: [{ key: 'x', main: false }], drop: [] }), /what this screener tests/);
  const m = pick({}, ['W1', 'W2', 'W3'].map((x) => u(x, { volatility: 0.2 })), [], { features: [{ key: 'volatility', main: true }], drop: ['volatility'] }); assert.equal(m.status, 'ok'); assert.ok(!m.on.includes('volatility'));
});
test('features: every rule of every built-in screener is explained once, as an idea or as a condition to take part', () => {
  assert.deepEqual(Object.keys(TESTS).sort(), SCREENERS.map((x) => x.key).sort());
  for (const x of SCREENERS) { const t = TESTS[x.key], told = [...t.features.flatMap((f) => f.rules), ...t.eligibility], real = x.filters.map((q) => `${q.left} ${q.operation} ${q.right}`); assert.deepEqual([...told].sort(), [...real].sort(), x.key); assert.ok(t.features.some((f) => f.main), x.key); assert.equal(new Set(t.features.map((f) => f.key)).size, t.features.length); for (const f of t.features) assert.ok(f.name && ['number', 'met'].includes(f.value)); }
});
const pairOf = (n, i, x = {}, f = 1, own = 12) => ({ event: { ...u('E'), price: 50 + i, features: { relativeVolume: own }, age: 1 }, controls: Array.from({ length: n }, (_, k) => ({ symbol: k ? `C${i}${k}` : 'SAME', features: { relativeVolume: f }, measures: { ...u('C'), price: 50 + i, ...x } })) });
test('controls: the report shows how many matched, how alike they are, repeats, and whether the tested feature still differs', () => {
  const all = (x, f, own) => matchReport(Array.from({ length: 10 }, (_, i) => pairOf(3 + (i % 3), i, x, f, own)), V), good = all(); assert.deepEqual([good.events, good.matched, good.averagePerEvent, good.balance, good.sameSector], [10, 10, 3.9, 'good', 1]); assert.deepEqual(good.perEvent, [0, 0, 0, 4, 3, 3]); near(good.mostUsed, 10 / 39); assert.equal(good.controlStocks, 30); assert.ok(good.worthControls < 12, 'one control used ten times is not ten controls'); assert.deepEqual(good.listAge, { oldest: 1, allowed: 1 });
  const state = (...a) => all(...a).features[0].state; assert.equal(good.features[0].above, 1); assert.deepEqual([state(), state({}, 12), state({}, null), state({}, 5, 1)], ['differs', 'matched-away', 'unknown', 'differs'], 'lower is a difference too');
  const part = (n) => matchReport(Array.from({ length: 10 }, (_, i) => pairOf(3, i, {}, 1, i < n ? 12 : 0)), V).features[0].state; assert.deepEqual([7, 6, 4, 3].map(part), ['differs', 'matched-away', 'matched-away', 'differs'], '70% is at least 70%, whatever the last digit of the sum');
  assert.equal(all({ price: 40 }).balance, 'poor'); assert.equal(all({ sector: 'Energy' }).sameSector, 0); assert.ok(Math.abs(all({ price: 40 }).measures.price.gap) > 1);
});
test('controls: finds with fewer than 3 controls are counted, but never colour the diagnostics', () => {
  const good = Array.from({ length: 10 }, (_, i) => pairOf(4, i)), thin = Array.from({ length: 40 }, (_, i) => pairOf(i % 3, i, { price: 5, sector: 'Energy' }, 99)), a = matchReport(good, V), b = matchReport([...good, ...thin], V);
  assert.deepEqual([b.events, b.matched, b.perEvent], [50, 10, [14, 13, 13, 0, 10, 0]]); for (const k of ['measures', 'worst', 'balance', 'features', 'sameSector', 'controlStocks', 'mostUsed', 'worthControls', 'averagePerEvent']) assert.deepEqual(b[k], a[k], k);
  const bad = matchReport([...good.map((p) => ({ ...p, controls: p.controls.slice(0, 2) })), ...Array.from({ length: 10 }, (_, i) => pairOf(3, i, { price: 5 }, 99))], V); assert.deepEqual([bad.matched, bad.balance, bad.features[0].above], [10, 'poor', 0], 'nor can thin good ones hide a bad sample');
});
test('controls: the diagnostics and the performance comparison use the very same finds', () => {
  const rows = market({ seed: 7, days: 80 }).map((x, i) => (i % 4 === 0 ? { ...x, controls: x.controls.map((c, k) => (k < 2 ? { ...c, measures: { ...c.measures, price: 1 }, features: { relativeVolume: 999 }, outcome: { status: 'no-prices' } } : { ...c, measures: { ...c.measures, price: 1 }, features: { relativeVolume: 999 } })) } : x)), a = assess(rows, 'long', AT(M)).all, d = describe(rows);
  assert.deepEqual([a.events, a.match.matched, a.lift.n, d.closing.matchedFinds.completed], [800, 600, 600, 600], 'four controls, but only two with a result: not enough'); assert.equal(a.match.controlStocks, a.lift.controls); assert.equal(a.match.balance, 'good'); assert.equal(a.match.features[0].above, 1); near(d.closing.matchedFinds.strongUp - d.closing.controls.strongUp, a.lift.mean);
});

/* ---------------------------------------------------------------- statistics */
test('statistics: Student’s t against printed tables, false-discovery against a worked case', () => {
  for (const [q, df, t] of [[0.975, 1, 12.706], [0.975, 9, 2.262], [0.975, 29, 2.045], [0.95, 10, 1.812], [0.995, 5, 4.032]]) near(tQuantile(q, df), t, 0.001); near(tTail(0, 7), 0.5, 1e-9);
  assert.deepEqual(falseDiscovery([0.01, 0.04, 0.03, null, 0.5]).map((x) => x && +x.toFixed(4)), [0.05, 0.0667, 0.0667, null, 0.625], 'the unanswered question was asked too');
});
test('statistics: ten stretches of time with equal votes are ten, whatever the last digit of the sum', () => {
  const equal = (k) => clustered(Array.from({ length: k * 6 }, (_, i) => ({ x: i % 2, block: Math.floor(i / 6), find: `f${Math.floor(i / 6)}`, control: `c${i}`, w: 1 / 3, id: Math.floor(i / 3) }))).worth, worths = Array.from({ length: 60 }, (_, i) => equal(i + 2));
  worths.forEach((x, i) => { near(x, i + 2, 1e-12); assert.ok(reaches(x, i + 2), `${i + 2}`); }); assert.ok(worths.some((x, i) => x < i + 2), 'a sum that misses its number by a hair does happen'); assert.ok(!reaches(9.999, 10));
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
// Every day and every stock has its own shock. lift = extra chance of a strong move the screener finds; lean = how much further its
// finds go up than down (0.2 = 60% of the way lies above the entry); edge = what holding to the end gives, in its usual size.
const DAYS = ['2026-12-31']; while (DAYS.length < 320) DAYS.push(nextSession(DAYS.at(-1))); const NINE = new Map(DAYS.map((d) => [d, at(d, 9, 0)]));
function market({ seed, days = 60, perDay = 10, lift = 0, edge = 0, down = 0, lean = lift - down, rules = 'v1', first = 0, borrow = false, pool = 150 }) {
  const r = random(seed), r2 = random(seed + 5e5), sticky = new Map(), rows = [], excursion = { longMfe: 0.01, longMae: -0.01, shortMfe: 0.01, shortMae: -0.01, reachedUp: null, reachedDown: null };
  for (let d = 0; d < days; d++) { const shock = 0.08 * normal(r); for (let i = 0; i < perDay; i++) {
    const symbol = `S${Math.floor(r() * pool / perDay) * perDay + i}`, session = DAYS[first + d + 1], asOf = DAYS[first + d], snapshot = { id: `market ${asOf}`, asOf }, held = DAYS.slice(first + d + 1, first + d + 7), entry = { session, minute: 575 }; if (!sticky.has(symbol)) sticky.set(symbol, 0.05 * normal(r));
    const draw = (more) => { const x = r(), p = Math.min(0.9, Math.max(0.01, 0.13 + shock + more)), q = 0.09 + (more ? down : 0); return { status: 'ok', closing: { band: x < p ? 'up' : x > 1 - q ? 'down' : 'inside', ret: 0 }, excursion: { ...excursion, above: Math.min(1, Math.max(0, 0.5 + shock + (more ? lean / 2 : 0) + 0.25 * normal(r2))) } }; };
    const o = draw(lift + sticky.get(symbol)), t = (s) => ({ status: 'ok', exit: 'time', net: 0.02 * ((s === 'long' ? 1 : -1) * edge + normal(r)), costPct: 0.2, costSource: 'test', entry: 100, held, borrow: s === 'short' ? { status: 'verified', records: borrow ? held.map((date) => ({ symbol, date, recordedAt: NINE.get(date), available: 1000, feePctPerYear: 5, source: 'made up' })) : [] } : null }), measures = { price: 50 + i, dollarVol: 1e7, volatility: 0.03, sector: 'Tech' };
    rows.push({ account: 'a', rules, symbol, session, sessionIndex: first + d, entry, snapshot, measures, features: { relativeVolume: 9 + r() }, outcome: o, controls: Array.from({ length: 4 }, () => ({ symbol: `K${Math.floor(r() * 200)}`, entry, snapshot, measures, features: { relativeVolume: r() }, outcome: draw(0) })), holds: { long: t('long'), short: t('short') } });
  } }
  return rows;
}
// a method that passed everything, to test what comes after; the real one is a draft and stays one
const FIVE = SCREENERS.map((x) => x.key), PLAN = { swing: [...FIVE.map((screener) => ({ screener, rules: 'v1' })), { screener: 's', rules: 'v1', tests: V }] };
// F: an engine with its own release (evaluation-release.mjs); its method is only for looking inside
const RUN = new Map([[METHOD, evaluate]]), F = async (frozenOn, finalCutoff = '2028-02-01') => { const e = await engine({ frozenOn, finalCutoff, plan: PLAN }); RUN.set(e.method, e.evaluate); return e.method; };
const M = await F('2027-03-01'), LATER = '2028-06-01', AT = (m, asOf = LATER) => ({ track: 'swing', horizon: 5, method: m, tests: V, asOf });
// a complete report, made on the day asOf: every planned screener and holding time; only one has finds
const full = (track, own = {}, names = [...FIVE, 's'], who = 's') => names.flatMap((screener) => METHOD.tracks[track].horizons.map((horizon) => ({ screener, rules: 'v1', track, horizon, rows: screener === who ? own[horizon] || own.rest || [] : [] })));
mock.timers.enable({ apis: ['Date'] }); const judge = (groups, m = M, asOf = LATER) => { mock.timers.setTime(Date.parse(`${asOf}T17:00:00Z`)); return RUN.get(m)(groups); };
const answer = (rows, side, m = M, asOf = LATER) => judge(full('swing', { 5: rows }), m, asOf).answers.find((x) => x.screener === 's' && x.horizon === 5 && x.side === side), long = (rows, m, asOf) => { const { key, why } = answer(rows, 'long', m, asOf); return { key, why }; };
const alone = (rows, m = M, asOf = LATER) => { const a = assess(rows, 'long', AT(m, asOf)); return decide(a, a.all.lift.p, { method: m }); };      // one question by hand
test('answers: with no advantage in the market, one is hardly ever claimed', () => {
  let claims = 0, good = 0, covered = 0; const N = 120;
  for (let s = 0; s < N; s++) { const a = assess(market({ seed: 1000 + s, days: 66 }), 'long', AT(M)), k = decide(a, a.all.lift.p, { method: M }).key; if (k === 'preliminary' || k === 'good') claims++; if (k === 'good') good++; if (a.all.lift.low <= 0 && a.all.lift.high >= 0) covered++; }
  assert.equal(good, 0); assert.ok(claims <= N * 0.05, `${claims} of ${N}`); assert.ok(covered / N >= 0.92, `the 95% range held the truth ${covered} of ${N} times`);
});
test('answers: a real advantage is found, and only called good once unseen days confirm it', async () => {
  let found = 0; for (let s = 0; s < 20; s++) if (alone(market({ seed: 50 + s, days: 130, lift: 0.2, edge: 0.4 })).key === 'preliminary') found++; assert.ok(found >= 19, `${found}`);
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }); assert.equal(long(rows).key, 'good');
  assert.ok(long(rows, await F('2027-08-11')).why.includes('few-unseen-finds'));
  const faded = [...market({ seed: 8, days: 60, lift: 0.35, edge: 0.6 }), ...market({ seed: 9, days: 80, first: 60, lift: 0, edge: 0 })]; assert.notEqual(long(faded).key, 'good', 'it stopped working on the unseen days');
});
test('answers: old finds with unknown rules, no direction, or a loss when held to the end, cannot be good', () => {
  const k = alone(market({ seed: 7, days: 160, lift: 0.25, edge: 0.5, rules: null })); assert.equal(k.key, 'preliminary'); assert.ok(k.why.includes('unknown-rules'));
  const l = long(market({ seed: 7, days: 160, lift: 0.25, edge: -0.6 })); assert.deepEqual([l.key, l.why], ['none', ['holding-loses']]);
  // wilder stocks: more strong moves up and more strong falls, and as much space below the entry as above it
  const wild = market({ seed: 7, days: 160, lift: 0.25, down: 0.25, lean: 0, edge: 0.5 }), w = [answer(wild, 'long'), answer(wild, 'short')]; assert.deepEqual(w.map((x) => [x.key, x.why]), [['none', ['no-direction']], ['none', ['no-direction']]]); assert.ok(w.every((x) => x.evidence.all.lift.low > 0.05), 'the strong moves alone would have said yes to both');
  const small = long(market({ seed: 7, days: 160, lift: 0.25, lean: 0.08, edge: 0.5 })); assert.deepEqual([small.key, small.why], ['insufficient', ['direction-uncertain']], 'a lean of 4 points is too small to count');
  const other = long(market({ seed: 7, days: 160, lift: 0.25, lean: -0.25, edge: 0.5 })); assert.deepEqual([other.key, other.why], ['none', ['no-direction']], 'the space is on the other side');
  // held to the end it lost a hair, and that could still be luck: not proven to lose, and nothing earned either
  const even = market({ seed: 7, days: 160, lift: 0.25 }), mid = even.reduce((x, r) => x + r.holds.long.net, 0) / even.length; for (const r of even) r.holds.long.net -= mid + 1e-4; const flat = answer(even, 'long'); assert.deepEqual([flat.key, flat.why], ['insufficient', ['holding-earns-nothing']]); near(flat.evidence.all.hold.mean, -1e-4, 1e-12); assert.ok(flat.evidence.all.hold.high > 0);
});
test('answers: the same market upside down gives the same answers, with buying and short selling swapped', () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }), turn = (o) => ({ ...o, closing: { ...o.closing, band: { up: 'down', down: 'up', inside: 'inside' }[o.closing.band] }, excursion: { ...o.excursion, above: 1 - o.excursion.above } }), flip = rows.map((r) => ({ ...r, outcome: turn(r.outcome), controls: r.controls.map((c) => ({ ...c, outcome: turn(c.outcome) })), holds: { long: { ...r.holds.short, borrow: null }, short: { ...r.holds.long, borrow: r.holds.short.borrow } } }));
  for (const [side, other] of [['long', 'short'], ['short', 'long']]) { const a = answer(rows, side).evidence.all, b = answer(flip, other).evidence.all; for (const k of ['mean', 'low', 'high', 'p']) for (const q of ['lift', 'lean', 'hold']) near(a[q][k], b[q][k], 1e-9); near(a.lean.above, 1 - b.lean.above); near(a.lean.controlAbove, 1 - b.lean.controlAbove); for (const k of ['symbol', 'session', 'control']) near(a.lean.withoutBest[k], b.lean.withoutBest[k]); }
  assert.equal(answer(rows, 'long').key, 'good'); assert.deepEqual([answer(flip, 'short').key, answer(flip, 'short').why], ['preliminary', ['borrow-not-verified']]); assert.deepEqual([answer(flip, 'long').key, answer(rows, 'short').key], ['none', 'none']);
  // the number itself, worked out again without the engine: every find one vote, its controls share one
  const avg = (l) => l.reduce((a, x) => a + x, 0) / l.length, e = answer(rows, 'long').evidence.all.lean; near(e.above, avg(rows.map((r) => r.outcome.excursion.above))); near(e.controlAbove, avg(rows.map((r) => avg(r.controls.map((c) => c.outcome.excursion.above))))); near(e.mean, e.above - e.controlAbove);
});
test('answers: too little is "insufficient", a sure absence is "none", a sure disadvantage is "unfavorable"', () => {
  assert.equal(long(market({ seed: 3, days: 20, lift: 0.3 })).key, 'insufficient'); assert.equal(long([]).key, 'insufficient');
  assert.equal(long(market({ seed: 4, days: 270, perDay: 25, lift: 0 })).key, 'none'); assert.equal(long(market({ seed: 4, days: 270, perDay: 25, lift: -0.12 })).key, 'unfavorable');
  const one = market({ seed: 12, days: 160, lift: 0, edge: 0.5 }).map((x, i) => (i % 10 === 0 ? { ...x, symbol: 'ONE', outcome: { ...x.outcome, closing: { band: 'up', ret: 0.1 } } } : x)); assert.notEqual(long(one).key, 'good', 'owed to one stock');
  const gone = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }).map((x, i) => (i % 5 === 0 ? { ...x, outcome: { status: 'no-prices' } } : x)); assert.ok(long(gone).why.includes('missing-outcomes'));
});
test('answers: a short is good only when the records of every single find prove the borrowing', () => {
  const ask = (change = () => {}, borrow = true) => { const rows = market({ seed: 7, days: 160, down: 0.3, lift: 0.0001, edge: -0.6, borrow }); change(rows[0].holds.short, rows); const x = answer(rows, 'short'); return [{ key: x.key, why: x.why }, x.evidence.all.hold.borrow, x]; };
  assert.equal(ask()[0].key, 'good'); const [k, b] = ask(undefined, false); assert.deepEqual(k, { key: 'preliminary', why: ['borrow-not-verified'] }, 'every trade says "verified", none has a record'); assert.deepEqual([b.verified, b.finds, b.why], [0, 1600, { 'no-record-of-this-stock': 1600 }]);
  const one = { 'another stock’s records': (t) => { t.borrow.records = t.borrow.records.map((r) => ({ ...r, symbol: 'ZZZ' })); }, 'another day': (t, rows) => { t.borrow = rows[500].holds.short.borrow; }, 'only a flag': (t) => { t.borrow = { status: 'verified' }; }, 'nothing at all': (t) => { t.borrow = null; }, 'one held day missing': (t) => { t.borrow.records.pop(); }, 'held days cut short to hide it': (t) => { t.held = t.held.slice(0, 2); t.borrow.records = t.borrow.records.slice(0, 2); }, 'no quantity': (t) => { delete t.borrow.records[0].available; }, 'no timestamp': (t) => { delete t.borrow.records[0].recordedAt; } };
  for (const [name, change] of Object.entries(one)) { const [x, y] = ask(change); assert.deepEqual(x.why, ['borrow-not-verified'], name); assert.equal(y.verified, 1599, name); }
  // 1 find of 1,600 left out: far above any 90% coverage, and still not good
  for (const [name, [change, why]] of Object.entries({ 'one trade that was not made': [(t, rows) => { rows[0].holds.short = { status: 'no-trade' }; }, 'no-short-trade'], 'one trade removed': [(t, rows) => { delete rows[0].holds.short; }, 'no-short-trade'], 'no trades at all on one find': [(t, rows) => { rows[0].holds = undefined; }, 'no-short-trade'], 'one find without a result': [(t, rows) => { rows[0].outcome = { status: 'no-prices' }; }, 'no-outcome'] })) { const [x, y] = ask(change); assert.deepEqual(x, { key: 'preliminary', why: ['borrow-not-verified'] }, name); assert.deepEqual([y.status, y.verified, y.finds, y.why], ['unverified', 1599, 1600, { [why]: 1 }], name); }
  assert.ok(ask((t, rows) => { for (const r of rows.slice(0, 400)) r.holds.short = { status: 'no-trade' }; })[0].why.includes('holds-missing'));
  const rows = market({ seed: 7, days: 40, borrow: false }), short = judge(full('swing', { 5: rows })).reports.find((x) => x.screener === 's' && x.horizon === 5).firstTouch.short; assert.deepEqual([short.borrow.verified, short.borrow.finds], [0, 400]); assert.match(short.label, /borrowing not verified/, 'the report says what was found, not what the trades claim');
});
test('answers: the method as it stands is a draft, so nothing can be good', () => {
  assert.deepEqual([METHOD.status, METHOD.frozenOn, METHOD.finalCutoff, METHOD.calibration.status], ['draft', null, null, 'exploratory']); const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 });
  const k = alone(rows, METHOD); assert.equal(k.key, 'preliminary'); for (const w of ['method-is-a-draft', 'method-not-frozen', 'no-fixed-final-cutoff', 'U-not-validated-at-the-entry-minute']) assert.ok(k.why.includes(w), w);
  assert.ok(alone(rows, { ...M, calibration: METHOD.calibration }).why.includes('U-not-validated-at-the-entry-minute'));
});
test('final cutoff: nothing is good without one, before it, or after it was moved', async () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }), last = rows.at(-1).session, m = await F('2027-03-01', last), after = finalLook(m, 'swing').after; assert.ok(after > last); assert.equal(long(rows, m).key, 'good');
  for (const day of [last, after]) assert.deepEqual(long(rows, m, day), { key: 'preliminary', why: ['final-look-not-reached'] }, 'the longest hold of the last find has not ended'); assert.equal(long(rows, m, nextSession(after)).key, 'good');
  for (const change of [{ finalCutoff: '2027-08-31' }, { finalCutoff: null }, { minLift: 0.01 }, { plan: { swing: PLAN.swing.slice(0, 5) } }, { frozenOn: '2027-02-01' }, { seal: null }, { controls: { ...m.controls, fewest: 1 } }]) { const k = alone(rows, { ...m, ...change }); assert.equal(k.key, 'preliminary', JSON.stringify(change)); assert.ok(k.why.includes('method-changed-after-freezing')); }
  assert.ok(intact(m) && !intact(METHOD)); assert.throws(() => { m.finalCutoff = '2027-12-31'; }); assert.throws(() => freeze(m, { frozenOn: '2027-03-01', finalCutoff: '2027-12-31', plan: PLAN, evidence: EVIDENCE }), /already frozen/);
  for (const [a, b] of [['2027-03-01', null], ['2027-03-01', ''], [null, last], ['2027-03-01', '2027-03-01'], ['2027-03-01', '2027-02-01'], ['2027-03-01', '2027-12-25']]) assert.throws(() => freeze(METHOD, { frozenOn: a, finalCutoff: b, plan: PLAN, evidence: EVIDENCE }), /freezing needs/);
  assert.equal(finalLook(m, 'intraday').after, last, 'a day trade ends the same day');
});
test('final cutoff: later finds never count, so looking again cannot change the answer', async () => {
  const m = await F('2027-03-01', DAYS[120]), rows = market({ seed: 7, days: 200, lift: 0.25, edge: 0.5 }), before = rows.filter((r) => r.session <= DAYS[120]), a = assess(rows, 'long', AT(m)), b = assess(before, 'long', AT(m)); assert.deepEqual([a.afterCutoff, b.afterCutoff], [800, 0]); assert.deepEqual({ ...a, afterCutoff: 0 }, b);
  assert.throws(() => assess(rows, 'long', AT(m, DAYS[100])), /after the day of the report/);
});
test('answers: the same few controls again and again, or controls that share the tested feature, are not proof', () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }), same = rows.map((x) => ({ ...x, controls: x.controls.map((c, i) => ({ ...c, symbol: `K${i}` })) })); assert.ok(long(same).why.includes('too-much-repeated-evidence'));
  assert.ok(long(rows.map((x) => ({ ...x, controls: x.controls.map((c) => ({ ...c, features: x.features })) }))).why.includes('feature-matched-away')); assert.ok(long(rows.map((x) => ({ ...x, controls: x.controls.map((c) => ({ ...c, features: {} })) }))).why.includes('feature-difference-not-shown'));
  assert.ok(long(rows.map((x) => ({ ...x, controls: x.controls.map((c) => ({ ...c, measures: { ...c.measures, price: 40 } })) }))).why.includes('controls-not-alike')); assert.ok(long(rows.map((x) => ({ ...x, controls: x.controls.slice(0, 2) }))).why.includes('few-finds'));
});
test('answers: a find that could not be compared counts as no advantage, for the strong moves and for the direction', () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }), avg = (l) => l.reduce((a, x) => a + x, 0) / l.length, cut = (keep, change = (x) => ({ ...x, controls: x.controls.slice(0, 2) })) => rows.map((x, i) => (keep(i) ? x : change(x))), E = (r, side = 'long') => answer(r, side).evidence.all;
  const all = E(rows); assert.deepEqual([all.events, all.compared, all.lift.over, all.lean.over], [1600, 1600, all.lift.mean, all.lean.mean], 'every find compared: nothing changes'); assert.equal(long(rows).key, 'good');
  // worked out again without the engine: a zero for every find that could not be compared
  for (const [side, band, turn] of [['long', 'up', (x) => x], ['short', 'down', (x) => 1 - x]]) { const half = cut((i) => i % 2), e = E(half, side), over = (f) => avg(half.map((x) => (x.controls.length < 3 ? 0 : f(x.outcome) - avg(x.controls.map((c) => f(c.outcome)))))); assert.equal(e.compared, 800); near(e.lift.over, over((o) => +(o.closing.band === band))); near(e.lean.over, over((o) => turn(o.excursion.above))); near(e.lift.over, e.lift.mean / 2); near(e.lean.over, e.lean.mean / 2); }
  // no result, no comparison either: it counts in the same way
  const lost = E(cut((i) => i % 20, (x) => ({ ...x, outcome: { status: 'no-prices' } }))); assert.deepEqual([lost.events, lost.completed, lost.compared], [1600, 1520, 1520]); near(lost.lift.over, 0.95 * lost.lift.mean);
  // the same strong finds, and fewer and fewer of them compared: enough, too thin over all finds, too few to judge
  const ask = (n) => { const r = cut((i) => i % n === 0), a = assess(r, 'long', AT(M)); return [decide(a, a.all.lift.p, { method: M }), a.all]; }, [k2, e2] = ask(2), [k7, e7] = ask(7), [k17, e17] = ask(17);
  assert.equal(k2.key, 'preliminary'); assert.ok(e2.lift.over > 0.05 && e2.lean.over > 0.05); assert.ok(e7.lift.mean > 0.15 && e7.lift.low > 0 && e7.lift.over < 0.05 && e7.compared > 200); assert.deepEqual(k7, { key: 'insufficient', why: ['small-over-all-finds', 'direction-small-over-all-finds'] });
  assert.deepEqual([e17.completed, e17.compared], [1600, 95]); assert.deepEqual([k17.key, k17.why[0]], ['insufficient', 'few-finds'], '1,600 finds with a result, 95 compared');
  // days, stocks and periods are those of the compared finds as well
  const few = E(cut((i) => i < 200)); assert.deepEqual([few.compared, few.days, few.blocks], [200, 20, Math.ceil(20 / 6)]); assert.equal(few.symbols, new Set(rows.slice(0, 200).map((x) => x.symbol)).size);
});
test('answers: accounts, rule versions and repeats cannot be mixed', () => {
  const rows = market({ seed: 1 }), ask = (r) => assess(r, 'long', AT(M)); assert.throws(() => ask([...rows, { ...rows[0], account: 'b' }]), /two accounts/); assert.throws(() => ask([...rows, { ...rows[0], symbol: 'NEW', rules: 'v2' }]), /different rules/); assert.throws(() => ask([...rows, rows[0]]), /twice/);
});
test('answers: every holding time is asked; the main one is chosen in advance; swing and intraday stay apart', () => {
  const rest = market({ seed: 2, days: 160 }), strong = market({ seed: 7, days: 160, lift: 0.3, edge: 0.5 }), swing = full('swing', { 1: strong.map((x) => { const t = structuredClone(x.holds); t.long.held = t.long.held.slice(0, 2); return { ...x, holds: t }; }), rest }), e = judge(swing);
  assert.equal(e.answers.find((x) => x.screener === 's' && x.horizon === 1 && x.side === 'long').key, 'good'); assert.ok(!e.verdicts.find((v) => v.screener === 's').key.startsWith('good'), 'the 1-session result cannot stand in for the 5-session one');
  assert.throws(() => judge(swing.slice(0, -1)), /every holding time/); assert.throws(() => judge([...swing, swing[0]]), /every holding time/); assert.throws(() => judge([...swing, ...full('intraday')]), /no plan for intraday/, 'only swing was validated and frozen');
  // both tracks, in today's draft
  const a = full('swing', { rest: strong }, FIVE, 'volume-surges'), b = full('intraday', { rest: strong }, FIVE, 'volume-surges'), of = (x) => x.answers.filter((y) => y.track === 'swing').map((y) => [y.q, y.key]), both = judge([...a, ...b], METHOD); assert.deepEqual([both.questions, both.questionsByTrack, both.verdicts.length], [90, { swing: 40, intraday: 50 }, 10]); assert.deepEqual(of(judge(a, METHOD)), of(both), 'running swing without intraday changes nothing'); assert.ok(both.answers.every((x) => x.key !== 'good'));
});
test('plan: a report without every planned screener is refused, so the correction cannot be made easier', () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }), all = full('swing', { rest: rows }); assert.equal(judge(all).answers.length, 48);
  for (const gone of [...FIVE, 's']) assert.throws(() => judge(all.filter((g) => g.screener !== gone)), new RegExp(`incomplete; missing: ${gone}`)); assert.throws(() => judge(all.filter((g) => g.screener === 's')), /incomplete/); assert.throws(() => judge([]), /nothing to evaluate/);
  assert.throws(() => judge([...all, ...full('swing', {}, ['extra'])]), /not in the swing plan: extra/, 'padding with other questions'); assert.throws(() => judge([...full('swing', {}, FIVE), ...full('intraday', {}, FIVE.slice(1))], METHOD), /intraday report is incomplete/);
  // today's draft: the five built-in screeners, 40 questions, and a subset is refused as well
  const five = full('swing', {}, FIVE); assert.equal(plannedQuestions(METHOD, 'swing'), 40); assert.equal(judge(five, METHOD).questions, 40); for (const k of FIVE) assert.throws(() => judge(five.filter((g) => g.screener !== k), METHOD), /incomplete/);
  assert.throws(() => checkPlan(five.slice(0, 4), { ...METHOD, plan: { swing: [{ screener: FIVE[0], rules: null }] } }), /every built-in screener; missing/, 'nor can the plan itself be cut'); assert.throws(() => planOf({ ...METHOD, plan: { swing: [...METHOD.plan.swing, METHOD.plan.swing[0]] } }, 'swing'), /twice/); assert.throws(() => planOf({ ...METHOD, plan: {} }, 'swing'), /no plan/);
  // a result that is only luck-sized: alone it would pass, among all 40 it does not
  assert.ok(falseDiscovery([0.02])[0] <= 0.05); assert.ok(falseDiscovery([0.02, ...Array(39).fill(null)])[0] > 0.05);
});
test('boundary: only a full report can say good; one screener judged by hand never can', () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }), a = assess(rows, 'long', AT(M)); assert.equal(long(rows).key, 'good', 'the same finds inside a full report');
  for (const extra of [{}, { asked: 48 }, { asked: 1e9 }, { questions: 48, planned: 48 }]) for (const q of [a.all.lift.p, 0]) assert.deepEqual(decide(a, q, { method: M, ...extra }), { key: 'preliminary', why: ['outside-a-full-report'] });
  assert.deepEqual(Object.keys(VERDICT).sort(), ['assess', 'decide', 'evaluate'], 'a new way out of this file must be looked at'); assert.throws(() => judge(full('swing', { 5: rows }).filter((g) => g.screener === 's')), /incomplete/);
  const x = answer(rows, 'long'); assert.ok(Math.abs(x.q - 48 * a.all.lift.p) < 1e-15, 'the empty screeners still count: 48 questions, not 1'); assert.equal(answer(rows.map((r) => ({ ...r })), 'long').q, x.q);
  // the direction is asked just as often: the less certain of the two counts, to this side only, and the other side cannot claim it
  const { lift, lean } = a.all; assert.ok(lean.mean > 0 && lean.p > 0); assert.ok(Math.abs(x.both - 48 * Math.max(lift.p, lean.p / 2)) < 1e-12, `${x.both}`); assert.equal(answer(rows, 'short').both, 1);
});
/* ---------------------------------------------------------------- what cannot be handed in */
const PUT = { frozenOn: '2027-03-01', finalCutoff: '2028-02-01', plan: PLAN };
test('boundary: evaluate takes only finds; no method, date or description can be handed to it', () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }), groups = full('swing', { 5: rows }), own = full('swing', { 5: rows }, FIVE, 'volume-surges'); assert.equal(judge(groups).answers.filter((x) => x.key === 'good').length, 1);
  assert.equal(RELEASE, null, 'nothing is frozen in the repository today'); assert.equal(trustedMethod(), METHOD);
  const forged = freeze({ ...METHOD, minLift: 0, gate: { ...METHOD.gate, events: 1 } }, { ...PUT, evidence: EVIDENCE }); assert.ok(intact(forged), 'a perfectly sealed method of my own');
  for (const extra of [{ method: forged }, { method: M }, { asOf: '2099-01-01' }, {}, undefined, null]) for (const f of [evaluate, RUN.get(M)]) assert.throws(() => f(own, extra), /takes only the finds/); const e = judge(own, METHOD); assert.deepEqual([e.status, e.seal, e.asOf], ['draft', null, LATER]); assert.ok(e.answers.every((x) => x.key !== 'good'));
  assert.throws(() => judge(own, METHOD, '2027-04-01'), /after the day of the report/, 'the day comes from the clock'); assert.throws(() => judge(groups.map((g) => ({ ...g, tests: V }))), /said in the plan/); assert.throws(() => testsOf({ screener: 'premarket-movers', tests: V }), /cannot be described otherwise/); assert.throws(() => testsOf({ screener: 's' }), /say what this screener tests/);
});
test('definitions: directions, screener tests, plan and method cannot be changed while running', () => {
  assert.throws(() => SIDES.push('x')); assert.throws(() => SIDES.pop()); assert.throws(() => { SIDES[1] = 'long'; }); assert.throws(() => { SIDES.length = 1; }); assert.deepEqual(SIDES, ['long', 'short']);
  const before = JSON.stringify([TESTS, METHOD, M]), walk = (o, path) => { assert.ok(Object.isFrozen(o), path); for (const [k, v] of Object.entries(o)) { assert.throws(() => { o[k] = 'x'; }, TypeError, `${path}.${k}`); assert.throws(() => { delete o[k]; }, TypeError); if (v && typeof v === 'object') walk(v, `${path}.${k}`); } assert.throws(() => { o.extra = 1; }, TypeError); };
  walk(TESTS, 'TESTS'); walk(METHOD, 'METHOD'); walk(M, 'frozen method'); assert.equal(JSON.stringify([TESTS, METHOD, M]), before); assert.throws(() => TESTS['volume-surges'].features.pop()); assert.throws(() => { TESTS['volume-surges'].features[0].main = false; });
});
test('plan: a frozen plan needs every screener and its rule version', () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 });
  const cut = (plan) => () => freeze(METHOD, { frozenOn: '2027-03-01', finalCutoff: '2028-02-01', plan, evidence: EVIDENCE }); assert.throws(cut(null), /full plan/); assert.throws(cut({}), /full plan/); assert.throws(cut({ swing: PLAN.swing.slice(1) }), /missing: trend-leaders/); assert.throws(cut(METHOD.plan), /its rule version/);
  const all = full('swing', { rest: rows }); assert.throws(() => judge(all.map((g) => (g.screener === 's' ? { ...g, rules: 'v2', rows: [] } : g))), /only the planned rule version/); assert.throws(() => checkPlan(all.map((g) => (g.screener === 's' ? { ...g, rules: 'v2' } : g)), { ...METHOD, plan: PLAN }), /other rules than its group says/);
  const old = full('swing', {}, FIVE); assert.equal(judge([...old, ...old.filter((g) => g.screener === FIVE[0]).map((g) => ({ ...g, rules: null }))], METHOD).questions, 48, 'in a draft, an older rule version is one more set of questions');
});
test('unseen days: a missing feature, balance or trade there cannot hide behind the days before', async () => {
  const rows = market({ seed: 7, days: 160, lift: 0.25, edge: 0.5 }), unseen = (change) => long(rows.map((x) => (x.session > M.frozenOn ? change(x) : x)));
  assert.equal(long(rows).key, 'good');
  // plenty of history, few unseen days: the combined check alone would pass
  const m = await F('2027-06-01'), few = (change) => { const l = rows.map((x) => (x.session > m.frozenOn ? change(x) : x)); return long(l, m); };
  const hole = (x) => (x.sessionIndex % 2 ? { ...x, features: {} } : x), b = assess(rows.map((x) => (x.session > m.frozenOn ? hole(x) : x)), 'long', AT(m)); assert.equal(b.all.match.features[0].state, 'differs', 'together it looks fine'); assert.equal(b.unseen.match.features[0].state, 'unknown');
  for (const [name, change] of Object.entries({ 'half the finds have no value': hole, 'none has': (x) => ({ ...x, features: {} }), 'the controls have none': (x) => ({ ...x, controls: x.controls.map((c) => ({ ...c, features: {} })) }) })) assert.ok(few(change).why.includes('feature-difference-not-shown-on-unseen-days'), name); assert.deepEqual(few(hole).why.filter((w) => /feature/.test(w)), ['feature-difference-not-shown-on-unseen-days']);
  assert.ok(few((x) => (x.sessionIndex % 2 ? { ...x, measures: { ...x.measures, volatility: null } } : x)).why.includes('control-balance-not-shown-on-unseen-days')); assert.ok(few((x) => ({ ...x, controls: x.controls.map((c, i) => (i ? c : { ...c, measures: { ...c.measures, sector: null } })) })).why.includes('control-balance-not-shown-on-unseen-days'));
  assert.ok(few((x) => (x.sessionIndex % 5 ? x : { ...x, holds: {} })).why.includes('holds-missing')); assert.notEqual(unseen((x) => ({ ...x, features: {} })).key, 'good');
});
test('the method cannot be changed by accident', () => { assert.throws(() => { METHOD.minLift = 0; }); assert.throws(() => { METHOD.tracks.swing.minHistory = 1; }); assert.equal(METHOD.minLift, 0.05); });
test('good needs every single condition: take any one away and it is not good', () => {
  const left = () => ({ symbol: 0.1, session: 0.1, control: 0.1 }), full = () => ({ completed: 400, compared: 390, days: 60, symbols: 80, blocks: 40, coverage: 0.99, lift: { mean: 0.12, over: 0.11, low: 0.07, high: 0.17, worth: 30 }, lean: { mean: 0.09, over: 0.08, low: 0.05, high: 0.13, withoutBest: left() }, hold: { mean: 0.02, low: 0.005, high: 0.035, n: 400, costed: true, borrow: { status: 'verified' } }, withoutBest: left(), match: { balance: 'good', features: [{ key: 'a', main: true, state: 'differs' }, { key: 'b', main: true, state: 'differs' }, { key: 'c', main: false, state: 'matched-away' }] } });
  const ask = (change = () => {}, q = 0.001, m = M, both = q) => { const a = { side: 'long', track: 'swing', provenance: 'known', final: { state: 'reached' }, all: full(), development: full(), unseen: full() }; change(a); return decide(a, q, { both, method: m }); };
  assert.deepEqual(ask(), { key: 'preliminary', why: ['outside-a-full-report'] }, 'nothing else is missing: a full report would call this good');
  const five = 0.12121212121212122 - 0.07121212121212124; assert.ok(five < 0.05); assert.deepEqual(ask((a) => { for (const p of [a.all, a.unseen]) { p.lift.mean = p.lift.over = five; p.lean.mean = p.lean.over = five; } }).why, ['outside-a-full-report'], 'exactly 5 points is at least 5 points, whatever the last digit of the sum');
  const cases = { 'under 5 points': [(a) => { a.all.lift = { mean: 0.045, low: 0.01, high: 0.08, worth: 30 }; }, 'insufficient', 'too-uncertain'], 'range touches zero': [(a) => { a.all.lift.low = -0.01; }, 'insufficient', 'too-uncertain'],
    'no more on unseen days': [(a) => { a.unseen.lift = { mean: 0.02, low: -0.03, high: 0.07, worth: 30 }; }, 'preliminary', 'not-confirmed-on-unseen-days'], 'under 5 points on unseen days': [(a) => { a.unseen.lift = { mean: 0.09, over: 0.04, low: 0.01, high: 0.17, worth: 30 }; }, 'preliminary', 'not-confirmed-on-unseen-days'],
    'under 5 points over all finds': [(a) => { a.all.lift.over = 0.049; }, 'insufficient', 'small-over-all-finds'], 'a lean under 5 points over all finds': [(a) => { a.all.lean.over = 0.049; }, 'insufficient', 'direction-small-over-all-finds'], 'a sure absence, however few were compared': [(a) => { a.all.lift = { mean: 0.01, over: 0.001, low: -0.02, high: 0.04, worth: 30 }; }, 'none', 'no-material-advantage-over-similar-stocks'], 'a sure loss, however few were compared': [(a) => { a.all.lift.over = 0.01; a.all.hold.high = 0; }, 'none', 'holding-loses'],
    'holding unsure on unseen days': [(a) => { a.unseen.hold.low = -0.001; }, 'preliminary', 'holding-not-confirmed-on-unseen-days'], 'holding lost before': [(a) => { a.development.hold.mean = -0.001; }, 'preliminary', 'holding-not-positive'], 'holding loses': [(a) => { a.all.hold.high = 0; }, 'none', 'holding-loses'], 'holding earns nothing': [(a) => { a.all.hold.mean = 0; }, 'insufficient', 'holding-earns-nothing'],
    'no direction': [(a) => { a.all.lean = { mean: 0.01, low: -0.02, high: 0.04 }; }, 'none', 'no-direction'], 'the other direction': [(a) => { a.all.lean = { mean: -0.09, low: -0.13, high: -0.05 }; }, 'none', 'no-direction'], 'direction not sure': [(a) => { a.all.lean.low = 0; }, 'insufficient', 'direction-uncertain'], 'a sure but small lean': [(a) => { a.all.lean = { mean: 0.045, low: 0.01, high: 0.08 }; }, 'insufficient', 'direction-uncertain'], 'direction unknown': [(a) => { a.all.lean = { mean: null, low: null, high: null }; }, 'insufficient', 'direction-uncertain'],
    'no direction on unseen days': [(a) => { a.unseen.lean.low = -0.01; }, 'preliminary', 'direction-not-confirmed-on-unseen-days'], 'a small lean on unseen days': [(a) => { a.unseen.lean.over = 0.04; }, 'preliminary', 'direction-not-confirmed-on-unseen-days'], 'a lean owed to one stock': [(a) => { a.all.lean.withoutBest.symbol = 0; }, 'preliminary', 'owed-to-one-stock-day-or-control'],
    'one stock': [(a) => { a.all.withoutBest.symbol = 0; }, 'preliminary', 'owed-to-one-stock-day-or-control'], 'one day': [(a) => { a.all.withoutBest.session = -0.01; }, 'preliminary', 'owed-to-one-stock-day-or-control'], 'unknown rules': [(a) => { a.provenance = 'unknown'; }, 'preliminary', 'unknown-rules'], 'few unseen': [(a) => { a.unseen.compared = 99; }, 'preliminary', 'few-unseen-finds'],
    'one control': [(a) => { a.all.withoutBest.control = 0; }, 'preliminary', 'owed-to-one-stock-day-or-control'], 'no stated costs': [(a) => { a.all.hold.costed = false; }, 'preliminary', 'costs-not-stated'], 'short not borrowed': [(a) => { a.side = 'short'; a.all.hold.borrow.status = 'unverified'; }, 'preliminary', 'borrow-not-verified'],
    'poor controls': [(a) => { a.all.match.balance = 'poor'; }, 'insufficient', 'controls-not-alike'], 'feature gone': [(a) => { a.all.match.features[1].state = 'matched-away'; }, 'insufficient', 'feature-matched-away'], 'unseen feature unknown': [(a) => { a.unseen.match.features[1].state = 'unknown'; }, 'preliminary', 'feature-difference-not-shown-on-unseen-days'], 'balance unknown': [(a) => { a.all.match.balance = 'unknown'; }, 'preliminary', 'control-balance-not-shown'], 'unseen balance unknown': [(a) => { a.unseen.match.balance = 'unknown'; }, 'preliminary', 'control-balance-not-shown-on-unseen-days'], 'one main feature unknown': [(a) => { a.all.match.features[1].state = 'unknown'; }, 'preliminary', 'feature-difference-not-shown'], 'final look': [(a) => { a.final.state = 'final-look-not-reached'; }, 'preliminary', 'final-look-not-reached'], 'unseen holds left out': [(a) => { a.unseen.hold.n = 300; }, 'preliminary', 'holds-missing'], 'holds left out': [(a) => { a.all.hold.n = 300; }, 'preliminary', 'holds-missing'], 'repeats': [(a) => { a.all.lift.worth = 9; }, 'insufficient', 'too-much-repeated-evidence'],
    '99 finds compared': [(a) => { a.all.compared = 99; }, 'insufficient', 'few-finds'], '29 days': [(a) => { a.all.days = 29; }, 'insufficient', 'few-days'], '29 stocks': [(a) => { a.all.symbols = 29; }, 'insufficient', 'few-stocks'], '9 periods': [(a) => { a.all.blocks = 9; }, 'insufficient', 'few-separate-periods'], 'missing results': [(a) => { a.all.coverage = 0.89; }, 'insufficient', 'missing-outcomes'] };
  for (const [name, [change, key, why]] of Object.entries(cases)) { const k = ask(change); assert.equal(k.key, key, name); assert.ok(k.why.includes(why), `${name}: ${k.why}`); }
  assert.deepEqual(ask(undefined, 0.06), { key: 'insufficient', why: ['too-uncertain'] }, 'one lucky answer among many questions'); assert.deepEqual(ask(undefined, null).key, 'insufficient');
  for (const both of [0.06, null]) assert.deepEqual(ask(undefined, 0.001, M, both), { key: 'insufficient', why: ['direction-uncertain'] }, 'surely more strong moves, but the direction may be one lucky answer among many'); assert.equal(ask(undefined, 0.001, M, 0.05).key, 'preliminary'); assert.deepEqual(ask(undefined, 0.001, { ...METHOD, calibration: { status: 'validated' } }).why, ['method-is-a-draft', 'method-not-frozen', 'outside-a-full-report']);
});
