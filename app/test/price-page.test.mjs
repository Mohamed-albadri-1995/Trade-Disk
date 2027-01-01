import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { METHOD } from '../core/evaluation/method.mjs';
import { baseline } from '../core/evaluation/movement.mjs';
import { evaluate } from '../core/evaluation/verdict.mjs';
import { closeMinute } from '../core/calendar.mjs';
import { secondsAt } from '../core/evaluation/time.mjs';
import { sessionsBetween } from '../tools/prices/collect.mjs';
import { dayResult } from '../tools/prices/measure.mjs';
import { demoView, pageOf } from '../tools/prices/page.mjs';
import { label } from '../tools/prices/results.mjs';
import { overall, REASONS, sideOf, viewOf } from '../tools/prices/view.mjs';
import { matchOther } from '../tools/prices/plan.mjs';
import { matchControls } from '../core/evaluation/controls.mjs';
import { TESTS } from '../core/evaluation/tests.mjs';
import { nullMarket } from './evaluation-null.mjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`), clone = (x) => structuredClone(x);
const swing = nullMarket({ seed: 3, sessions: 30, stocks: 120 }).groups, H = METHOD.tracks.intraday.horizons, day = nullMarket({ seed: 4, sessions: 30, stocks: 120, horizons: [1, 2, 3, 4, 5] }).groups.map((g) => ({ ...g, track: 'intraday', horizon: H[g.horizon - 1], rows: g.rows.map((r) => ({ ...r, symbol: `D${r.symbol}`, controls: r.controls.map((c) => ({ ...c, symbol: `D${c.symbol}` })) })) }));   // another market, so other stocks

test('page: every percentage can be counted again from the stocks shown behind it', () => {
  const v = viewOf(swing, evaluate(swing)); let seen = 0;
  for (const c of Object.values(v.cards).flat()) for (const [k, b] of [['up', 1], ['down', -1]]) {
    const n = c.rows.filter((r) => r.b === b).length, s = c.rows.flatMap((r) => r.c).filter((x) => x.b === b).length; assert.equal(c[k].n, n); assert.equal(c[k].similar, s); near(c[k].rate, n / c.compared); near(c[k].normal, c.rows.reduce((a, r) => a + r.c.filter((x) => x.b === b).length / r.c.length, 0) / c.rows.length);
    for (const r of c.rows) { assert.equal(r.b, r.z >= 1.5 ? 1 : r.z <= -1.5 ? -1 : 0); assert.ok(Math.abs(Math.log(1 + r.m) / r.u - r.z) < 0.001); assert.ok(v.facts[`${r.s}|${r.f}`] && r.c.every((x) => v.facts[`${x.s}|${r.f}`]) && r.f < r.d); seen++; }
  }
  // number 4 from the two points shown for every stock: the share above the entry, one vote per find
  const share = (x) => (x.hi + x.lo > 0 ? x.hi / (x.hi + x.lo) : 0.5), avg = (l) => l.reduce((a, x) => a + x, 0) / l.length, close = (a, b, e) => assert.ok(Math.abs(a - b) < e, `${a} ${b}`);
  for (const c of Object.values(v.cards).flat()) { close(c.space.rate, avg(c.rows.map(share)), 2e-5); close(c.space.normal, avg(c.rows.map((r) => avg(r.c.map(share)))), 2e-5); for (const x of c.rows.flatMap((r) => [r, ...r.c])) assert.ok(x.hi >= 0 && x.lo >= 0 && x.z <= x.hi * 1.0001 && -x.z <= x.lo * 1.0001, 'it cannot end above its highest or below its lowest point'); }
  assert.ok(seen > 1000);
});
test('page: finds without a result are named with their reason, never counted, and add up to all', () => {
  const g = clone(swing), x = g.find((q) => q.screener === 'volume-surges' && q.horizon === 5), all = x.rows.length; x.rows[0].outcome = { status: 'not-traded-that-day' }; x.rows[0].holds = {}; x.rows[1].controls.length = 2; const gone = x.rows.pop(), was = x.rows.filter((r) => r.outcome.status === 'ok' && r.controls.length >= 3).length;
  const c = viewOf(g, evaluate(g), { planned: [...x.rows, gone].map((r) => ({ screener: 'volume-surges', symbol: r.symbol, entry: r.entry })) }).cards[5].find((q) => q.key === 'volume-surges'), why = Object.groupBy(c.left, (l) => l.why);
  assert.equal(c.compared + c.left.length, all); assert.equal(c.compared, was); assert.equal(why['not-traded-that-day'].length, 1); assert.ok(why['few-similar'].some((l) => l.s === x.rows[1].symbol)); assert.deepEqual(why.unfinished, [{ s: gone.symbol, d: gone.session, e: 575, why: 'unfinished' }]); assert.ok(c.left.every((l) => REASONS[l.why]));
});
test('page: an exact half is rounded up, as in school', () => {
  const html = readFileSync(new URL('../tools/prices/page.html', import.meta.url), 'utf8'), line = html.match(/const fx = (.*);\n/)[1], fx = new Function(`return ${line}`)();
  assert.equal(html.split('toFixed').length, 2, 'the page rounds in one place only');
  assert.deepEqual([fx(7.249999999999999, 1), fx(7.25, 1), fx(-7.249999999999999, 1), fx(7.2499, 1), fx(0, 1), fx(1.005, 2)], ['7.3', '7.3', '-7.3', '7.2', '0.0', '1.01']);
});
test('page: a stock that is not on a US exchange is named and never judged', () => {
  const g = clone(swing), x = g.find((q) => q.screener === 'volume-surges' && q.horizon === 5), k = (r) => `${r.symbol}|${r.session}`, all = x.rows.length, gone = x.rows.splice(0, 3), rest = clone(g); x.outside = gone.map(k); const plan = { planned: [...gone, ...x.rows].map((r) => ({ screener: 'volume-surges', symbol: r.symbol, entry: r.entry })) }, of = (l) => viewOf(l, evaluate(l), plan).cards[5].find((q) => q.key === 'volume-surges'), c = of(g), without = of(rest);
  assert.deepEqual([c.outside, c.total, c.compared + c.left.length], [3, all - 3, all]); assert.deepEqual(c.left.filter((l) => l.why === 'not-on-an-exchange').map((l) => `${l.s}|${l.d}`).sort(), gone.map(k).sort()); assert.ok(REASONS['not-on-an-exchange']); assert.deepEqual([c.up, c.down, c.space], [without.up, without.down, without.space], 'they change no number');
  x.outside.push(k(x.rows[0])); assert.throws(() => of(g), /cannot be judged/); x.outside.pop(); x.rows[0].outcome = { status: 'not-on-an-exchange' }; assert.throws(() => of(g), /cannot be judged/);
});
test('page: a find that could not be compared counts as no advantage, one that is not over does not count at all', () => {
  const g = clone(swing), x = g.find((q) => q.screener === 'volume-surges' && q.horizon === 5); x.rows.forEach((r, i) => { if (i % 3 === 0) r.controls = r.controls.slice(0, 2); if (i % 20 === 1) r.outcome = { status: 'stopped-trading' }; }); const late = x.rows.pop(), all = x.rows.length;
  const e = evaluate(g), v = viewOf(g, e, { planned: [...x.rows, late].map((r) => ({ screener: 'volume-surges', symbol: r.symbol, entry: r.entry })) }), c = v.cards[5].find((q) => q.key === 'volume-surges'); assert.deepEqual([c.total, c.compared + c.left.length], [all, all + 1]); assert.ok(c.compared < 0.7 * all && c.compared > 30); assert.equal(v.least, 5);
  for (const k of ['up', 'down', 'space']) near(c[k].over, (c[k].rate - c[k].normal) * c.compared / all); assert.equal(c.periods, new Set(x.rows.filter((r) => r.outcome.status === 'ok' && r.controls.length >= 3).map((r) => Math.floor(r.sessionIndex / 6))).size);
  const a = e.answers.find((q) => q.screener === 'volume-surges' && q.horizon === 5 && q.side === 'long'); a.evidence.all.lift.over = a.evidence.all.lift.mean; assert.throws(() => viewOf(g, e), /another number over all finds/);
  const thin = clone(evaluate(g)), b = thin.answers.find((q) => q.screener === 'volume-surges' && q.horizon === 5 && q.side === 'long'); b.key = 'insufficient'; b.why = ['small-over-all-finds', 'direction-small-over-all-finds']; assert.deepEqual(viewOf(g, thin).cards[5].find((q) => q.key === 'volume-surges').up.why.map((w) => /^Too many finds could not be compared\. Counted over all finds, .* 5 points/.test(w)), [true, true]);
});
test('page: no page is made when the stocks do not give the number of the engine', () => {
  const e = evaluate(swing), a = e.answers.find((x) => x.side === 'long').evidence.all; a.matchedRate += 0.001; assert.throws(() => viewOf(swing, e), /do not give the engine's number/);
  for (const [k, says] of [['above', /space above the entry: the stocks on the page do not give/], ['controlAbove', /space above the entry/], ['mean', /space above the entry/]]) { const e2 = evaluate(swing); e2.answers.find((x) => x.side === 'long').evidence.all.lean[k] += 0.001; assert.throws(() => viewOf(swing, e2), says); } const e3 = evaluate(swing); e3.answers.find((x) => x.side === 'long').evidence.all.hold.mean += 1e-6; assert.throws(() => viewOf(swing, e3), /two different results after costs/);
});
test('page: one stock with two different sets of facts on one day is refused', () => {
  const g = clone(swing), r = g[0].rows.find((x) => x.outcome.status === 'ok' && x.controls.length >= 3); r.measures.price *= 1.1; assert.throws(() => viewOf(g, evaluate(g)), /two different sets of facts/);
});
test('page: intraday stands apart and changes no swing answer', () => {
  const both = [...swing, ...day], a = evaluate(swing), b = evaluate(both), v = viewOf(both, b), alone = viewOf(swing, a); assert.deepEqual(v.tracks, [{ key: 'intraday', horizons: [15, 30, 60, 120, 'close'], past: 120, least: 60, main: 60 }, { key: 'swing', horizons: [1, 5, 10, 20], past: 252, least: 120, main: 5 }]);
  for (const h of [1, 5, 10, 20]) assert.deepEqual(v.cards[h], alone.cards[h]); assert.equal(Object.keys(v.cards).length, 9); assert.equal(b.questionsByTrack.swing, 40); assert.equal(b.questionsByTrack.intraday, 50);
});
test('page: what is said overall names the direction, and never promises more than the labels', () => {
  const s = (rate, label = 'Insufficient data') => ({ rate, normal: 0.1, label }), said = (...a) => overall(...a).join(), P = 'Promising', NO = 'No demonstrated advantage';
  assert.match(said(s(0.3, P), s(0.1), 1), /^more strong moves up, and the up side wins.*chance for buying, worth/); assert.match(said(s(0.3), s(0.1), 1), /^So far: more strong moves up.*not yet a reliable/); assert.match(said(s(0.3, P), s(0.3), 1), /also has more strong falls/); assert.match(said(s(0.1), s(0.3, P), -1), /^more strong moves down, and the down side wins.*short selling, worth.*if the shares can be borrowed/);
  // strong moves alone never name a side; the space around the entry does
  assert.match(said(s(0.3, NO), s(0.3, NO), 0), /^big moves both ways, but no side wins.*another signal/); assert.match(said(s(0.3), s(0.3), 0), /^So far: big moves both ways/); assert.match(said(s(0.3), s(0.1), 0), /^So far: more strong moves up, but no side clearly wins/); assert.match(said(s(0.12, NO), s(0.02, NO), 0), /^No clear difference/); assert.match(said(s(0.12), s(0.1), 1), /^So far: the up side wins, but without more strong moves up/);
  for (const [u, d] of [[s(0.3), s(0.3)], [s(0.3), s(0.1)], [s(0.1), s(0.1)]]) assert.match(said(u, d, null), /^Too early to say/, 'no range, no word about a side');
});
test('page: the side that wins is the engine’s own rule: at least 5 points, and surely so', () => {
  const is = (low, mean, high) => sideOf({ low, mean, high }); assert.deepEqual([is(0.01, 0.05, 0.09), is(0.01, 0.049, 0.09), is(0, 0.08, 0.16), is(-0.09, -0.05, -0.01), is(-0.09, -0.049, -0.01), is(-0.16, -0.08, 0), is(-0.02, 0.01, 0.04), is(null, 0.2, null)], [1, 0, 0, -1, 0, 0, 0, null]);
  // exactly 5 points, as the computer adds them up: the last digit must not decide
  const up = (rate, normal) => overall({ rate, normal, label: 'Insufficient data' }, { rate: 0.1, normal: 0.1, label: 'Insufficient data' }, 0)[0], a = [0.12121212121212122, 0.07121212121212124], b = [0.1360759493670886, 0.08607594936708844]; assert.ok(a[0] - a[1] < 0.05 && b[0] - b[1] > 0.05); assert.equal(up(...a), up(...b)); assert.equal(is(0.01, a[0] - a[1], 0.09), 1); assert.equal(is(-0.09, a[1] - a[0], -0.01), -1);
});
test('page: one file, everything inside, nothing asked from the network, and the example says it is one', async () => {
  const v = await demoView(), html = pageOf(v), data = html.match(/id="data">([^<]*)</)[1]; assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(data, 'base64'))), JSON.parse(JSON.stringify(v))); assert.equal(v.demo, true); assert.ok(Object.values(v.cards).flat().every((c) => /^Demo [A-E]$/.test(c.name))); assert.doesNotMatch(readFileSync(new URL('../tools/prices/page.html', import.meta.url), 'utf8'), /https?:|fetch\(|src=|@import/);
});

/* a made-up stock with a bar every minute, worked out again by hand */
const S = sessionsBetween('2026-01-02', '2026-12-23'), E = S.length - 5, wave = (i, m) => 20 * Math.exp(0.01 * Math.sin(i * 1.7 + m / 40) + 0.00002 * m * Math.cos(i * 2.3)), market = { sessions: S, index: new Map(S.map((d, i) => [d, i])) };
const stock = (scale = 1, skip = () => false) => ({ t: 'F', listed: true, scale: () => scale, daily: S.map(() => ({ close: 20 })), days: new Map(S.map((d, i) => [d, Array.from({ length: closeMinute(d) - 565 }, (_, k) => 565 + k).filter((m) => !skip(i, m)).map((m) => ({ t: secondsAt(d, m), m, o: wave(i, m) * scale, h: wave(i, m) * 1.0005 * scale, l: wave(i, m) * 0.9995 * scale, c: wave(i, m + 1) * scale, v: 100 }))])) });
const at = (i, minute = 575) => ({ session: S[i], minute, earliest: secondsAt(S[i], minute) }), run = (s, e) => dayResult(s, market, e, { dollarVol: 2e7 });
test('intraday: the move and U of each length are what a hand calculation gives', () => {
  const r = run(stock(), at(E)); for (const h of H) {
    const past = []; for (let i = 0; i < E; i++) { const end = closeMinute(S[i]), stop = h === 'close' ? end : 575 + h; past.push(Math.log(wave(i, stop) / wave(i, 575))); } const med = (a) => { const s = [...a].sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }, l = past.slice(-120), m = med(l);
    near(r[h].outcome.U, 1.4826 * med(l.map((x) => Math.abs(x - m)))); near(r[h].outcome.closing.log, Math.log(wave(E, h === 'close' ? closeMinute(S[E]) : 575 + h) / wave(E, 575))); assert.ok(r[h].holds.long.held.length === 1); near(r[h].holds.long.gross, r[h].outcome.closing.ret); near(r[h].holds.short.gross, -r[h].outcome.closing.ret);
  }
  assert.equal(new Set(H.map((h) => r[h].outcome.U)).size, 5, 'every length has its own U');
});
test('intraday: nothing from the find day changes U, nothing after the hold changes the result, and a split changes neither', () => {
  const a = run(stock(), at(E)), s = stock(), bars = s.days.get(S[E]); bars.forEach((b) => { if (b.m >= 575 + 60) for (const k of ['o', 'h', 'l', 'c']) b[k] *= 3; }); const b = run(s, at(E)); for (const h of [15, 30, 60]) assert.deepEqual(b[h], a[h]); assert.equal(b[120].outcome.U, a[120].outcome.U); assert.notEqual(b[120].outcome.closing.ret, a[120].outcome.closing.ret);
  const half = run(stock(0.5), at(E)); for (const h of H) { near(half[h].outcome.U, a[h].outcome.U); near(half[h].outcome.closing.ret, a[h].outcome.closing.ret); near(half[h].outcome.entry, a[h].outcome.entry); }
});
test('intraday: too late in the day is left out by the clock; a missing price is missing', () => {
  const late = run(stock(), at(E, 930)); assert.deepEqual(H.map((h) => late[h].due), [true, true, false, false, true]); const i = S.indexOf('2026-11-27'); assert.equal(closeMinute(S[i]), 780); assert.deepEqual(H.map((h) => run(stock(), at(i, 700))[h].due), [true, true, true, false, true], 'a half day');
  const hole = run(stock(1, (k, m) => k === E && m >= 575 && m < 582), at(E)); assert.ok(H.every((h) => hole[h].outcome.status === 'no-price-within-5-minutes' && !hole[h].holds)); const two = run(stock(1, (k, m) => k === E && m >= 575 && m < 577), at(E)); near(two[15].outcome.closing.log, Math.log(wave(E, 592) / wave(E, 577)));
  assert.equal(run(stock(), at(40))[60].outcome.status, 'baseline-insufficient'); assert.equal(baseline([], { track: 'intraday', before: 'x' }).status, 'baseline-insufficient');
});
test('other industries: a separate check that changes nothing in the main result, and refuses to mix', () => {
  const small = clone([...swing, ...day]), cut3 = (g) => g.rows.filter((r, i) => i % 3 === 0), other = small.map((g) => ({ ...g, rows: clone(cut3(g)).map((r) => ({ ...r, same: 2, others: r.controls.length, controls: r.controls.map((c) => ({ ...c, symbol: `${c.symbol}x`, measures: { ...c.measures, sector: 'OTHER' } })) })) })); small.forEach((g) => cut3(g).forEach((r) => { r.controls = r.controls.slice(0, 2); }));
  const e = evaluate(small), a = viewOf(small, e), b = viewOf(small, e, { other }); let n = 0; for (const [h, l] of Object.entries(b.cards)) l.forEach((c, i) => { const { other: x, ...rest } = c; assert.deepEqual(rest, a.cards[h][i], 'label, numbers, finds and reasons are the same without it'); if (!x) return; n++; assert.equal(x.label ?? x.up.label ?? x.down.label, undefined, 'no verdict'); assert.ok(x.rows.every((r) => !c.rows.some((q) => q.s === r.s && q.d === r.d) && c.left.some((q) => q.s === r.s && q.d === r.d && q.why === 'few-similar') && r.same === 2)); assert.ok(x.balance && Object.keys(x.gaps).length === 4 && x.features.some((f) => f.main)); });
  assert.equal(n, 45); const same = clone(other); same[1].rows[0].controls[0].measures.sector = same[1].rows[0].measures.sector; assert.throws(() => viewOf(small, e, { other: same }), /same or an unknown industry/); assert.throws(() => viewOf(swing, evaluate(swing), { other: other.slice(0, 20) }), /both comparisons/);
});
test('other industries: the same limits, the same list and the same exclusions; only the industry differs', () => {
  const x = (symbol, sector, price = 20) => ({ symbol, asOf: '2026-12-21', price, dollarVol: 5e7, volatility: 0.03, marketCap: 1e9, sector }), list = { id: 'l', asOf: '2026-12-21', stocks: [x('F', '73'), x('S1', '73'), x('S2', '73'), x('A', '28'), x('B', '36', 25), x('C', '60', 22), x('FAR', '28', 40), x('PICK', '28'), x('NONE', null), { ...x('OLD', '28'), asOf: '2026-12-18' }] }, f = { symbol: 'F', entry: { session: '2026-12-22' } }, o = { picked: new Set(['F', 'PICK']), tests: TESTS['volume-surges'] };
  const r = matchOther(f, list, o); assert.equal(r.status, 'ok'); assert.deepEqual(r.controls.map((c) => c.symbol), ['A', 'C', 'B']); assert.deepEqual(r.controls.map((c) => c.measures.sector), ['28', '60', '36']); assert.equal(r.left.picked, 1); assert.equal(r.left.stale, 1); assert.equal(r.left['not-similar'], 1);
  const m = matchControls({ symbol: 'F', session: '2026-12-22' }, list, o); assert.equal(m.status, 'unmatched'); assert.equal(m.available, 2, 'the main rule is as it was');
});
test('page: without a fair U nothing is promising; the check can only take the word away, and changes no number', () => {
  assert.equal(label({ finds: 9, missing: 0, key: 'preliminary' }), 'Promising'); assert.equal(label({ finds: 9, missing: 0, key: 'preliminary', fair: false }), 'Insufficient data'); assert.equal(label({ finds: 9, missing: 0, key: 'none', fair: false }), 'No demonstrated advantage');
  const e = evaluate(swing), a = viewOf(swing, e), ruler = Object.fromEntries([1, 5, 10, 20].map((h) => [`swing|${h}`, { ok: h !== 5, at: [] }])), b = viewOf(swing, e, { ruler }), bare = (c) => ({ ...c, label: 0, up: { ...c.up, label: 0, why: 0 }, down: { ...c.down, label: 0, why: 0 } }); for (const h of [1, 10, 20]) assert.deepEqual(b.cards[h], a.cards[h]); assert.deepEqual(b.cards[5].map(bare), a.cards[5].map(bare)); assert.ok(b.cards[5].every((c) => /not shown to be a fair/.test(c.up.why[0]) && /not shown to be a fair/.test(c.down.why[0]) && c.label !== 'Promising'));
});
test('page: a U from a short past, or a stock that lately changed, is counted and named', () => {
  const g = clone(swing), used = g[0].rows.filter((r) => r.outcome.status === 'ok' && r.controls.length >= 3); used[0].past = { n: 130, short: true }; used[1].past = { n: 252, short: false }; used[1].regime = 'calmer'; const c = viewOf(g, evaluate(g)).cards[g[0].horizon].find((x) => x.key === g[0].screener), at = (r) => c.rows.find((x) => x.s === r.symbol && x.d === r.session); assert.equal(c.short, 1); assert.equal(c.changed, 1); assert.deepEqual([at(used[0]).n, at(used[0]).q, at(used[1]).g], [130, 1, -1]);
});
