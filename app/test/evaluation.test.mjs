// The Screener Evaluation engine (core/evaluation): time, ruler, moves, trade, controls, answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METHOD } from '../core/evaluation/method.mjs';
import { candidates, clock, entryBar, entryFor, nextSession, secondsAt } from '../core/evaluation/time.mjs';
import { baseline, intradayWindows, outcome, rank, swingWindows } from '../core/evaluation/movement.mjs';
import { referenceTrade } from '../core/evaluation/trade.mjs';
import { balance, matchControls } from '../core/evaluation/controls.mjs';
import { clustered, falseDiscovery, random, tQuantile, tTail } from '../core/evaluation/stats.mjs';
import { assess, decide, evaluate } from '../core/evaluation/verdict.mjs';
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
test('entry: before the open → 09:35; during the market → the next minute; after the close → 09:35 next session', () => {
  const e = (d, h, m, s) => { const x = entryFor(at(d, h, m, s)); return [x.phase, x.session, x.minute, x.rule]; };
  assert.deepEqual(e('2026-12-21', 7, 12), ['premarket', '2026-12-21', 575, 'open-0935']); assert.deepEqual(e('2026-12-21', 9, 29, 59), ['premarket', '2026-12-21', 575, 'open-0935']);
  assert.deepEqual(e('2026-12-21', 9, 31, 5), ['regular', '2026-12-21', 572, 'next-minute']);
  assert.deepEqual(e('2026-12-21', 11, 0, 3), ['regular', '2026-12-21', 661, 'next-minute']); assert.deepEqual(e('2026-12-21', 11, 0, 0), ['regular', '2026-12-21', 661, 'next-minute']);
  assert.deepEqual(e('2026-12-21', 15, 59, 5), ['regular', '2026-12-22', 575, 'next-session-0935']); assert.deepEqual(e('2026-12-21', 17, 0), ['afterhours', '2026-12-22', 575, 'next-session-0935']);
  assert.deepEqual(e('2026-11-27', 13, 5), ['afterhours', '2026-11-30', 575, 'next-session-0935'], 'half day: shut at 13:00, then a weekend');
  assert.deepEqual(e('2026-12-24', 18, 0), ['afterhours', '2026-12-28', 575, 'next-session-0935'], 'Christmas and a weekend'); assert.deepEqual(e('2026-12-26', 12, 0), ['closed', '2026-12-28', 575, 'next-session-0935']);
  assert.equal(nextSession('2025-01-08'), '2025-01-10', 'the day of mourning'); assert.throws(() => entryFor(NaN), /exact time/);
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
  const s = Array.from({ length: 300 }, (_, i) => ({ day: `d${String(i).padStart(3, '0')}`, close: 100 + i })), price = (d) => (d === 'd100' ? null : 99 + +d.slice(1));
  const w = swingWindows(s, 5, 'd290', price); assert.equal(w.at(-1).end, 'd289'); assert.equal(w.at(-1).start, 'd284'); near(w.at(-1).r, Math.log(389 / 383)); assert.equal(w.length, 251); assert.ok(!w.some((x) => x.start === 'd100'));
  assert.equal(swingWindows(s, 20, 'd290', price).at(-1).start, 'd269');
});
test('intraday past: same time of day and same length; a half day too short for it is left out', () => {
  const day = (d, close, from = 570) => ({ day: d, close, bars: Array.from({ length: close - from }, (_, i) => ({ t: from + i, o: 100, h: 101, l: 99, c: 100 + (from + i) / 1000, v: 1 })) }), m = (t) => t;
  const w = intradayWindows([day('a', 960), day('b', 780), day('c', 960, 704), day('d', 960, 720)], 120, 700, m); assert.deepEqual(w.map((x) => x.day ?? x.start), ['a', 'c'], 'b ends at 13:00; d first trades too late');
  near(w[0].r, Math.log((100 + 0.819) / 100)); near(intradayWindows([day('a', 960)], 'close', 575, m)[0].r, Math.log((100 + 0.959) / 100));
});

/* ---------------------------------------------------------------- moves */
const B = { U: 0.02, status: 'ok', returns: Array.from({ length: 100 }, (_, i) => (i - 50) / 1000) }, bar = (o, h, l, c, i) => ({ o, h, l, c, at: i });
test('moves: end, best, worst and first touch, for a long and a short', () => {
  const o = outcome({ entry: 100, base: B, complete: true, steps: [bar(100, 104, 99, 103, 1), bar(103, 103, 95, 96, 2)] });
  near(o.ret, -0.04); near(o.longMfe, 0.04); near(o.longMae, -0.05); near(o.shortMfe, 0.05); near(o.shortMae, -0.04); near(o.z, Math.log(0.96) / 0.02);
  assert.deepEqual([o.band, o.exceptional, o.touchedUp, o.touchedDown], ['down', 'down', 1, 2], 'up first, then down: both are kept');
  near(o.percentile, rank(B.returns, Math.log(0.96)));
});
test('moves: unfinished, missing or unruled outcomes are never a zero return', () => {
  assert.equal(outcome({ entry: 100, base: B, complete: false, steps: [bar(1, 1, 1, 1, 1)] }).status, 'horizon-incomplete'); assert.equal(outcome({ entry: 100, base: B, complete: false, steps: [] }).status, 'no-prices');
  const o = outcome({ entry: 100, base: { U: null, status: 'baseline-insufficient' }, complete: true, steps: [bar(100, 101, 99, 100, 1)] }); assert.equal(o.status, 'baseline-insufficient'); assert.equal(o.band, undefined);
});

/* ---------------------------------------------------------------- reference trade */
test('trade: target, stop, end of period, gaps, unknown order, both sides', () => {
  const T = (side, steps, costPct = 0) => referenceTrade({ side, entry: 100, U: 0.02, steps, costPct }), up = 100 * Math.exp(0.03), dn = 100 * Math.exp(-0.02);
  let t = T('long', [bar(100, 101, 99, 100, 1), bar(100, 104, 99.9, 103, 2)]); assert.deepEqual([t.exit, t.at, t.ambiguous], ['target', 2, false]); near(t.price, up); near(t.r, (up - 100) / (100 - dn));
  t = T('long', [bar(100, 101, 97, 98, 1)]); assert.equal(t.exit, 'stop'); near(t.r, -1);
  t = T('long', [bar(100, 101, 99, 100.5, 1)]); assert.equal(t.exit, 'time'); near(t.net, 0.005);
  t = T('long', [bar(100, 100, 99, 99, 1), bar(90, 91, 89, 90, 2)]); assert.equal(t.price, 90); assert.ok(t.r < -5, 'a gap costs more than 1 R'); t = T('long', [bar(100, 100, 99, 99, 1), bar(110, 111, 80, 90, 2)]); assert.deepEqual([t.exit, t.price], ['target', 110]);
  t = T('long', [bar(100, 105, 95, 100, 1)]); assert.deepEqual([t.exit, t.ambiguous], ['stop', true]); near(t.r, -1); assert.ok(t.kinderR > 1.4);
  t = T('short', [bar(100, 101, 96, 97, 1)]); assert.equal(t.exit, 'target'); near(t.price, 100 * Math.exp(-0.03)); assert.ok(t.r > 0); assert.equal(t.borrow, 'unverified');
  t = T('short', [bar(100, 103, 99, 102, 1)]); assert.equal(t.exit, 'stop'); near(t.r, -1); t = T('short', [bar(100, 100, 99, 100, 1), bar(108, 109, 107, 108, 2)]); assert.equal(t.price, 108); assert.ok(t.r < -3);
  near(T('long', [bar(100, 101, 97, 98, 1)], 0.5).r, -1 - 0.005 / (1 - Math.exp(-0.02))); assert.equal(referenceTrade({ side: 'long', entry: 100, U: null, steps: [bar(1, 1, 1, 1, 1)] }).status, 'no-trade');
});

/* ---------------------------------------------------------------- controls */
const ev = { symbol: 'EVT', session: '2026-12-21', price: 50, dollarVol: 1e7, volatility: 0.03, sector: 'Tech' }, u = (symbol, x = {}) => ({ symbol, asOf: '2026-12-18', price: 50, dollarVol: 1e7, volatility: 0.03, sector: 'Tech', ...x });
test('controls: similar, not picked, not itself, nearest first, never forced', () => {
  const m = matchControls(ev, [u('EVT'), u('PICKED'), u('FAR', { price: 500 }), u('OTHER', { sector: 'Energy' }), u('B', { price: 55 }), u('A', { price: 55 }), u('C'), u('NOVOL', { volatility: null })], { picked: new Set(['EVT', 'PICKED']) });
  assert.deepEqual(m.controls.map((c) => c.symbol), ['C', 'A', 'B']); assert.equal(matchControls(ev, [u('FAR', { price: 500 })], { picked: new Set() }).status, 'unmatched');
  assert.match(matchControls({ ...ev, volatility: null }, [u('C')], { picked: new Set() }).why, /volatility/); assert.equal(matchControls(ev, Array.from({ length: 9 }, (_, i) => u(`S${i}`)), { picked: new Set() }).controls.length, 5);
});
test('controls: only from a list dated before the session, and never on what the screener looks for', () => {
  for (const asOf of ['2026-12-21', '2026-12-22', undefined]) assert.throws(() => matchControls(ev, [u('C', { asOf })], { picked: new Set() }), /dated before/); assert.throws(() => matchControls(ev, [u('C')], {}), /picked/);
  const m = matchControls(ev, [u('WILD', { volatility: 0.2 })], { picked: new Set(), ignore: ['volatility'] }); assert.equal(m.status, 'ok'); assert.ok(!m.on.includes('volatility'));
  assert.equal(balance([{ event: ev, controls: [u('C')] }]).price, 0); assert.ok(balance([{ event: ev, controls: [u('C', { price: 40 })] }]).price > 0);
});

/* ---------------------------------------------------------------- statistics */
test('statistics: Student’s t against printed tables, false-discovery against a worked case', () => {
  for (const [q, df, t] of [[0.975, 1, 12.706], [0.975, 9, 2.262], [0.975, 29, 2.045], [0.95, 10, 1.812], [0.995, 5, 4.032]]) near(tQuantile(q, df), t, 0.001); near(tTail(0, 7), 0.5, 1e-9);
  assert.deepEqual(falseDiscovery([0.01, 0.04, 0.03, null, 0.5]).map((x) => x && +x.toFixed(4)), [0.04, 0.0533, 0.0533, null, 0.5]);
});
test('statistics: same input, same answer; one busy day is not a hundred facts', () => {
  const r = random(5), rows = Array.from({ length: 400 }, (_, i) => ({ x: normal(r), block: i % 40, symbol: `s${i % 80}` })), a = clustered(rows); assert.deepEqual(clustered(rows), a); assert.ok(a.effective > 120);
  const day = Array.from({ length: 40 }, () => normal(r)), same = rows.map((q) => ({ ...q, x: day[q.block] + 0.1 * normal(r) })), b = clustered(same); assert.ok(b.effective < 60, `${b.effective}`); assert.ok(b.high - b.low > 2 * 1.96 / Math.sqrt(400));
});

/* ---------------------------------------------------------------- answers, on made-up markets */
// Every day and every stock has its own shock. lift = extra chance of a strong move the screener finds.
function market({ seed, days = 60, perDay = 10, lift = 0, edge = 0, down = 0, rules = 'v1', first = 0 }) {
  const r = random(seed), sticky = new Map(), rows = [];
  for (let d = 0; d < days; d++) { const shock = 0.08 * normal(r); for (let i = 0; i < perDay; i++) {
    const symbol = `S${Math.floor(r() * 150)}`; if (!sticky.has(symbol)) sticky.set(symbol, 0.05 * normal(r));
    const draw = (more) => { const x = r(), p = Math.min(0.9, Math.max(0.01, 0.13 + shock + more)), q = Math.min(0.09, 0.09) + (more ? down : 0); return { status: 'ok', band: x < p ? 'up' : x > 1 - q ? 'down' : 'inside' }; };
    const o = draw(lift + sticky.get(symbol)), t = (s) => ({ status: 'ok', exit: 'time', ambiguous: false, r: (s === 'long' ? 1 : -1) * edge + normal(r), kinderR: 0 });
    rows.push({ account: 'a', rules, symbol, session: new Date(Date.UTC(2027, 0, 1 + first + d)).toISOString().slice(0, 10), block: first + d, outcome: o, controls: Array.from({ length: 4 }, () => draw(0)), trades: { long: t('long'), short: t('short') } });
  } }
  return rows;
}
const M = { ...METHOD, frozenOn: '2027-03-01', stats: { ...METHOD.stats, resamples: 400 } }, long = (rows, m = M) => { const a = assess(rows, 'long', { method: m }); return decide(a, a.all.lift.p, { method: m }); };
test('answers: with no advantage in the market, one is hardly ever claimed', () => {
  let claims = 0, good = 0, covered = 0; const N = 120;
  for (let s = 0; s < N; s++) { const rows = market({ seed: 1000 + s }), a = assess(rows, 'long', { method: M }), k = decide(a, a.all.lift.p, { method: M }).key; if (k === 'preliminary' || k === 'good') claims++; if (k === 'good') good++; if (a.all.lift.low <= 0 && a.all.lift.high >= 0) covered++; }
  assert.equal(good, 0); assert.ok(claims <= N * 0.05, `${claims} of ${N}`); assert.ok(covered / N >= 0.92, `the 95% range held the truth ${covered} of ${N} times`);
});
test('answers: a real advantage is found, and only called good once unseen days confirm it', () => {
  let found = 0; for (let s = 0; s < 20; s++) if (['good', 'preliminary'].includes(long(market({ seed: 50 + s, days: 110, lift: 0.2, edge: 0.4 })).key)) found++; assert.ok(found >= 19, `${found}`);
  const rows = market({ seed: 7, days: 120, lift: 0.25, edge: 0.5 }); assert.equal(long(rows).key, 'good');
  assert.deepEqual(long(rows, { ...M, frozenOn: null }).key, 'preliminary', 'a method that is not frozen can prove nothing'); assert.ok(long(rows, { ...M, frozenOn: '2027-04-25' }).why.includes('few-unseen-finds'));
  const faded = [...market({ seed: 8, days: 60, lift: 0.35, edge: 0.6 }), ...market({ seed: 9, days: 60, first: 60, lift: 0, edge: 0 })]; assert.notEqual(long(faded).key, 'good', 'it stopped working on the unseen days');
});
test('answers: old finds with unknown rules, and a losing reference trade, cannot be good', () => {
  const k = long(market({ seed: 7, days: 120, lift: 0.25, edge: 0.5, rules: null })); assert.equal(k.key, 'preliminary'); assert.ok(k.why.includes('unknown-rules'));
  const l = long(market({ seed: 7, days: 120, lift: 0.25, edge: -0.6 })); assert.deepEqual([l.key, l.why[0]], ['none', 'moves-more-but-the-reference-trade-loses']);
});
test('answers: too little is "insufficient", a sure absence is "none", a sure disadvantage is "unfavorable"', () => {
  assert.equal(long(market({ seed: 3, days: 20, lift: 0.3 })).key, 'insufficient'); assert.equal(long([]).key, 'insufficient');
  assert.equal(long(market({ seed: 4, days: 300, perDay: 25, lift: 0 })).key, 'none'); assert.equal(long(market({ seed: 4, days: 300, perDay: 25, lift: -0.12 })).key, 'unfavorable');
  const one = market({ seed: 12, days: 120, lift: 0, edge: 0.5 }).map((x, i) => (i % 4 === 0 ? { ...x, symbol: 'ONE', outcome: { status: 'ok', band: 'up' } } : x)); assert.notEqual(long(one).key, 'good', 'owed to one stock');
  const gone = market({ seed: 7, days: 120, lift: 0.25, edge: 0.5 }).map((x, i) => (i % 5 === 0 ? { ...x, outcome: { status: 'no-prices' } } : x)); assert.ok(long(gone).why.includes('missing-outcomes'));
});
test('answers: accounts and rule versions cannot be mixed; the holding time is chosen in advance', () => {
  const rows = market({ seed: 1 }); assert.throws(() => assess([...rows, { ...rows[0], account: 'b' }], 'long'), /two accounts/); assert.throws(() => assess([...rows, { ...rows[0], rules: 'v2' }], 'long'), /different rules/);
  const weak = market({ seed: 2, days: 120 }), strong = market({ seed: 7, days: 120, lift: 0.3, edge: 0.5 }), e = evaluate([{ screener: 's', rules: 'v1', track: 'swing', horizon: 5, rows: weak }, { screener: 's', rules: 'v1', track: 'swing', horizon: 1, rows: strong }, { screener: 's', rules: 'v1', track: 'intraday', horizon: 60, rows: strong }], { method: M });
  assert.equal(e.questions, 6); assert.equal(e.answers.find((x) => x.horizon === 1 && x.side === 'long').key, 'good'); assert.equal(e.verdicts.length, 2, 'swing and intraday stay apart');
  assert.ok(!e.verdicts.find((v) => v.track === 'swing').key.startsWith('good'), 'the 1-session result cannot stand in for the 5-session one'); assert.equal(e.verdicts.find((v) => v.track === 'intraday').key, 'good-long');
});
test('the method cannot be changed by accident', () => { assert.throws(() => { METHOD.minLift = 0; }); assert.throws(() => { METHOD.tracks.swing.minHistory = 1; }); assert.equal(METHOD.minLift, 0.05); });
test('good needs every single condition: take any one away and it is not good', () => {
  const full = () => ({ completed: 400, days: 60, symbols: 80, blocks: 40, coverage: 0.99, controlCoverage: 0.95, lift: { mean: 0.12, low: 0.07, high: 0.17 }, trade: { mean: 0.2, low: 0.05, high: 0.35 }, withoutBest: { symbol: 0.1, session: 0.1 } });
  const ask = (change = () => {}, q = 0.001, m = M) => { const a = { provenance: 'known', all: full(), development: full(), unseen: full() }; change(a); return decide(a, q, { method: m }); };
  assert.equal(ask().key, 'good');
  const cases = { 'under 5 points': [(a) => { a.all.lift = { mean: 0.045, low: 0.01, high: 0.08 }; }, 'insufficient', 'too-uncertain'], 'range touches zero': [(a) => { a.all.lift.low = -0.01; }, 'insufficient', 'too-uncertain'],
    'no more on unseen days': [(a) => { a.unseen.lift = { mean: 0.02, low: -0.03, high: 0.07 }; }, 'preliminary', 'not-confirmed-on-unseen-days'], 'under 5 points on unseen days': [(a) => { a.unseen.lift = { mean: 0.04, low: 0.01, high: 0.07 }; }, 'preliminary', 'not-confirmed-on-unseen-days'],
    'trade unsure on unseen days': [(a) => { a.unseen.trade.low = -0.01; }, 'preliminary', 'reference-trade-not-confirmed-on-unseen-days'], 'trade lost before': [(a) => { a.development.trade.mean = -0.01; }, 'preliminary', 'reference-trade-not-positive'], 'trade loses': [(a) => { a.all.trade.high = -0.01; }, 'none', 'moves-more-but-the-reference-trade-loses'],
    'one stock': [(a) => { a.all.withoutBest.symbol = 0; }, 'preliminary', 'owed-to-one-stock-or-day'], 'one day': [(a) => { a.all.withoutBest.session = -0.01; }, 'preliminary', 'owed-to-one-stock-or-day'], 'unknown rules': [(a) => { a.provenance = 'unknown'; }, 'preliminary', 'unknown-rules'], 'few unseen': [(a) => { a.unseen.completed = 99; }, 'preliminary', 'few-unseen-finds'],
    '99 finds': [(a) => { a.all.completed = 99; }, 'insufficient', 'few-finds'], '29 days': [(a) => { a.all.days = 29; }, 'insufficient', 'few-days'], '29 stocks': [(a) => { a.all.symbols = 29; }, 'insufficient', 'few-stocks'], '9 periods': [(a) => { a.all.blocks = 9; }, 'insufficient', 'few-separate-periods'], 'missing results': [(a) => { a.all.coverage = 0.89; }, 'insufficient', 'missing-outcomes'], 'few controls': [(a) => { a.all.controlCoverage = 0.79; }, 'insufficient', 'few-controls'] };
  for (const [name, [change, key, why]] of Object.entries(cases)) { const k = ask(change); assert.equal(k.key, key, name); assert.ok(k.why.includes(why), `${name}: ${k.why}`); }
  assert.deepEqual(ask(undefined, 0.06), { key: 'insufficient', why: ['too-uncertain'] }, 'one lucky answer among many questions'); assert.deepEqual(ask(undefined, null).key, 'insufficient'); assert.deepEqual(ask(undefined, 0.001, { ...M, frozenOn: null }).why, ['method-not-frozen']);
});
