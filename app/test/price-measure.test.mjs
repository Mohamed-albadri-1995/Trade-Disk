import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { closeMinute } from '../core/calendar.mjs';
import { entryFor, secondsAt } from '../core/evaluation/time.mjs';
import { sessionsBetween } from '../tools/prices/collect.mjs';
import { grew } from '../tools/prices/earnings.mjs';
import { readFinds } from '../tools/prices/finds.mjs';
import { openMarket, polygonName, splitFactor, splitsOf } from '../tools/prices/market.mjs';
import { features, openStock, result } from '../tools/prices/measure.mjs';
import { match, wantDetails, wantMinutes } from '../tools/prices/plan.mjs';
import { openStore, pack } from '../tools/prices/store.mjs';

// a small made-up market: 12 stocks of two sectors, one 2-for-1 split, one company that disappears
const dir = mkdtempSync(join(tmpdir(), 'market-')), store = openStore(dir), S = sessionsBetween('2025-09-15', '2026-12-23'), N = S.length, SPLIT = S[N - 30], GONE = S[N - 10]; after(() => rmSync(dir, { recursive: true }));
const T = ['F', 'G', 'A', 'B', 'C', 'D', 'E', 'X', 'Y', 'Z', 'V', 'BIG'], wave = (i, k) => Math.exp(0.02 * Math.sin(i * 1.7 + k) + 0.013 * Math.cos(i * 0.9 + 2 * k)), close = (t, i) => (t === 'BIG' ? 400 : 20) * wave(i, T.indexOf(t)) * (t === 'F' && S[i] < SPLIT ? 2 : 1);
const lives = (t, i) => t !== 'V' || S[i] < GONE;
S.forEach((d, i) => { const l = T.filter((t) => lives(t, i)), c = l.map((t) => close(t, i)); store.write(`days/${d}`, { d, T: l, o: c, h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), c, v: l.map((t) => (t === 'F' && d < SPLIT ? 5e5 : 1e6)) }); if (i > N - 45) store.write(`lists/${d}`, { d, stocks: l.map((t) => [t, 'CS']) }); });
store.write('splits/x', [['F', SPLIT, 1, 2], ['F', SPLIT, 1, 2]]); T.forEach((t) => store.write(`details/${t}`, { t, d: S[N - 44], sic: ['X', 'Y', 'Z'].includes(t) ? '2834' : t === 'E' ? null : '7372', shares: 1e6 }));
// minutes: 09:30 to 09:59; stock G never trades at 09:35 to 09:41, stock A only from 09:37
const bars = (t) => S.flatMap((d, i) => (lives(t, i) ? Array.from({ length: 30 }, (_, k) => k).filter((k) => !(t === 'G' && k >= 5 && k <= 11) && !(t === 'A' && k >= 5 && k < 7)).map((k) => { const c = close(t, i); return { t: secondsAt(d, 570 + k) * 1000, o: c, h: c * 1.001, l: c * 0.999, c, v: t === 'F' && d < SPLIT ? 500 : 1000 }; }) : []));
for (const t of T) { store.write(`parts/${t}/000`, { next: null, ...pack(bars(t)) }); store.write(`minutes/${t}`, { t, parts: ['000'] }); }
const market = openMarket(store, S), at = (day, minute = 575) => ({ session: day, minute, earliest: secondsAt(day, minute) }), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);

test('measure: a split changes the scale and nothing else', () => {
  assert.equal(splitFactor([['2026-05-05', 1, 2]], '2026-05-04'), 0.5); assert.equal(splitFactor([['2026-05-05', 1, 2]], '2026-05-05'), 1); assert.equal(splitsOf([['F', 'd', 1, 2], ['F', 'd', 1, 2]]).get('F').length, 1); assert.throws(() => splitsOf([['F', 'd', 0, 2]]), /numbers/);
  const f = openStock(store, market, 'F'); near(f.daily[N - 31].close / wave(N - 31, 0), 20); near(f.daily[N - 30].close / wave(N - 30, 0), 20);
  const m = market.measures('F', S[N - 31]); near(m.price, 2 * 20 * wave(N - 31, 0)); assert.ok(m.volatility < 0.05, 'the split is no movement'); near(m.marketCap, 1e6 * m.price); near(market.measures('F', S[N - 29]).marketCap, 2e6 * 20 * wave(N - 29, 0));
});
test('measure: facts come from the list day or before, never from later', () => {
  assert.equal(market.measures('A', S[N - 45]).sector, null, 'the details are from the day after'); assert.equal(market.measures('A', S[N - 44]).sector, '73'); assert.equal(market.measures('V', GONE).asOf, null); assert.ok(market.snapshot(S[N - 12]).stocks.some((x) => x.symbol === 'V'), 'a company that later disappeared is still in the old list');
  assert.throws(() => market.measures('A', S[5]), /not enough/);
});
test('measure: a price at a minute is a real trade within five minutes, or missing', () => {
  const e = at(S[N - 25]), n = (t) => result(openStock(store, market, t), market, e, { dollarVol: 2e7 }); assert.equal(n('F').entry.late, 0); assert.equal(n('A').entry.late, 2); assert.equal(n('G').entry, null); assert.equal(n('G').horizons[1].outcome.status, 'no-price-within-5-minutes'); assert.equal(openStock(store, market, 'G').priceAt(S[3], 575), null);
  const gone = result(openStock(store, market, 'V'), market, at(S[N - 12]), { dollarVol: 2e7 }); assert.equal(gone.horizons[1].outcome.status, 'ok'); assert.equal(gone.horizons[5].outcome.status, 'stopped-trading'); assert.equal(gone.horizons[20].due, false); assert.equal(result(openStock(store, market, 'V'), market, at(S[N - 5]), {}).horizons[1].outcome.status, 'not-traded-that-day');
});
test('measure: the outcome, U and costs are what a hand calculation gives', () => {
  const i = N - 25, r = result(openStock(store, market, 'F'), market, at(S[i]), { dollarVol: 2e7 }).horizons[5], p = 20 * wave(i, 0), c = 20 * wave(i + 5, 0); near(r.outcome.closing.log, Math.log(c / p));
  const past = []; for (let j = i - 257; j + 5 < i; j++) past.push(Math.log(wave(j + 5, 0) / wave(j, 0))); const med = (a) => { const s = [...a].sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }, m = med(past); assert.equal(past.length, 252); near(r.outcome.U, 1.4826 * med(past.map((x) => Math.abs(x - m))));
  near(r.trades.long.costPct, 0.3); assert.match(r.trades.long.costSource, /estimated/); assert.match(r.trades.short.label, /not verified/);
});
test('measure: controls come from the same list, sector and scale, and never from the picks', () => {
  const d = S[N - 25], x = `${d.slice(5, 7)}${d.slice(8)}`, finds = readFinds([`${d},vo,F,${x}080000`, `${d},vo,F,${x}101500`, `${d},vo,G,${x}081500`].join('\n')); assert.equal(finds.length, 2); assert.equal(finds[0].seen, 2); assert.equal(finds[0].entry.minute, 575);
  assert.deepEqual(wantDetails(finds, market).map(([t]) => t).sort(), T.filter((t) => t !== 'BIG').sort()); const m = match(finds, market), c = m[0].match.controls.map((k) => k.symbol).sort(); assert.equal(m[0].match.status, 'ok'); assert.ok(c.every((t) => ['A', 'B', 'C', 'D', 'V'].includes(t)) && c.length >= 3, c.join());
  const w = wantMinutes(m, market); assert.ok(w.every(([, a, b]) => a === S[Math.max(0, N - 25 - 273)] && b === S[N - 5])); assert.throws(() => readFinds('x,vo,F,1'), /cannot be read/); assert.equal(polygonName('JPM/PL'), 'JPMpL'); assert.equal(polygonName('BRK.B'), 'BRK.B');
});
test('measure: features use only bars that had ended by the moment of the find', () => {
  const s = openStock(store, market, 'F'), d = S[N - 25], f = (min) => features(s, market, { day: d, min }); near(f(575).relativeVolume, 5 / 30); near(f(575).volumeNow, 1); near(f(600).relativeVolume, 1); near(f(480).relativeVolume, 1); assert.equal(f(480).premarketVolume, 0); near(f(575).sixMonths, wave(N - 25, 0) / wave(N - 25 - 126, 0) - 1);
  const b = s.days.get(d), before = f(575), keep = b.map((y) => ({ ...y })); b.forEach((y) => { if (y.m >= 575) { y.c *= 9; y.v *= 9; } }); assert.deepEqual(f(575), before, 'later bars change nothing'); b.forEach((y, k) => Object.assign(y, keep[k])); assert.equal(f(575).earningsGrowth, null);
});
test('measure: earnings count from the day after they were filed, and the fourth quarter is worked out', () => {
  const q = (start, end, val, filed) => ({ start, end, val, filed }), F = [q('2024-01-01', '2024-12-31', 2, '2025-02-20'), q('2024-01-01', '2024-09-30', 1.5, '2024-11-01'), q('2025-01-01', '2025-12-31', 4, '2026-02-20'), q('2025-01-01', '2025-09-30', 3, '2025-11-01'), q('2025-07-01', '2025-09-30', 0.5, '2025-11-01')];
  assert.equal(grew(F, '2026-02-20'), null); assert.equal(grew(F, '2026-02-21'), 1); assert.equal(grew(F.map((x) => (x.val === 4 ? { ...x, val: 3.4 } : x)), '2026-03-01'), 0); assert.equal(grew([], '2026-03-01'), null); assert.equal(grew(F, '2028-01-01'), null);
});
test('measure: entry at half-day closes and after hours follows the evaluation rules', () => { assert.equal(closeMinute('2026-11-27'), 780); assert.equal(entryFor(secondsAt('2026-11-27', 800)).session, '2026-11-30'); });
test('measure: the whole path ends in the engine, unchanged, and unfinished holds are left out by date', async () => {
  const { measure, rowsFor, shopping, summary } = await import('../tools/prices/results.mjs'), { evaluate } = await import('../core/evaluation/verdict.mjs');
  const x = (i) => `${S[i]},vo,F,${S[i].slice(5, 7)}${S[i].slice(8)}080000`, m = match(readFinds([x(N - 25), x(N - 12), x(N - 3)].join('\n')), market), done = new Map([...shopping(m)].map(([t, k]) => [t, measure(t, k, { store, market, eps: null })])), g = rowsFor(m, (t) => done.get(t), market);
  assert.equal(g.length, 20); const vo = (h) => g.find((q) => q.screener === 'volume-surges' && q.horizon === h).rows; assert.deepEqual([1, 5, 10, 20].map((h) => vo(h).length), [3, 2, 2, 1]);
  const s = summary(g, evaluate(g)).find((q) => q.screener === 'volume-surges' && q.horizon === 5); assert.equal(s.finds, 2); assert.equal(s.long.key, 'insufficient'); assert.ok(s.long.why.includes('few-finds')); assert.equal(s.exactMinute, 2); assert.equal(s.missing, 0); assert.equal(summary(g, evaluate(g)).find((q) => q.screener === 'trend-leaders').missing, null);
});
test('measure: a split during the hold changes neither the entry, the stop, the target nor the result', () => {
  const i = N - 32, r = result(openStock(store, market, 'F'), market, at(S[i]), { dollarVol: 2e7 }), h = r.horizons[5], p = close('F', i); near(r.entry.price, p); assert.ok(p > 35, 'the price seen that day, not half of it');
  near(h.outcome.closing.ret, wave(i + 5, 0) / wave(i, 0) - 1); near(h.trades.long.target, p * Math.exp(1.5 * h.outcome.U)); near(h.trades.long.stop, p * Math.exp(-h.outcome.U)); assert.ok(h.outcome.excursion.longMae > -0.15, 'the split itself is no fall');
  const s = openStock(store, market, 'F'), d = S[i]; s.days.get(d).unshift({ t: 0, m: 500, o: 1, h: 1, l: 1, c: 1, v: 700 / 0.5 }); near(features(s, market, { day: d, min: 560 }).premarketVolume, 700);
});
test('measure: a missing price is never a loss, and is named and counted apart', async () => {
  const { measure, rowsFor, shopping, summary } = await import('../tools/prices/results.mjs'), { evaluate } = await import('../core/evaluation/verdict.mjs');
  store.write('parts/OTCX/000', { next: null, ...pack([]) }); store.write('minutes/OTCX', { t: 'OTCX', parts: ['000'] }); const d = S[N - 13], x = (t) => `${d},vo,${t},${d.slice(5, 7)}${d.slice(8)}080000`;
  const m = match(readFinds(['F', 'G', 'V', 'OTCX', 'A'].map(x).join('\n')), market), done = new Map([...shopping(m)].map(([t, k]) => [t, measure(t, k, { store, market, eps: null })])), g = rowsFor(m, (t) => done.get(t), market), q = summary(g, evaluate(g)).find((z) => z.screener === 'volume-surges' && z.horizon === 5);
  assert.deepEqual(q.why, { 'no-price-within-5-minutes': 1, 'stopped-trading': 1, 'not-on-an-exchange': 1 }); near(q.missing, 0.6); assert.equal(q.finds, 5); assert.equal(q.long.tradeR.n, 2, 'only real prices make a trade'); assert.equal(q.exactMinute, 2); assert.equal(q.fewMinutesLate, 1);
});
test('measure: the four words, win rate, expectancy and drawdown', async () => {
  const { label, money } = await import('../tools/prices/results.mjs'), t = (day, r) => ({ day, t: { status: 'ok', r, net: r / 100 } }), l = (key, missing = 0, finds = 200) => label({ finds, missing, key });
  assert.deepEqual([l('preliminary'), l('none'), l('unfavorable'), l('insufficient'), l('preliminary', 0.11), l('insufficient', null, 0)], ['Promising', 'No demonstrated advantage', 'No demonstrated advantage', 'Insufficient data', 'Not testable with current coverage', 'Insufficient data']);
  const m = money([t('b', -1), t('a', 1), t('a', 0), t('c', -1), t('d', 1.5), { day: 'd', t: undefined }]); assert.equal(m.trades, 5); near(m.winRate, 0.4); near(m.expectancyR, 0.1); near(m.averageReturn, 0.001); near(m.drawdownR, 2); assert.equal(m.worstR, -1); assert.equal(money([]).winRate, null);
});
