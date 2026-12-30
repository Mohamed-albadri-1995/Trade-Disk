import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { secondsAt } from '../core/evaluation/time.mjs';
import { jobs, sessionsBetween } from '../tools/prices/collect.mjs';
import { readFinds } from '../tools/prices/finds.mjs';
import { ask, unasked } from '../tools/prices/industries.mjs';
import { EVENTS, openMarket, splitFactor, splitsOf } from '../tools/prices/market.mjs';
import { features, openStock, result } from '../tools/prices/measure.mjs';
import { match, named, wantDetails, wantMinutes, wantPayouts } from '../tools/prices/plan.mjs';
import { companies } from '../tools/prices/results.mjs';
import { again, openStore, pack } from '../tools/prices/store.mjs';

// A made-up market in which names and shares change. `level` is what one share of the first day is worth all the way;
// `raw` is the price as traded, written down stock by stock, so every expected number below can be worked out by hand.
const dir = mkdtempSync(join(tmpdir(), 'names-')), S = sessionsBetween('2025-09-15', '2026-12-23'), N = S.length, d = (k) => S[N - k], wave = (i, k) => Math.exp(0.02 * Math.sin(i * 1.7 + k) + 0.013 * Math.cos(i * 0.9 + 2 * k)), level = (i, k) => 20 * wave(i, k); after(() => rmSync(dir, { recursive: true }));
const NEW = N - 40, CO = N - 30, GONE = N - 100, RE = N - 35, PAY = N - 20, DOUBLE = N - 18, LAST = N - 15, FIRST = N - 12, before = (k, x) => level(k - 1, x);     // before: the last price before session k
const cut = (k, x, value) => 1 - value / before(k, x);       // what is left of the price after a payout of `value`
const kid = (i) => 8 * wave(i, 9), buy = (i) => (i < DOUBLE ? 30 : 15) * wave(i, 11) * (i < PAY ? 1 : 0.9), late = (i) => 12 * wave(i, 12);
const raw = {
  A: (i) => level(i, 1), B: (i) => level(i, 2), C: (i) => level(i, 3), D: (i) => level(i, 4),
  OLD: (i) => (i < NEW ? level(i, 0) / 2 : null), NOW: (i) => (i < NEW ? null : level(i, 0)),                                                        // renamed on the day of a 2:1 reverse split
  SH: (i) => (i < CO ? 10 + 0.01 * (i % 2) : null), CO: (i) => (i < CO ? null : 11 * wave(i, 5) ** 3),                                              // a cash shell that became a company
  RE: (i) => (i < GONE ? 3 * wave(i, 6) : i < RE ? null : 50 * wave(i, 7)),                                                                          // a name that went to another share
  PC: (i) => (i < PAY ? level(i, 8) : level(i, 8) * cut(PAY, 8, 4) / (i < DOUBLE ? 1 : 2)),                                                          // $4 in cash, and two days later a 1:2 split
  PS: (i) => (i < PAY ? level(i, 10) : level(i, 10) * cut(PAY, 10, 0.5 * kid(PAY))), KID: (i) => (i < PAY ? null : kid(i)),                          // half a KID for every PS
  BUY: buy, LATE: (i) => (i < FIRST ? null : late(i)),
  E1: (i) => (i <= LAST ? level(i, 13) : null), E2: (i) => (i <= LAST ? level(i, 14) : null), E3: (i) => (i <= LAST ? level(i, 15) : null), E4: (i) => (i <= LAST ? level(i, 16) : null),
};
const store = openStore(dir), T = Object.keys(raw), SPLITS = [['OLD', S[NEW], 2, 1], ['PC', S[DOUBLE], 1, 2], ['BUY', S[DOUBLE], 1, 2], ['PS', S[PAY], 1000, 1250]], sic = (t) => (['SH', 'CO'].includes(t) ? '6770' : '7372');
S.forEach((day, i) => { const l = T.filter((t) => raw[t](i) != null), c = l.map((t) => raw[t](i)); store.write(`days/${day}`, { d: day, T: l, o: c, h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), c, v: l.map(() => 1e6) }); if (i > N - 60) store.write(`lists/${day}`, { d: day, stocks: l.map((t) => [t, 'CS', 'XNAS', t === 'LATE' ? 'c3' : 'list']) }); });
store.write('splits/x', SPLITS); store.write('payouts/x', []);
const bars = (t) => S.flatMap((day, i) => (raw[t](i) == null ? [] : [570, 571, 575, 576, 600].map((m) => { const c = raw[t](i); return { t: secondsAt(day, m) * 1000, o: c, h: c * 1.001, l: c * 0.999, c, v: 1000 }; })));
for (const t of T) { store.write(`parts/${t}/000`, { next: null, ...pack(bars(t)) }); store.write(`minutes/${t}`, { t, from: S[0], to: S.at(-1), parts: ['000'] }); }
// one record of the company behind each name, from its first day on the lists (NOW's own came three days after the change of name; LATE has none)
for (const t of T) { const k = t === 'NOW' ? NEW + 3 : S.findIndex((_, i) => i >= N - 60 && raw[t](i) != null); if (t !== 'LATE') store.write(`details/${t}`, { t, d: S[k], sic: sic(t), shares: 1e6, cik: t === 'OLD' ? 'c1' : t === 'NOW' ? 'c2' : null }); }
const facts = {
  names: [['OLD', S[NEW], 'NOW', 'N']], shells: [['SH', S[CO], 'CO']], reused: [['RE', S[RE], 'another company']], notSplits: [['PS', S[PAY], 'the part that was split off']],
  payouts: [{ t: 'PC', day: S[PAY], cash: 4, shares: [], source: 'news' }, { t: 'PS', day: S[PAY], cash: 0, shares: [['KID', 0.5]], source: 'news' }, { t: 'BUY', day: S[N - 13], cash: 1.5, shares: [], source: 'news' }],
  ends: [{ t: 'E1', last: S[LAST], cash: 25, shares: [], source: 'terms' }, { t: 'E2', last: S[LAST], cash: 5, shares: [['BUY', 0.8]], from: S[LAST + 1], source: 'terms' }, { t: 'E3', last: S[LAST], cash: 0, shares: [['LATE', 2]], from: S[FIRST], source: 'terms' }],
};
const market = openMarket(store, S, facts), at = (i, minute = 575) => ({ session: S[i], minute, earliest: secondsAt(S[i], minute) }), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), `${a} ${b}`), go = (t, i, m = market) => result(openStock(store, m, t, i), m, at(i), { dollarVol: 2e7 }), spread = (t, i, h) => go(t, i).horizons[h].holds.long;
const med = (a) => { const s = [...a].sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }, ruler = (past) => 1.4826 * med(past.map((x) => Math.abs(x - med(past)))), moves = (i, h, f) => { const out = []; for (let j = i - 252 - h; j + h < i; j++) if (j >= 0) out.push(f(j)); return out; };

test('names: a new name is the same share, its past goes on, and a split on that very day under the old name counts', () => {
  const i = NEW + 5, s = openStock(store, market, 'NOW', i); assert.equal(market.share('OLD', NEW - 3), market.share('NOW', i), 'one and the same share'); assert.equal(s.share.name(NEW - 1), 'OLD'); assert.equal(s.share.name(NEW), 'NOW'); near(s.daily[NEW - 1].close, level(NEW - 1, 0));
  const r = go('NOW', i).horizons[5]; near(r.outcome.closing.ret, level(i + 5, 0) / level(i, 0) - 1); near(r.outcome.U, ruler(moves(i, 5, (j) => Math.log(level(j + 5, 0) / level(j, 0))))); assert.equal(go('NOW', i, openMarket(store, S, {})).horizons[5].outcome.status, 'baseline-insufficient', 'without the fact it would be a stock without a past');
  // bought under the old name, sold under the new one: two old shares became one
  const h = go('OLD', NEW - 3).horizons[5]; near(h.outcome.closing.ret, level(NEW + 2, 0) / level(NEW - 3, 0) - 1); near(h.holds.long.gross, h.outcome.closing.ret); assert.equal(h.holds.long.exit, 'time');
});
test('names: the market list calls a share by its name on the entry day, with the facts known under the older name', () => {
  const l = market.snapshot(S[NEW - 1]).stocks, x = l.find((q) => q.symbol === 'NOW'); assert.equal(x.name, 'OLD'); assert.ok(!l.some((q) => q.symbol === 'OLD')); near(x.price, level(NEW - 1, 0) / 2); assert.equal(x.sector, '73'); near(x.marketCap, 1e6 * x.price); near(x.dollarVol, x.price * 1e6 * (Array.from({ length: 20 }, (_, k) => level(NEW - 20 + k, 0)).reduce((a, y) => a + y, 0) / 20 / level(NEW - 1, 0)));
  const y = market.measures('NOW', S[NEW]); near(y.price, level(NEW, 0)); near(y.marketCap, 0.5e6 * y.price); assert.ok(y.volatility < 0.05, 'neither the new name nor the split is a movement'); assert.equal(market.company(market.share('NOW', NEW), S[NEW + 2]).t, 'OLD', 'a record from after that day is not used'); assert.equal(market.company(market.share('NOW', NEW), S[NEW + 3]).t, 'NOW', 'the newest record known that day'); near(market.measures('NOW', S[NEW + 3]).marketCap, 1e6 * level(NEW + 3, 0));
});
test('names: a stock seen under its old and its new name is one find, and is no similar stock of itself', () => {
  const day = S[NEW], x = `${day.slice(5, 7)}${day.slice(8)}`, f = named(readFinds([`${day},vo,OLD,${x}080000`, `${day},vo,NOW,${x}081500`, `${day},vo,A,${x}081500`].join('\n')), market); assert.deepEqual(f.map((q) => [q.symbol, q.seen]), [['NOW', 2], ['A', 1]]); assert.equal(f[0].discovered, secondsAt(day, 480));
  const m = match(f, market); assert.ok([...m[1].match.controls, ...(m[1].other?.controls || [])].every((c) => !['OLD', 'NOW'].includes(c.symbol))); assert.equal(m[0].match.background.name, 'OLD');
});
test('names: what to collect names every name the share had in that time, and the record that is already there', () => {
  const day = S[NEW + 2], x = `${day.slice(5, 7)}${day.slice(8)}`, f = named(readFinds(`${day},vo,NOW,${x}080000`), market), w = wantMinutes(match(f, market), market), of = (t) => w.find((q) => q[0] === t); assert.deepEqual(of('OLD'), ['OLD', S[Math.max(0, NEW + 2 - 273)], S[NEW - 1]]); assert.deepEqual(of('NOW'), ['NOW', S[NEW], S[NEW + 22]]);
  const facts = (t, i) => wantDetails(named(readFinds(`${S[i]},vo,${t},${S[i].slice(5, 7)}${S[i].slice(8)}080000`), market), market).filter((q) => ['OLD', 'NOW', 'LATE'].includes(q[0])); assert.deepEqual(facts('NOW', NEW + 2), [['OLD', S[N - 60]]]); assert.deepEqual(facts('OLD', NEW - 2), [['OLD', S[N - 60]]]); assert.deepEqual(facts('NOW', NEW + 6), [['NOW', S[NEW + 3]]]);
  assert.deepEqual(facts('LATE', FIRST + 2).find((q) => q[0] === 'LATE'), ['LATE', S[FIRST + 1]], 'no record yet: the list day it is needed for');
});
test('names: the earnings are those of the company on record the day before, or else of the one on that day’s list', () => {
  const who = companies(store, market); assert.equal(who('NOW', NEW), 'c1'); assert.equal(who('NOW', NEW + 3), 'c1', 'its new record is of that very day, not of the day before'); assert.equal(who('NOW', NEW + 4), 'c2'); assert.equal(who('LATE', FIRST + 2), 'c3', 'no record'); assert.equal(who('A', NEW), 'list', 'a record without a number');
});
test('names: a cash shell’s quiet past never belongs to the company it became, but who held it holds the company', () => {
  const i = CO + 4; assert.equal(go('CO', i).horizons[1].outcome.status, 'baseline-insufficient'); assert.equal(openStock(store, market, 'CO', i).daily[CO - 1].close, null); near(go('SH', CO - 2).horizons[5].holds.long.gross, raw.CO(CO + 3) / raw.SH(CO - 2) - 1); assert.ok(!market.snapshot(S[CO - 1]).stocks.some((x) => ['SH', 'CO'].includes(x.symbol)), 'that morning its facts are neither’s'); assert.ok(market.snapshot(S[CO - 2]).stocks.some((x) => x.symbol === 'SH'));
});
test('names: a name that went to another share brings no past with it', () => {
  const s = openStock(store, market, 'RE', RE + 3), old = openStock(store, market, 'RE', GONE - 5); assert.equal(s.daily[GONE - 1].close, null); near(s.daily[RE].close, raw.RE(RE)); near(old.daily[GONE - 1].close, raw.RE(GONE - 1)); assert.equal(old.daily[RE].close, null); assert.notEqual(market.share('RE', RE), market.share('RE', RE - 1)); assert.equal(go('RE', GONE - 3).horizons[5].outcome.status, 'stopped-trading');
});
test('splits: the same line twice is one split, two different ones on one day are two, and a false one is none', () => {
  const l = [['X', '2026-05-01', 3000, 1], ['X', '2026-05-01', 1, 3000], ['Y', '2026-05-01', 2, 1], ['Y', '2026-05-01', 2, 1], ['Z', '2026-05-01', 1000, 1061]], s = splitsOf(l, { notSplits: [['Z', '2026-05-01', 'a part was split off']], splits: [['Z', '2026-06-01', 4, 2, 'news'], ['Y', '2026-05-01', 2, 1, 'news']] }), f = (t, d) => splitFactor(s.get(t), d);
  near(f('X', '2026-04-30'), 1); near(f('Y', '2026-04-30'), 2); near(f('Z', '2026-04-30'), 2); assert.equal(f('Y', '2026-05-01'), 1, 'a split counts for the days before it only');
});
test('payouts: cash is in hand and never put back into the stock, across a later split too', () => {
  const i = PAY - 2, p = raw.PC(i), h = go('PC', i).horizons; near(spread('PC', i, 5).gross, (2 * raw.PC(i + 5) + 4) / p - 1); near(h[1].holds.long.gross, raw.PC(i + 1) / p - 1); near(h[5].outcome.closing.ret, (2 * raw.PC(i + 5) + 4) / p - 1); near(h[5].holds.short.gross, 1 - (2 * raw.PC(i + 5) + 4) / p);
  const way = [raw.PC(i + 1), raw.PC(i + 2) + 4, raw.PC(i + 3) + 4, 2 * raw.PC(i + 4) + 4, 2 * raw.PC(i + 5) + 4]; assert.ok(h[5].outcome.excursion.longMae > -0.12, 'the payout is no fall'); near(h[5].outcome.excursion.longMfe, Math.max(1.001 * p, 1.001 * way[0], ...[2, 3].map((k) => 1.001 * raw.PC(i + k) + 4), ...[4, 5].map((k) => 2.002 * raw.PC(i + k) + 4)) / p - 1);
  near(go('PC', PAY).horizons[1].holds.long.gross, raw.PC(PAY + 1) / raw.PC(PAY) - 1); near(spread('PC', PAY, 5).gross, 2 * raw.PC(PAY + 5) / raw.PC(PAY) - 1);      // bought on the day itself: too late for the payout
});
test('payouts: in the past a payout is no movement, and the share count stays', () => {
  const i = N - 10, keep = cut(PAY, 8, 4); near(go('PC', i).horizons[5].outcome.U, ruler(moves(i, 5, (j) => Math.log(level(j + 5, 8) / level(j, 8))))); const x = market.measures('PC', S[PAY]); assert.ok(x.volatility < 0.05); near(x.price, level(PAY, 8) * keep); near(x.marketCap, 1e6 * x.price); near(market.measures('PC', S[DOUBLE]).marketCap, 2e6 * raw.PC(DOUBLE));
  const s = openStock(store, market, 'PC', i); near(s.days.get(S[PAY - 1])[0].v, 2000); near(s.days.get(S[DOUBLE])[0].v, 1000); near(features(s, market, { day: S[PAY - 1], min: 575 }).relativeVolume, 2 / 5);
});
test('payouts: a part that was split off is counted at its first price, and what Polygon calls a split there is none', () => {
  const i = PAY - 3, p = raw.PS(i), got = 0.5 * kid(PAY); assert.equal(market.share('PS', i).splits.length, 0); near(spread('PS', i, 5).gross, (raw.PS(i + 5) + got) / p - 1); near(market.measures('PS', S[PAY]).marketCap, 1e6 * raw.PS(PAY)); const wrong = openMarket(store, S, { ...facts, notSplits: [], payouts: facts.payouts.filter((x) => x.t !== 'PS') }); near(go('PS', i, wrong).horizons[5].holds.long.gross, 1.25 * raw.PS(i + 5) / p - 1);
});
test('payouts: the list of cash payouts counts from 5% of the price on, once, in dollars, and only if the opening price shows it', () => {
  // A and B fall by a tenth on that morning; the box is the same market with these payouts in its lists
  const box = openStore(mkdtempSync(join(dir, 'paid-'))), k = N - 25, fall = { A: 0.9, B: 0.94, OLD: 0.8, NOW: 0.8 }, m = {}; S.forEach((day, i) => { const x = store.read(`days/${day}`), f = (t) => (t in fall && (t === 'OLD' || t === 'NOW' ? i >= NEW : i >= k) ? fall[t] : 1); box.write(`days/${day}`, { ...x, ...Object.fromEntries(['o', 'h', 'l', 'c'].map((c) => [c, x[c].map((p, j) => p * f(x.T[j]))])) }); }); box.write('splits/x', SPLITS);
  const p = (t, i) => m.now.bar(t, i).c, with_ = (lists, events = facts) => { for (const [n, l] of Object.entries(lists)) box.write(`payouts/${n}`, l); m.now = openMarket(box, S, events); return m.now; }, A = before(k, 1), B = before(k, 2), got = (t, i = k - 1) => m.now.share(t, i).got(S[i], S[N - 1]);
  assert.throws(() => openMarket(box, S, facts), /lists of payouts are missing/);
  // two lines of one day add up (4% and 6%), the same line twice is one, 4% alone is an ordinary dividend, crowns are no dollars, and C never fell
  with_({ a: [['A', S[k], 0.04 * A, 'USD', 'CD', 4], ['A', S[k], 0.06 * A, 'USD', 'SC', 0], ['A', S[k], 0.06 * A, 'USD', 'SC', 0], ['B', S[k], 0.04 * B, 'USD', 'CD', 4], ['D', S[k], 0.3 * before(k, 4), 'NOK', 'CD', 1]], b: [['A', S[k], 0.06 * A, 'USD', 'SC', 0], ['C', S[k], 0.3 * before(k, 3), 'USD', 'SC', 0], ['NOBODY', S[k], 5, 'USD', 'SC', 0]] });
  near(got('A'), 0.1 * A); near(m.now.share('A', k).keep(S[k - 1]), 0.9); near(m.now.share('A', k).keep(S[k]), 1); for (const t of ['B', 'C', 'D']) assert.equal(got(t), 0, t); assert.deepEqual(m.now.doubtful.map((x) => [x[0], x[1]]), [['C', S[k]]], 'a large one that the price does not show is told');
  // the same payout in the facts: once, and as the facts say
  with_({}, { ...facts, payouts: [...facts.payouts, { t: 'A', day: S[k], cash: 2.5, shares: [], source: 'news' }] }); near(got('A'), 2.5);
  // on the day of a new name (and of a split) nobody can say per which share: it needs a fact. Without the split it counts, under the old name or the new one
  const pays = (t) => ({ a: [[t, S[NEW], 0.2 * p('OLD', NEW - 1), 'USD', 'SC', 0]], b: [] }); for (const t of ['OLD', 'NOW']) { with_(pays(t)); assert.equal(got('NOW', NEW), 0); assert.equal(got('OLD', NEW - 1), 0); assert.deepEqual(m.now.doubtful.map((x) => x[0]), [t]); }
  box.write('splits/x', []); const half = (t) => S.slice(NEW).forEach((day) => { const x = store.read(`days/${day}`), j = x.T.indexOf('NOW'); for (const c of ['o', 'h', 'l', 'c']) x[c][j] *= t; box.write(`days/${day}`, x); }); half(0.4); for (const t of ['OLD', 'NOW']) { with_(pays(t)); near(got('OLD', NEW - 1), 0.2 * p('OLD', NEW - 1)); assert.equal(m.now.doubtful.length, 0); assert.equal(m.now.share('NOW', NEW), m.now.share('OLD', NEW - 1)); }
  // a name that went to another share that very morning
  with_({ a: [['RE', S[RE], 3, 'USD', 'SC', 0]], b: [] }); assert.equal(got('RE', RE), 0);
});
test('payouts: the lists follow each other without a gap, one for each month', () => {
  const l = wantPayouts(S); assert.deepEqual(l[0], [S[1], '2025-09-30']); assert.deepEqual(l[1], ['2025-10-01', '2025-10-31']); assert.deepEqual(l.at(-1), ['2026-12-01', '2026-12-23']); assert.equal(l.length, 16); for (let i = 1; i < l.length; i++) assert.equal(new Date(Date.parse(l[i][0]) - 864e5).toISOString().slice(0, 10), l[i - 1][1]);
  const box = openStore(mkdtempSync(join(dir, 'lists-'))); assert.deepEqual(jobs({ payouts: l }, box, '2025-10-31'), [{ kind: 'payouts', from: S[1], to: '2025-09-30' }, { kind: 'payouts', from: '2025-10-01', to: '2025-10-31' }]); box.write('payouts/2025-09-30', []); assert.equal(jobs({ payouts: l }, box, S.at(-1)).length, 15);
});
test('ends: bought for cash, for shares, or for shares that trade later; strong or not stays unknown', () => {
  const i = LAST - 2, of = (t, h) => go(t, i).horizons[h], j = i + 5; assert.equal(of('E1', 1).outcome.status, 'ok'); for (const t of ['E1', 'E2', 'E3', 'E4']) assert.equal(of(t, 5).outcome.status, 'stopped-trading'); near(of('E1', 5).holds.long.gross, 25 / raw.E1(i) - 1); assert.equal(of('E1', 5).holds.long.exit, 'proceeds'); assert.equal(of('E1', 5).holds.long.proceedsSource, 'terms'); near(of('E1', 5).holds.short.gross, 1 - 25 / raw.E1(i));
  // five in cash and 0.8 BUY, held from the first day after the end: BUY paid 1.5 on the way
  assert.ok(N - 13 > LAST && N - 13 <= j); near(of('E2', 5).holds.long.gross, (5 + 0.8 * (raw.BUY(j) + 1.5)) / raw.E2(i) - 1);
  assert.ok(j < N && j >= FIRST); near(of('E3', 5).holds.long.gross, 2 * raw.LATE(j) / raw.E3(i) - 1); const early = openMarket(store, S, { ...facts, ends: [{ t: 'E3', last: S[LAST], cash: 0, shares: [['LATE', 2]], from: S[FIRST], source: 'terms' }] }); near(result(openStock(store, early, 'E3', LAST - 4), early, at(LAST - 4), { dollarVol: 2e7 }).horizons[5].holds.long.gross, 2 * raw.LATE(FIRST) / raw.E3(LAST - 4) - 1);      // the hold ends before the new share trades: its first price
  assert.equal(of('E4', 5).holds.long.status, 'unresolved', 'nobody knows what became of it'); near(of('E4', 5).holds.long.worst, -1 - of('E4', 5).holds.long.costPct / 100);
});
test('ends: without a known end, what was already in hand is not lost', () => {
  const m = openMarket(store, S, { ...facts, payouts: [...facts.payouts, { t: 'E4', day: S[LAST], cash: 6, shares: [], source: 'news' }] }), h = go('E4', LAST - 2, m).horizons[5].holds.long; assert.equal(h.status, 'unresolved'); near(h.worst, 6 / raw.E4(LAST - 2) - 1 - h.costPct / 100);
});
test('facts that do not fit the prices are refused, and those of an unknown market are left out', () => {
  const bad = (x, why) => assert.throws(() => openMarket(store, S, { ...facts, ...x }), why), pay = (x) => ({ payouts: [{ t: 'PC', day: S[PAY], cash: 4, shares: [], source: 'news', ...x }] }), end = (x) => ({ ends: [{ t: 'E1', last: S[LAST], cash: 25, shares: [], source: 'terms', ...x }] });
  bad({ names: [['OLD', S[NEW + 1], 'NOW', 'N']] }, /already had a price the day before/); bad({ names: [['OLD', S[NEW - 1], 'NOW', 'N']] }, /no price of the new name/); bad({ names: [['A', S[NEW], 'NOW', 'N']] }, /still has a price/); bad({ reused: [['RE', S[RE - 1], 'x']] }, /has this name now/); bad(pay({ cash: 40 }), /below the price/); bad(pay({ source: '' }), /needs a source/); bad(pay({ shares: [['NONE', 1]] }), /no price of NONE/);
  bad(end({ source: '' }), /needs a source/); bad(end({ last: S[LAST - 1] }), /price after its end/); bad(end({ last: S[LAST + 1] }), /no price on its last day/); bad(end({ shares: [['BUY', 1]] }), /first day of the shares/); bad(pay({ t: 'NOW', day: S[NEW - 5] }), /no price just before the payout/);
  assert.equal(openMarket(store, S, { names: [['XX', S[NEW], 'YY', 'N']], reused: [['ZZ', S[RE], 'x']], payouts: [{ t: 'XX', day: S[PAY], cash: 1, source: 's' }], ends: [{ t: 'XX', last: S[LAST], cash: 1, source: 's' }] }).share('A', 0).parts.length, 1);
});
test('facts: every line of the real list is complete, dated on a trading day, and holds no price', () => {
  const day = (x) => assert.ok(S.includes(x), `${x} is no trading day`), once = new Set(); assert.deepEqual(Object.keys(EVENTS), ['about', 'names', 'shells', 'reused', 'notSplits', 'splits', 'payouts', 'ends']);
  for (const [a, x, b, proof] of EVENTS.names) { day(x); assert.ok(a && b && a !== b && /^[CLFSN]+$/.test(proof), a); assert.ok(!once.has(`${a}|${x}`)); once.add(`${a}|${x}`); } for (const [a, x, b] of EVENTS.shells) { day(x); assert.ok(a && b && a !== b); } for (const [t, x, why] of [...EVENTS.reused, ...EVENTS.notSplits]) { day(x); assert.ok(t && why.length > 5); }
  for (const p of EVENTS.payouts) { day(p.day); assert.ok(p.cash >= 0 && (p.cash > 0 || p.shares.length) && p.shares.every(([r, n]) => r && n > 0) && /^https:\/\//.test(p.source), p.t); } for (const e of EVENTS.ends) { day(e.last); if (e.shares.length) { day(e.from); assert.ok(e.from > e.last, e.t); } assert.ok(e.cash >= 0 && (e.cash > 0 || e.shares.length) && /^https:\/\//.test(e.source), e.t); }
});
test('collecting: what is needed of another time goes into a second file, and both are read as one', () => {
  const box = openStore(mkdtempSync(join(dir, 'more-'))), one = (t, from, to, part, file) => { box.write(`parts/${file || t}/000`, { next: null, ...pack(part) }); box.write(`minutes/${file || t}`, { t, from, to, parts: ['000'], ...(file ? { file } : {}) }); }, b = bars('A'), cutAt = S[N - 200], k = b.findIndex((x) => x.t >= secondsAt(cutAt, 0) * 1000);
  one('A', cutAt, S[N - 20], b.slice(k).filter((x) => x.t < secondsAt(S[N - 19], 0) * 1000)); const want = { minutes: [['A', S[10], S[N - 1]], ['B', S[10], S[N - 1]]], details: [['A', S[N - 50]], ['B', S[N - 50]]] }; box.write('details/A', { t: 'A', d: S[N - 40], sic: '7372', shares: 1e6 });
  const l = jobs(want, box, S[N - 1]); assert.deepEqual(l, [{ kind: 'details', t: 'A', d: S[N - 50], file: again('A', S[N - 50]) }, { kind: 'details', t: 'B', d: S[N - 50] }, { kind: 'minutes', t: 'A', from: S[10], to: new Date(Date.parse(cutAt) - 864e5).toISOString().slice(0, 10), file: again('A', S[10]) }, { kind: 'minutes', t: 'A', from: l[3].from, to: S[N - 1], file: again('A', l[3].from) }, { kind: 'minutes', t: 'B', from: S[10], to: S[N - 1] }]); assert.ok(l[3].from > S[N - 20] && l[3].from <= S[N - 19]); assert.match(l[2].file, /^[A-Z0-9_a-f]{1,40}$/, 'a name the storage service accepts');
  S.forEach((day) => box.write(`days/${day}`, store.read(`days/${day}`))); box.write('splits/x', []); box.write('payouts/x', []); assert.throws(() => openStock(box, openMarket(box, S, {}), 'A', N - 30), /collected from/);
  one('A', l[2].from, l[2].to, b.filter((x) => x.t >= secondsAt(S[10], 0) * 1000 && x.t < secondsAt(cutAt, 0) * 1000), l[2].file); one('A', l[3].from, l[3].to, b.filter((x) => x.t >= secondsAt(S[N - 19], 0) * 1000), l[3].file); box.write(`details/${l[0].file}`, { t: 'A', d: S[N - 50], sic: '7372', shares: 1e6 }); assert.deepEqual(jobs(want, box, S[N - 1]).map((x) => x.t), ['B', 'B']);
  const m = openMarket(box, S, {}), s = openStock(box, m, 'A', N - 21); assert.deepEqual(s.days.get(S[N - 201]), openStock(store, market, 'A').days.get(S[N - 201])); assert.equal(s.days.get(S[N - 1]).length, 5); assert.equal(m.company(m.share('A', N - 45), S[N - 45]).d, S[N - 50]); assert.equal(m.company(m.share('A', N - 45), S[N - 30]).d, S[N - 40]);
});
test('industries: where Polygon has none the SEC is asked, once for each company, and Polygon\'s own always stays', async () => {
  const k = N - 4, rec = (t, x) => store.write(`details/${again(t, S[k])}`, { t, d: S[k], type: 'ADRC', sic: null, shares: 1e6, cik: `c-${t}`, ...x }), of = (t) => openMarket(store, S, facts).measures(t, S[N - 2]).sector, asked = [], sleep = async () => {};
  const sec = (codes) => async (url, o) => { asked.push(url); assert.equal(o.headers['user-agent'], 'price-research/1.0'); const c = codes[url.match(/CIK(.*)\.json$/)[1]]; return typeof c === 'number' ? new Response('no', { status: c }) : new Response(JSON.stringify({ sic: c, name: 'x' })); };
  rec('A'); rec('B', { type: 'ETF' }); rec('C'); rec('D', { cik: null }); rec('E1'); assert.equal(of('A'), null); assert.deepEqual(unasked(store), ['c-A', 'c-C', 'c-E1'], 'no fund, and nobody without a number');
  await assert.rejects(ask(store, { day: '2026-12-30', sleep, fetch: sec({ 'c-A': '7372', 'c-C': 403 }) }), /SEC said 403 \(c-C\)/); assert.equal(asked.length, 2, 'a refusal is not asked again'); assert.deepEqual(unasked(store), ['c-C', 'c-E1'], 'what was answered is kept'); assert.equal(of('A'), '73');
  let turn = 0; const slow = sec({ 'c-C': 404, 'c-E1': '' }); assert.deepEqual(await ask(store, { day: '2026-12-30', sleep, fetch: async (...a) => { if (turn++ < 2) throw new Error('no line'); return slow(...a); } }), [['c-C', null], ['c-E1', null]]); assert.deepEqual(store.list('industries'), ['2026-12-30', '2026-12-30_2']); assert.deepEqual(unasked(store), []); assert.equal(of('C'), null, 'unknown stays unknown'); assert.equal(asked.length, 4);
  assert.deepEqual(await ask(store, { day: '2026-12-31', sleep, fetch: sec({}) }), []); assert.equal(store.list('industries').length, 2, 'nothing to ask, nothing written');
  rec('A', { sic: '2834' }); assert.equal(of('A'), '28', 'its own code stays'); rec('A'); await assert.rejects(ask(openStore(mkdtempSync(join(dir, 'odd-'))), { day: 'x', sleep, fetch: sec({}) }).then(() => { throw new Error('nothing to ask'); }), /nothing to ask/);
  const odd = openStore(mkdtempSync(join(dir, 'odd-'))); odd.write('details/Q', { t: 'Q', d: S[k], type: 'CS', sic: null, cik: 'c-Q' }); await assert.rejects(ask(odd, { day: 'x', sleep, fetch: sec({ 'c-Q': 'mining' }) }), /looks like 2834/); assert.deepEqual(odd.list('industries'), []);
});
