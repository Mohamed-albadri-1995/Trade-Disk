import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { closeMinute } from '../core/calendar.mjs';
import { entryFor, secondsAt } from '../core/evaluation/time.mjs';
import { sessionsBetween } from '../tools/prices/collect.mjs';
import { grew } from '../tools/prices/earnings.mjs';
import { FEED_LATE, readFinds } from '../tools/prices/finds.mjs';
import { openMarket, polygonName, splitFactor, splitsOf } from '../tools/prices/market.mjs';
import { features, openStock, result } from '../tools/prices/measure.mjs';
import { firstAsked, rulerCheck, rulerOf } from '../tools/prices/ruler.mjs';
import { match, wantDetails, wantMinutes } from '../tools/prices/plan.mjs';
import { openStore, pack } from '../tools/prices/store.mjs';

// a small made-up market: 12 stocks of two sectors, one 2-for-1 split, one company that disappears
const dir = mkdtempSync(join(tmpdir(), 'market-')), store = openStore(dir), S = sessionsBetween('2025-09-15', '2026-12-23'), N = S.length, SPLIT = S[N - 30], MERGE = S[N - 24], GONE = S[N - 10]; after(() => rmSync(dir, { recursive: true }));
const T = ['F', 'G', 'A', 'B', 'C', 'D', 'E', 'X', 'Y', 'Z', 'V', 'BIG'], wave = (i, k) => Math.exp(0.02 * Math.sin(i * 1.7 + k) + 0.013 * Math.cos(i * 0.9 + 2 * k)), close = (t, i) => (t === 'BIG' ? 400 : 20) * wave(i, T.indexOf(t)) * (t === 'F' && S[i] < SPLIT ? 2 : 1) / (t === 'BIG' && S[i] < MERGE ? 10 : 1);
const lives = (t, i) => t !== 'V' || S[i] < GONE;
S.forEach((d, i) => { const l = T.filter((t) => lives(t, i)), c = l.map((t) => close(t, i)); store.write(`days/${d}`, { d, T: l, o: c, h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), c, v: l.map((t) => (t === 'F' && d < SPLIT ? 5e5 : 1e6)) }); if (i > N - 45) store.write(`lists/${d}`, { d, stocks: l.map((t) => [t, 'CS']) }); });
store.write('payouts/x', []); store.write('splits/x', [['F', SPLIT, 1, 2], ['F', SPLIT, 1, 2], ['BIG', MERGE, 10, 1]]); T.forEach((t) => store.write(`details/${t}`, { t, d: S[N - 44], sic: ['X', 'Y', 'Z'].includes(t) ? '2834' : t === 'E' ? null : '7372', shares: 1e6 }));
// minutes: 09:30 to 09:59; stock G never trades at 09:35 to 09:41, stock A only from 09:37
const bars = (t) => S.flatMap((d, i) => (lives(t, i) ? Array.from({ length: 30 }, (_, k) => k).filter((k) => !(t === 'G' && k >= 5 && k <= 11) && !(t === 'A' && k >= 5 && k < 7)).map((k) => { const c = close(t, i); return { t: secondsAt(d, 570 + k) * 1000, o: c, h: c * 1.001, l: c * 0.999, c, v: t === 'F' && d < SPLIT ? 500 : 1000 }; }) : []));
for (const t of T) { store.write(`parts/${t}/000`, { next: null, ...pack(bars(t)) }); store.write(`minutes/${t}`, { t, parts: ['000'] }); }
const market = openMarket(store, S, {}), at = (day, minute = 575) => ({ session: day, minute, earliest: secondsAt(day, minute) }), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);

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
  near(r.holds.long.costPct, 0.3); assert.match(r.holds.long.costSource, /estimated/); assert.match(r.holds.short.label, /not verified/); near(r.holds.long.net, c / p - 1 - 0.003); near(r.holds.short.net, 1 - c / p - 0.003); assert.equal(r.holds.long.held.length, 6);
  // the highest and the lowest point: the entry day from the entry minute on, then every later day whole. The day files say 1% higher and lower, but no minute shows it
  const later = [1, 2, 3, 4, 5].map((k) => 20 * wave(i + k, 0)), hi = 1.001 * Math.max(p, ...later), lo = 0.999 * Math.min(p, ...later), up = Math.log(hi / p), down = Math.log(p / lo), x = r.outcome.excursion; near(x.highU, up / r.outcome.U); near(x.lowU, -down / r.outcome.U); near(x.above, up / (up + down));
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
test('measure: what a screener looks for is measured at the minute of its own prices, 15 minutes before the Radar shows the find; the entry comes after', async () => {
  const { measure, shopping } = await import('../tools/prices/results.mjs'), d = S[N - 25], l = shopping(match(readFinds(`${d},vo,F,${d.slice(5, 7)}${d.slice(8)}095000`), market)).get('F'), [[k, f]] = [...l], x = measure('F', l, { store, market, eps: null })[k], s = openStock(store, market, 'F'), then = (min) => features(s, market, { day: d, min });
  assert.equal(FEED_LATE, 15); assert.deepEqual(x.features, then(575)); near(x.features.relativeVolume, 5 / 30); near(then(590).relativeVolume, 20 / 30); assert.ok(f.entry.minute >= 590, `bought at ${f.entry.minute}`);
});
test('measure: earnings count from the day after they were filed, and the fourth quarter is worked out', () => {
  const q = (start, end, val, filed) => ({ start, end, val, filed }), F = [q('2024-01-01', '2024-12-31', 2, '2025-02-20'), q('2024-01-01', '2024-09-30', 1.5, '2024-11-01'), q('2025-01-01', '2025-12-31', 4, '2026-02-20'), q('2025-01-01', '2025-09-30', 3, '2025-11-01'), q('2025-07-01', '2025-09-30', 0.5, '2025-11-01')];
  assert.equal(grew(F, '2026-02-20'), null); assert.equal(grew(F, '2026-02-21'), 1); assert.equal(grew(F.map((x) => (x.val === 4 ? { ...x, val: 3.4 } : x)), '2026-03-01'), 0); assert.equal(grew([], '2026-03-01'), null); assert.equal(grew(F, '2028-01-01'), null);
});
test('measure: entry at half-day closes and after hours follows the evaluation rules', () => { assert.equal(closeMinute('2026-11-27'), 780); assert.equal(entryFor(secondsAt('2026-11-27', 800)).session, '2026-11-30'); });
test('measure: the whole path ends in the engine, unchanged, and unfinished holds are left out by date', async () => {
  const { measure, rowsFor, shopping, summary } = await import('../tools/prices/results.mjs'), { evaluate } = await import('../core/evaluation/verdict.mjs');
  const x = (i) => `${S[i]},vo,F,${S[i].slice(5, 7)}${S[i].slice(8)}080000`, m = match(readFinds([x(N - 25), x(N - 12), x(N - 3)].join('\n')), market), done = new Map([...shopping(m)].map(([t, k]) => [t, measure(t, k, { store, market, eps: null })])), g = rowsFor(m, (t) => done.get(t), market);
  assert.equal(g.length, 20); { const d = rowsFor(m, (t) => done.get(t), market, 'intraday'); assert.equal(d.length, 25); assert.ok(d.every((q) => q.track === 'intraday')); assert.equal(evaluate([...g, ...d]).questions, 90); } const vo = (h) => g.find((q) => q.screener === 'volume-surges' && q.horizon === h).rows; assert.deepEqual([1, 5, 10, 20].map((h) => vo(h).length), [3, 2, 2, 1]);
  const s = summary(g, evaluate(g)).find((q) => q.screener === 'volume-surges' && q.horizon === 5); assert.equal(s.finds, 2); assert.equal(s.long.key, 'insufficient'); assert.ok(s.long.why.includes('few-finds')); assert.equal(s.exactMinute, 2); assert.equal(s.missing, 0); assert.equal(summary(g, evaluate(g)).find((q) => q.screener === 'trend-leaders').missing, null);
});
test('measure: a split during the hold changes neither the entry, the highest and lowest point, nor the result', () => {
  const i = N - 32, r = result(openStock(store, market, 'F'), market, at(S[i]), { dollarVol: 2e7 }), h = r.horizons[5], p = close('F', i); near(r.entry.price, p); assert.ok(p > 35, 'the price seen that day, not half of it');
  near(h.outcome.closing.ret, wave(i + 5, 0) / wave(i, 0) - 1); near(h.holds.long.gross, wave(i + 5, 0) / wave(i, 0) - 1); near(h.holds.long.price, 2 * close('F', i + 5)); const later = [1, 2, 3, 4, 5].map((k) => wave(i + k, 0) / wave(i, 0)); near(h.outcome.excursion.longMfe, 1.001 * Math.max(1, ...later) - 1); near(h.outcome.excursion.longMae, 0.999 * Math.min(1, ...later) - 1); assert.ok(h.outcome.excursion.longMae > -0.15, 'the split itself is no fall');
  const s = openStock(store, market, 'F'), d = S[i]; s.days.get(d).unshift({ t: 0, m: 500, o: 1, h: 1, l: 1, c: 1, v: 700 / 0.5 }); near(features(s, market, { day: d, min: 560 }).premarketVolume, 700);
});
test('measure: a missing price is never a loss, and is named and counted apart; a stock that is not on a US exchange is not judged', async () => {
  const { measure, rowsFor, shopping, summary } = await import('../tools/prices/results.mjs'), { evaluate } = await import('../core/evaluation/verdict.mjs');
  store.write('parts/OTCX/000', { next: null, ...pack([]) }); store.write('minutes/OTCX', { t: 'OTCX', parts: ['000'] }); const market = openMarket(store, S, {}), d = S[N - 13], x = (t) => `${d},vo,${t},${d.slice(5, 7)}${d.slice(8)}080000`;
  const m = match(readFinds(['F', 'G', 'V', 'OTCX', 'A'].map(x).join('\n')), market), done = new Map([...shopping(m)].map(([t, k]) => [t, measure(t, k, { store, market, eps: null })])), g = rowsFor(m, (t) => done.get(t), market), q = summary(g, evaluate(g)).find((z) => z.screener === 'volume-surges' && z.horizon === 5);
  assert.deepEqual(q.why, { 'no-price-within-5-minutes': 1, 'stopped-trading': 1 }); near(q.missing, 0.5); assert.deepEqual([q.finds, q.outside], [4, 1]); assert.ok(g.filter((z) => z.screener === 'volume-surges').every((z) => z.outside.length === 1 && z.outside[0] === `OTCX|${d}` && z.rows.every((r) => r.symbol !== 'OTCX')), 'no find, no zero, nothing missing: only named'); assert.equal(q.money.finds.completed.holds, 2, 'only real prices give a result'); assert.equal(q.money.finds.unresolved, 1, 'the one that left has no known end, and is counted as such'); assert.equal(q.exactMinute, 2); assert.equal(q.fewMinutesLate, 1);
});
test('measure: the four words, win rate, average and drawdown', async () => {
  const { label, money } = await import('../tools/prices/results.mjs'), t = (day, net) => ({ day, t: { status: 'ok', net } }), l = (key, missing = 0, finds = 200) => label({ finds, missing, key });
  assert.deepEqual([l('preliminary'), l('none'), l('unfavorable'), l('insufficient'), l('preliminary', 0.11), l('insufficient', null, 0), label({ finds: 200, missing: 0.01, key: 'preliminary', money: { unresolved: 1, lost: { average: -0.1 } } }), label({ finds: 200, missing: 0.01, key: 'preliminary', money: { unresolved: 1, lost: { average: 0.1 } } }), label({ finds: 200, missing: 0.01, key: 'preliminary', money: { unresolved: 1, lost: null } })], ['Promising', 'No demonstrated advantage', 'No demonstrated advantage', 'Insufficient data', 'Not testable with current coverage', 'Insufficient data', 'Insufficient data', 'Promising', 'Insufficient data']);
  const m = money([t('b', -0.1), t('a', 0.1), t('a', 0), t('c', -0.1), t('d', 0.15), { day: 'd', t: undefined }]), c = m.completed; assert.equal(c.holds, 5); near(c.winRate, 0.4); near(c.average, 0.01); near(c.drawdown, 0.2); assert.equal(c.worst, -0.1); assert.deepEqual(m.lost, c, 'nothing unresolved: the three cases agree'); assert.equal(money([]).completed.winRate, null);
});
test('measure: across a split, the profit is what the changed number of shares really gave', () => {
  // counted by hand from the prices as traded: $10,000 bought, shares × 2 (or ÷ 10) on the split day, all sold at the close
  for (const [t, i, h, ratio] of [['F', N - 32, 5, 2], ['BIG', N - 26, 5, 1 / 10], ['F', N - 25, 5, 1]]) {
    const r = result(openStock(store, market, t), market, at(S[i]), { dollarVol: 2e7 }).horizons[h], bought = 10000 / close(t, i), profit = bought * ratio * close(t, i + h) - 10000; near(r.outcome.closing.ret, profit / 10000);
    for (const [side, d] of [['long', 1], ['short', -1]]) { const x = r.holds[side]; near(x.gross, d * profit / 10000); near(x.net, x.gross - x.costPct / 100); assert.equal(x.exit, 'time'); assert.equal(x.held.length, h + 1); }
  }
});
test('measure: a stock that left the exchange stays in the sum: known cash, or unresolved', async () => {
  const { money, unresolvedIn } = await import('../tools/prices/results.mjs'), i = N - 12, s = openStock(store, market, 'V'), e = at(S[i]), go = (hold = 5) => result(s, market, e, { dollarVol: 2e7 }).horizons[hold], p = close('V', i), flat = s.daily.map((d) => ({ ...d })), end = (cash, source = 'merger terms') => { const m = openMarket(store, S, { ends: [{ t: 'V', last: S[N - 11], cash, shares: [], source }] }), x = openStock(store, m, 'V'); x.daily[i + 1] = { ...x.daily[i + 1], o: p, h: p, l: p, close: p }; return result(x, m, e, { dollarVol: 2e7 }).horizons[5]; };
  s.daily[i + 1] = { ...s.daily[i + 1], o: p, h: p, l: p, close: p }; const u = go(); assert.equal(u.outcome.status, 'stopped-trading'); assert.equal(u.holds.long.status, 'unresolved'); assert.equal(u.holds.long.lastDay, S[N - 11]); near(u.holds.long.atLast, -u.holds.long.costPct / 100); near(u.holds.long.worst, -1 - u.holds.long.costPct / 100); assert.equal(u.holds.short.worst, null); near(u.holds.short.atLast, -u.holds.short.costPct / 100);
  const paid = end(p * 1.3).holds; assert.equal(paid.long.exit, 'proceeds'); assert.equal(paid.long.proceedsSource, 'merger terms'); near(paid.long.gross, 0.3); near(paid.long.net, 0.3 - paid.long.costPct / 100); near(paid.short.gross, -0.3); assert.equal(end(p * 1.3).outcome.status, 'stopped-trading', 'strong or not is not known: there is no price on that day'); assert.throws(() => end(5, ''), /needs a source/, 'cash without a source is not known'); near(end(0, 'court').holds.long.gross, -1);
  s.daily[i + 1] = { ...s.daily[i + 1], o: p, h: p, l: p * 0.5, close: p }; assert.equal(go().holds.long.status, 'unresolved', 'a deep fall on the way is no exit: nobody chose a stop'); assert.equal(go(1).holds.long.status, 'ok', 'a hold that ended before it left has its end'); s.daily.splice(0, s.daily.length, ...flat);
  const ok1 = { day: 'a', t: { status: 'ok', net: 0.02, exit: 'time' } }, m = money([ok1, { day: 'b', t: u.holds.long }]), w = u.holds.long.worst, z = u.holds.long.atLast; assert.equal(m.unresolved, 1);
  assert.deepEqual([m.completed.holds, m.completed.winRate, m.completed.average, m.completed.worst, m.completed.drawdown], [1, 1, 0.02, 0.02, 0]); assert.equal(m.lost.holds, 2); near(m.lost.winRate, 0.5); near(m.lost.worst, w); near(m.lost.drawdown, -w); near(m.lost.average, (0.02 + w) / 2);
  near(m.atLastPrice.winRate, 0.5); near(m.atLastPrice.worst, z); near(m.atLastPrice.drawdown, -z); near(m.atLastPrice.average, (0.02 + z) / 2); const short = money([ok1, { day: 'b', t: u.holds.short }]); assert.equal(short.lost, null); assert.equal(short.unresolved, 1); assert.equal(money([{ day: 'b', t: u.holds.long }]).completed.holds, 0);
  assert.deepEqual(unresolvedIn([{ rows: [{ symbol: 'F', holds: {}, controls: [{ symbol: 'V', hold: u.holds.long }] }] }]), [{ symbol: 'V', lastDay: S[N - 11], find: 0, control: 1 }]);
});
test('measure: both files must show a price: no over-the-counter days, and no trade that nobody else saw', () => {
  const i = N - 25, q = (k) => 20 * wave(k, 0), odd = (x) => ({ ...market, bar: (t, k) => (t === 'F' && k in x ? x[k] && { ...market.bar(t, k), ...x[k] } : market.bar(t, k)) }), hold = (m, h) => result(openStock(store, m, 'F'), m, at(S[i]), { dollarVol: 2e7 }).horizons[h];
  const s = openStock(store, odd({ [i + 1]: { l: q(i + 1) * 0.5, h: q(i + 1) * 1.5 }, [i + 2]: { c: q(i + 2) * 1.2, h: q(i + 2) * 1.3 } }), 'F'); near(s.daily[i + 1].l, q(i + 1) * 0.999); near(s.daily[i + 1].h, q(i + 1) * 1.001); near(s.daily[i + 2].h, q(i + 2) * 1.2); near(s.daily[i + 2].l, q(i + 2) * 0.999);
  const plain = hold(market, 1).outcome, same = hold(odd({ [i + 1]: { l: q(i + 1) * 0.5, h: q(i + 1) * 1.5 } }), 1).outcome; assert.deepEqual(same, plain, 'a price in the day file alone changes nothing');
  // the closing auction is a real price, also on the entry day itself: it belongs to the way
  near(hold(odd({ [i]: { c: q(i) * 1.2, h: q(i) * 1.2 } }), 1).outcome.excursion.longMfe, 0.2); near(hold(odd({ [i]: { c: q(i) * 0.7, l: q(i) * 0.7 } }), 1).outcome.excursion.longMae, -0.3);
  // minutes on a day that is not in the day file are trades over the counter
  const o = openStock(store, odd({ [i - 3]: null, [i]: null }), 'F'); assert.equal(o.priceAt(S[i - 3], 575), null); assert.equal(o.days.get(S[i - 3]).length, 0); near(o.priceAt(S[i - 2], 575), q(i - 2)); assert.equal(hold(odd({ [i]: null }), 5).outcome.status, 'not-traded-that-day');
});
test('measure: one quiet day in a hold is not a disappearance', () => {
  const s = openStock(store, market, 'F'), i = N - 25; s.daily[i + 2] = { day: S[i + 2], close: null }; const h = result(s, market, at(S[i]), { dollarVol: 2e7 }).horizons[5]; assert.equal(h.outcome.status, 'no-trade-on-a-held-day'); assert.equal(h.holds.long.status, 'ok', 'its end is known');
});
test('measure: the commands themselves, from stored prices to the page', async () => {
  const { execFileSync } = await import('node:child_process'), { existsSync, readFileSync, statSync } = await import('node:fs'), { gunzipSync } = await import('node:zlib'), go = (...a) => execFileSync(process.execPath, [new URL('../tools/prices/results.mjs', import.meta.url).pathname, dir, ...a], { encoding: 'utf8' });
  const x = (i, t = 'F') => `${S[i]},vo,${t},${S[i].slice(5, 7)}${S[i].slice(8)}080000`; store.write('matched', match(readFinds([x(N - 25), x(N - 12), x(N - 3), x(N - 25, 'G')].join('\n')), market)); store.write('want', { days: S, lists: S.slice(N - 44), minutes: [['F', S[0], S[N - 1]]] }); store.write('payouts/x', [['F', S[N - 20], 9, 'USD', 'SC', 0], ['BIG', S[N - 20], 90, 'USD', 'SC', 0]]);
  go('measure', '0/2'); go('measure', '1/2'); assert.throws(() => go('report'), /first check U/); assert.throws(() => go('ruler'), /not checked yet/); go('ruler', '0/2'); go('ruler', '1/2'); assert.match(go('ruler'), /intraday\|60 +minute 575 .*too-few/); const seen = go('checks').trim().split('\n').map((l) => JSON.parse(l)); assert.ok(!store.has('report') && !existsSync(join(dir, 'report.html')), 'the checks leave no report behind'); go('report'); const page = join(dir, 'report.html'); assert.equal(statSync(page).mode & 0o777, 0o600); const v = JSON.parse(gunzipSync(Buffer.from(readFileSync(page, 'utf8').match(/id="data">([^<]*)</)[1], 'base64')));
  assert.equal(v.demo, false); assert.equal(Object.keys(v.cards).length, 9); const c = v.cards[5].find((q) => q.key === 'volume-surges'); assert.equal(c.name, 'Volume Surges'); assert.equal(c.compared, 2); assert.deepEqual(c.left.map((l) => [l.s, l.why]).sort(), [['F', 'unfinished'], ['G', 'no-price-within-5-minutes']]);
  const m = v.cards[15].find((q) => q.key === 'volume-surges'); assert.deepEqual(m.left.map((l) => l.why).sort(), ['baseline-no-movement', 'baseline-no-movement', 'baseline-no-movement', 'no-price-within-5-minutes'], 'a price that never moves within a day has no ruler'); assert.ok(m.left.every((l) => l.e === 575)); assert.ok(existsSync(join(dir, 'report.json.gz'))); { const last = seen.pop(), told = store.read('report'); assert.deepEqual(last, { unresolved: told.unresolved, doubtful: told.doubtful }); assert.equal(seen.length, told.rows.length); const v5 = seen.find((q) => q.screener === 'volume-surges' && q.horizon === 5), r5 = told.rows.find((q) => q.screener === 'volume-surges' && q.horizon === 5); assert.deepEqual([v5.finds, v5.answered, v5.compared, v5.why], [3, 2, r5.matched, { 'no-price-within-5-minutes': 1 }]);
    assert.ok(seen.every((q) => Object.keys(q).every((k) => ['screener', 'horizon', 'finds', 'outside', 'answered', 'why', 'exactMinute', 'fewMinutesLate', 'compared', 'similar', 'days', 'periods', 'bought', 'unresolved'].includes(k))), 'counts only: no move, no side, no label'); }
  assert.deepEqual(store.read('report').doubtful.map((q) => q.slice(0, 3)), [['F', S[N - 20], 9]], 'a large payout that no price shows is told, for the stocks that are used'); store.write('want', { days: S, lists: S.slice(N - 44), details: [['NEW', S[0]]] }); assert.throws(() => go('report'), /not collected yet/);
  const plan = new URL('../tools/prices/plan.mjs', import.meta.url).pathname, csv = join(dir, 'finds.csv'), next = () => execFileSync(process.execPath, [plan, dir, csv, 'minutes'], { encoding: 'utf8', stdio: 'pipe' }); writeFileSync(csv, x(N - 25)); store.write('want', { days: S, lists: S.slice(N - 44), payouts: [[S[1], 'x']], details: [], minutes: [] }); assert.match(next(), /volume-surges 1 finds/); store.write('details/ZZ', { t: 'ZZ', d: S[N - 26], type: 'CS', sic: null, cik: 'c-ZZ' }); assert.throws(next, /1 companies have no industry yet and the SEC was not asked/); store.write('industries/x', { asked: 'x', codes: [['c-ZZ', null]] }); assert.match(next(), /volume-surges 1 finds/);
});
test('measure: after the close there is no price for a minute, on a half day or in the last minutes', () => {
  const half = '2026-11-27', full = '2026-11-24', b = (d, m) => ({ t: secondsAt(d, m) * 1000, o: m, h: m, l: m, c: m, v: 1 }); store.write('parts/HD/000', { next: null, ...pack([b(full, 779), b(full, 840), b(full, 957), b(full, 961), b(half, 778), b(half, 781), b(half, 840)]) }); store.write('minutes/HD', { t: 'HD', parts: ['000'] });
  for (const d of [half, full]) { const x = store.read(`days/${d}`); store.write(`days/${d}`, { ...x, T: [...x.T, 'HD'], ...Object.fromEntries(['o', 'h', 'l', 'c', 'v'].map((k) => [k, [...x[k], 800]])) }); }
  const s = openStock(store, openMarket(store, S, {}), 'HD'); assert.equal(s.priceAt(full, 840), 840); assert.equal(s.priceAt(half, 840), null); assert.equal(s.priceAt(half, 778), 778); assert.equal(s.priceAt(half, 779), null); assert.equal(s.priceAt(full, 957), 957); assert.equal(s.priceAt(full, 958), null);
});
test('ruler: U is checked for every holding time, from the time before the first list and nothing after it', () => {
  const end = N - 40, until = S[end], s = openStock(store, market, 'F', 273), a = rulerOf(s, market, until), later = openStock(store, market, 'F', 273); assert.equal(a['swing|1|575'].moves, Math.ceil((end - 1 - 228) / 10)); assert.ok(a['swing|5|575'].up + a['swing|5|575'].down >= 0 && a['swing|20|575'].moves < a['swing|5|575'].moves);
  S.forEach((d, i) => { if (d < until) return; later.daily[i] = { day: d, close: 999, o: 999, h: 999, l: 999 }; later.days.get(d).forEach((b) => { b.o = b.c = b.h = b.l = 999; }); }); assert.deepEqual(rulerOf(later, market, until), a, 'later prices change nothing');
});
test('ruler: only days are asked for which the files hold enough past; a stock that is really young still counts as without U', () => {
  const end = N - 40, until = S[end], first = openStock(store, market, 'F', 273), late = openStock(store, market, 'F', N - 1), young = openStock(store, market, 'F', 273), none = (x) => Object.entries(x).reduce((a, [k, q]) => a + (k.startsWith('swing') ? q.noU : 0), 0);
  assert.deepEqual([first.from, late.from], [0, N - 274], 'the files begin 273 sessions before the first use'); assert.deepEqual([firstAsked(0, 'intraday', 15), firstAsked(0, 'swing', 5), firstAsked(7, 'swing', 20)], [108, 232, 254]);
  const a = rulerOf(first, market, until), b = rulerOf(late, market, until); assert.deepEqual([none(a), none(b)], [0, 0], 'a stock that always trades has a U on every day asked'); assert.equal(a['intraday|15|575'].moves, Math.ceil((end - 108) / 10)); assert.equal(b['intraday|15|575'].moves, Math.ceil((end - (N - 274) - 108) / 10));
  S.slice(0, 200).forEach((d, i) => { young.daily[i] = { day: d, close: null }; young.days.set(d, []); }); const y = rulerOf(young, market, until); assert.ok(y['swing|1|575'].moves === a['swing|1|575'].moves && none(y) === Object.entries(y).reduce((n, [k, q]) => n + (k.startsWith('swing') ? q.moves : 0), 0), 'listed on day 200: too little past, and that is said');
});
test('ruler: a holding time passes only with enough moves, few without U, and neither too many nor too few strong moves, at both minutes', () => {
  const list = (n, x) => Array.from({ length: n }, () => ({ 'swing|5|575': { moves: 10, noU: 0, up: 1, down: 1, far: 1, short: 0 }, 'swing|5|720': { moves: 10, noU: 0, up: 1, down: 1, far: 1, short: 0, ...x } })), why = (n, x) => rulerCheck(list(n, x))['swing|5'].at[1].why; assert.equal(rulerCheck(list(100))['swing|5'].ok, true); assert.equal(why(99), 'too-few'); assert.equal(why(100, { moves: 4 }), 'too-few'); assert.equal(why(100, { noU: 2 }), 'no-u'); assert.equal(why(100, { up: 2 }), 'too-short'); assert.equal(why(200, { up: 0, down: 0.9 }), 'too-long'); assert.equal(rulerCheck(list(100, { up: 2 }))['swing|5'].ok, false); assert.equal(rulerCheck(list(100))['intraday|60'].ok, false, 'never shown is not passed');
});
