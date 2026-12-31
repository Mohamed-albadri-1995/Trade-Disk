// The History tab: each stock a screener found, from the moment it was found until the end of
// that day or some market days later. The server side (api/registers.mjs) and how one find is
// read and drawn (ui-radar/src/findview.js). No network, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as registers from '../api/registers.mjs';
import { sessionsFrom } from '../core/calendar.mjs';
import { signalOutcome } from '../core/research.mjs';
import { minuteOf } from '../core/outcomes.mjs';
import { _resetStorage } from '../core/storage.mjs';
import { CANDLES, FOLLOW, NAME, USUAL, clock, foundLabel, foundText, join, longDay, money, newYork, noChart, onScale, pct, read, shapes, sorted, source } from '../ui-radar/src/findview.js';
import { fakeDb } from './helpers.mjs';

const at = (day, min, zone = '-05:00') => Date.parse(`${day}T00:00:00${zone}`) / 1000 + min * 60;
const bar = (day, min, o, h, l, c, v = 100) => ({ t: at(day, min), o, h, l, c, v });
// Yahoo, answering from lists: { T: { short: [bar…], daily: [bar…] } }; notes what it was asked
const yahoo = (data) => { const asked = []; return { asked, chart: async (t, q) => { asked.push([t, q]); if (!data[t]) throw new Error('404'); return { bars: (q.interval === '1d' ? data[t].daily || [] : data[t].short || []).map((b) => ({ ...b })) }; } }; };
const later = new Date('2026-12-31T12:00:00Z');
const label = (day, ticker, close, bars = null) => ({ day, ticker, close, bars }), times = (c) => c.bars.map((b) => clock(newYork(b[0]).min));

test('market days from a day on: holidays and weekends are skipped, a day the market was closed has none', () => {
  assert.deepEqual(sessionsFrom('2026-12-24', 1), ['2026-12-24', '2026-12-28']);
  assert.deepEqual(sessionsFrom('2026-11-11', 0), ['2026-11-11']);
  assert.equal(sessionsFrom('2026-11-11', 20).at(-1), '2026-12-10', 'Thanksgiving is not a market day');
  assert.deepEqual(sessionsFrom('2026-12-25', 5), []); assert.deepEqual(sessionsFrom('2026-12-26', 5), []);
});

test('a day’s stocks come with the second they were found and what became of each', async () => {
  const db = fakeDb({
    radar_register: [{ screener: 's', day: '2026-11-11', ticker: 'AAA', first_seen: '2026-11-11T15:55:10Z', card: { n: 'A Co' } }, { screener: 's', day: '2026-11-11', ticker: 'BBB', first_seen: '2026-11-11T14:00:00Z', card: {} }],
    radar_signal_outcome: [{ screener: 's', day: '2026-11-11', ticker: 'AAA', o: { e: 3.5, m: 660, d: { r: 4, up: 5, dn: -1 }, h: { d1: { r: 1, up: 6, dn: -2 }, d5: { r: -3, up: 6, dn: -7 } } } },
      { screener: 'other', day: '2026-11-11', ticker: 'BBB', o: { e: 9, m: 600, d: { r: 1, up: 1, dn: 0 } } }, { screener: 's', day: '2026-11-11', ticker: 'BBB', o: { none: 'no price' } }] });
  const [b, a] = await registers.day(db, 's', '2026-11-11');
  assert.deepEqual(a, { ticker: 'AAA', firstSeenMin: 85, at: at('2026-11-11', 655) + 10, name: 'A Co', e: 3.5, m: 660, r: { 0: [4, 5, -1], 1: [1, 6, -2], 5: [-3, 6, -7] }, firstSeen: '10:55' });
  assert.deepEqual([b.ticker, b.firstSeen, b.e, b.r], ['BBB', '09:00', undefined, undefined], 'no price stays no price, and another screener’s result is not borrowed');
});

test('until the end of the day: the candles Radar saved, nobody else is asked', async () => {
  const D = '2026-11-11', db = fakeDb({ radar_snapshot_label: [label(D, 'AAA', 3.7, [bar(D, 570, 3, 4, 3, 3.5), { t: 1, o: null, h: 1, l: 1, c: 1 }, bar(D, 955, 3.5, 3.6, 3, 3.6), bar(D, 960, 3.7, 3.7, 3.7, 3.7, 0)])] });
  const y = yahoo({ BBB: { short: [bar(D, 565, 1, 1, 1, 1), bar(D, 570, 2, 3, 2, 2.5), bar(D, 960, 9, 9, 9, 9)] } });
  const r = await registers.charts(db, { day: D, follow: 0, tickers: 'aaa,BBB,CCC,<x>' }, { now: later, chart: y.chart });
  assert.deepEqual([r.days, r.left, r.every], [[D], 0, 5]);
  assert.deepEqual(r.charts.AAA, { every: 5, by: 'Radar', bars: [[at(D, 570), 3, 4, 3, 3.5, 100], [at(D, 955), 3.5, 3.7, 3, 3.7, 100]] }, 'the official closing price ends the last candle, it is no candle of its own');
  assert.deepEqual(r.charts.BBB, { every: 5, by: 'Yahoo', bars: [[at(D, 570), 2, 3, 2, 2.5, 100]] }, 'not saved by Radar: Yahoo, in market hours only');
  assert.deepEqual(r.charts.CCC, { every: 5, bars: [], failed: true }, 'one stock without an answer does not stop the others');
  assert.deepEqual(y.asked.map((q) => q[0]).sort(), ['BBB', 'CCC']); assert.deepEqual(Object.keys(r.charts).sort(), ['AAA', 'BBB', 'CCC']);
});

test('a stock found before the open: its candles begin before the open', async () => {
  const D = '2026-12-29', saved = [bar(D, 570, 3, 4, 3, 3.5), bar(D, 955, 3.5, 3.6, 3, 3.6)], db = fakeDb({ radar_snapshot_label: [label(D, 'PRE', 3.6, saved), label(D, 'SPL', 3.6, saved), label(D, 'OFF', 3.6, saved)] });
  const day = (k) => [bar('2026-12-28', 550, 7, 7, 7, 7, 0), bar(D, 200, 8, 8, 8, 8, 0), bar(D, 480, 2 * k, 3 * k, 2 * k, 3 * k, 0), bar(D, 570, 3 * k, 4 * k, 3 * k, 3.5 * k), bar(D, 955, 3.5 * k, 3.6 * k, 3 * k, 3.6 * k), bar(D, 1000, 9, 9, 9, 9, 0)];
  const y = yahoo({ PRE: { short: day(1) }, SPL: { short: day(10) } }), go = (early) => registers.charts(db, { day: D, follow: 0, tickers: 'PRE,SPL,OFF', early }, { now: later, chart: y.chart });
  const { charts } = await go('PRE,SPL,OFF');
  assert.deepEqual(times(charts.PRE), ['08:00', '09:30', '15:55'], 'from 04:00 of that day on; nothing of the day before, nothing after the close'); assert.equal(y.asked[0][1].early, true);
  assert.deepEqual(charts.SPL.bars, charts.PRE.bars, 'split since: the candles before the open are put on the scale of that day as well');
  assert.deepEqual([times(charts.OFF), charts.OFF.failed, charts.OFF.by], [['09:30', '15:55'], undefined, 'Radar'], 'without an answer the saved candles are still there');
  assert.deepEqual(times((await go('')).charts.PRE), ['09:30', '15:55']); assert.equal(y.asked.length, 3, 'only for those that need it');
});

test('1-minute candles: from Yahoo for four weeks, ending on the official closing price', async () => {
  registers._forget();
  const D = '2026-12-29', short = [bar(D, 480, 2, 2, 2, 2, 0), bar(D, 570, 3, 4, 3, 3.5), bar(D, 571, 3.5, 3.6, 3.4, 3.6), bar(D, 959, 3, 3.1, 3, 3.1)], y = yahoo({ ONE: { short }, TWO: { short } });
  const go = (iso, tickers = 'ONE') => registers.charts(fakeDb({ radar_snapshot_label: [label(D, 'ONE', 3.2, [bar(D, 570, 9, 9, 9, 9)])] }), { day: D, follow: 0, tickers, fine: '1' }, { now: new Date(iso), chart: y.chart, ask: () => assert.fail('Polygon is not asked'), key: () => assert.fail('no key needed') });
  const r = await go('2026-12-30T12:00:00Z', 'ONE,TWO');
  assert.deepEqual([r.every, r.charts.ONE.every, r.charts.ONE.by], [1, 1, 'Yahoo']); assert.deepEqual(times(r.charts.ONE), ['08:00', '09:30', '09:31', '15:59']);
  assert.deepEqual([r.charts.ONE.bars.at(-1).slice(1, 5), r.charts.TWO.bars.at(-1).slice(1, 5)], [[3, 3.2, 3, 3.2], [3, 3.1, 3, 3.1]], 'nothing saved: the last price is the last price');
  assert.deepEqual([y.asked[0][1].interval, y.asked[0][1].early], ['1m', true]);
  // while the day runs they are asked for again after a minute, afterwards never
  y.asked.length = 0; await go('2026-12-30T13:00:00Z'); assert.equal(y.asked.length, 0); registers._forget();
  for (const t of ['15:00:00', '15:00:50', '15:01:05']) await go(`2026-12-29T${t}Z`); assert.equal(y.asked.length, 2);
});

// Polygon, answering from lists: { T: [bar…] | 'busy' | 'error' }
const polygon = (data) => { const asked = []; return { asked, ask: async (t, from, key, mult, to) => { asked.push([t, from, to, mult, key]); if (data[t] === 'busy') return { rateLimited: true }; if (data[t] === 'error') throw new Error('500'); return { bars: data[t] || [] }; } }; };
const KEY = 'a-key-long-enough';
test('1-minute candles of older days: from Polygon, each day kept for good', async () => {
  registers._forget(); _resetStorage();
  const D = '2026-11-11', N = '2026-11-12', x = (d, m, p, v = 10) => bar(d, m, p, p + 1, p - 1, p, v), db = fakeDb({ radar_snapshot_label: [label(D, 'OLD', 2.5)], polygon_bars: [{ owner_id: 'me', ticker: 'HAD', day: D, interval: '1', bars: [x(D, 570, 7)] }, { owner_id: 'me', ticker: 'OLD', day: D, interval: '5', bars: [x(D, 570, 99)] }] });
  const p = polygon({ OLD: [x(D, 500, 2), x(D, 570, 2), x(D, 959, 2), x(D, 1000, 8), x(N, 570, 3)], HAD: [x(N, 571, 8)] });
  const go = (q) => registers.charts(db, { day: D, tickers: 'OLD', fine: 1, ...q }, { uid: 'me', now: later, chart: () => assert.fail('Yahoo has none this old'), ask: p.ask, key: async () => KEY });
  const { charts, every } = await go({ follow: 0 });
  assert.deepEqual([every, charts.OLD.by, times(charts.OLD), charts.OLD.bars.at(-1)[4]], [1, 'Polygon', ['08:20', '09:30', '15:59'], 2.5]); assert.deepEqual(p.asked, [['OLD', D, D, 1, KEY]]);
  // a day later: only what is missing is asked for, in one question for all days
  const y = { chart: async (t, q) => { assert.equal(q.interval, '1d'); return { bars: [] }; } };
  const two = await registers.charts(db, { day: D, follow: 1, tickers: 'OLD,HAD,NIL', fine: 1 }, { uid: 'me', now: later, chart: y.chart, ask: p.ask, key: async () => KEY });
  assert.deepEqual(p.asked.slice(1).map((q) => q.slice(0, 3)), [['OLD', N, N], ['HAD', N, N], ['NIL', D, N]]); assert.deepEqual([times(two.charts.OLD), times(two.charts.HAD), two.charts.NIL], [['08:20', '09:30', '15:59', '09:30'], ['09:30', '09:31'], { every: 1, by: 'Polygon', bars: [] }]);
  assert.deepEqual(db.tables.polygon_bars.filter((r) => r.interval === '1').map((r) => [r.owner_id, r.ticker, r.day, r.n]), [['me', 'HAD', D, undefined], ['me', 'OLD', D, 5 - 1], ['me', 'OLD', N, 1], ['me', 'HAD', N, 1]], 'kept in the cache the Lab uses, all of the day');
  registers._forget(); p.asked.length = 0; await go({ follow: 0 }); assert.equal(p.asked.length, 0, 'after a restart they come from the cache');
});

test('the free plan’s five questions a minute: who does not fit in is told how long to wait', async () => {
  registers._forget(); _resetStorage();
  const D = '2026-11-11', names = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'], p = polygon(Object.fromEntries(names.map((t) => [t, [bar(D, 570, 1, 1, 1, 1)]])));
  const go = (s, tickers, more) => registers.charts(fakeDb(), { day: D, follow: 0, tickers, fine: 1 }, { uid: 'me', now: new Date(+later + s * 1000), chart: () => assert.fail('not asked'), ask: p.ask, key: async () => KEY, ...more });
  const r = (await go(0, names.join())).charts;
  assert.deepEqual(names.map((t) => r[t].bars.length), [1, 1, 1, 1, 1, 0, 0]); assert.ok(r.A6.wait >= 58 && r.A6.wait <= 60, 'until the first of the five is a minute old'); assert.equal(r.A7.wait, r.A6.wait + 12); assert.equal(p.asked.length, 5);
  assert.ok((await go(30, 'A6')).charts.A6.wait <= 31); assert.equal((await go(61, 'A6')).charts.A6.bars.length, 1); assert.equal(p.asked.length, 6);
  // somebody else used the key: a short break for all
  registers._forget(); const busy = polygon({ B1: 'busy', B2: [bar(D, 570, 1, 1, 1, 1)] });
  assert.equal((await go(200, 'B1', { ask: busy.ask })).charts.B1.wait, 15); assert.ok((await go(205, 'B2', { ask: busy.ask })).charts.B2.wait <= 11); assert.equal(busy.asked.length, 1); assert.equal((await go(216, 'B2', { ask: busy.ask })).charts.B2.bars.length, 1);
  // no key, no answer, and a stock without prices, which is asked for once
  registers._forget(); const odd = polygon({ E1: 'error' }), charts = async (t, more) => (await go(400, t, { ask: odd.ask, ...more })).charts[t];
  assert.deepEqual(await charts('E1'), { every: 1, bars: [], failed: true }); assert.deepEqual(await charts('E2', { key: async () => null }), { every: 1, bars: [], failed: true, why: 'key' });
  odd.asked.length = 0; await charts('E3'); assert.deepEqual((await charts('E3')).bars, []); assert.equal(odd.asked.length, 1);
});

test('a full database, or one that does not take them: the prices are shown and not kept', async () => {
  const D = '2026-11-11', p = polygon({ FUL: [bar(D, 570, 1, 1, 1, 1)] }), db = fakeDb(), go = () => registers.charts(db, { day: D, follow: 0, tickers: 'FUL', fine: 1 }, { uid: 'me', now: later, ask: p.ask, key: async () => KEY });
  registers._forget(); _resetStorage(); db.rpc = async () => ({ data: 470, error: null }); assert.equal((await go()).charts.FUL.bars.length, 1); assert.equal(db.tables.polygon_bars.length, 0);
  registers._forget(); _resetStorage(); db.rpc = async () => ({ data: 100, error: null }); const from = db.from, said = console.error; let told = ''; console.error = (...x) => { told = x.join(' '); };
  db.from = (t) => { const q = from(t); if (t === 'polygon_bars') q.upsert = async () => ({ error: { message: 'read-only' } }); return q; };
  try { assert.equal((await go()).charts.FUL.bars.length, 1); assert.match(told, /not kept: read-only/); } finally { console.error = said; _resetStorage(); }
});

test('some days later: every market day of the window, each ending on its official close', async () => {
  const E = '2026-12-24', M = '2026-12-28';
  const y = yahoo({ HOL: { short: [bar(E, 540, 5, 5, 5, 5), bar(E, 570, 10, 11, 9, 10.5), bar(E, 765, 10.5, 12, 10, 11), bar(E, 780, 50, 50, 50, 50), bar(E, 900, 50, 50, 50, 50), bar(M, 570, 11, 13, 11, 12), bar(M, 945, 12, 12.5, 11.5, 12.2), bar('2026-12-29', 570, 99, 99, 99, 99)],
    daily: [bar(E, 570, 10, 12, 9, 11.1), bar(M, 570, 11, 13, 11, 12.8), bar('2026-12-29', 570, 99, 99, 99, 99)] } });
  const go = (early) => registers.charts(fakeDb(), { day: E, follow: 1, tickers: 'HOL', early }, { now: later, chart: y.chart });
  const r = await go(), b = r.charts.HOL.bars;
  assert.deepEqual([r.days, r.left, r.charts.HOL.every], [[E, M], 0, 5]);
  assert.deepEqual(b.map((x) => [x[0], x[4]]), [[at(E, 570), 10.5], [at(E, 765), 11.1], [at(M, 570), 12], [at(M, 945), 12.8]], 'nothing after the early close at 13:00, nothing after the last day');
  assert.equal(b[3][2], 12.8, 'the closing price lies inside its candle');
  const [short] = y.asked; assert.equal(short[1].interval, '5m'); assert.equal(new Date(short[1].from * 1000).toISOString(), '2026-12-24T00:00:00.000Z'); assert.ok(short[1].to > at(M, 960));
  assert.deepEqual(times((await go('HOL')).charts.HOL), ['09:00', '09:30', '12:45', '09:30', '15:45'], 'found before the open: from then on');
  await go(); assert.equal(y.asked.length, 2, 'a finished window is asked for once');
});

test('the longer the time, the longer the candles; old days get hourly ones', async () => {
  const D = '2026-11-12', short = [570, 630, 690, 750, 810, 870, 930].map((m, i) => bar(D, m, i + 1, i + 2, i + 0.5, i + 1.5, 10));
  const y = yahoo({ LNG: { short }, OLD: { short: short.map((b) => ({ ...b, t: b.t - (at(D, 0) - at('2026-08-04', 0, '-04:00')) })) } });
  const r = await registers.charts(fakeDb(), { day: D, follow: 20, tickers: 'LNG' }, { now: later, chart: y.chart });
  assert.deepEqual([r.every, r.charts.LNG.every, y.asked[0][1].interval, y.asked[0][1].early], [30, 30, '30m', false]);
  assert.deepEqual(join(r.charts.LNG.bars, 120), [[at(D, 570), 1, 3, 0.5, 2.5, 20], [at(D, 690), 3, 5, 2.5, 4.5, 20], [at(D, 810), 5, 7, 4.5, 6.5, 20], [at(D, 930), 7, 8, 6.5, 7.5, 10]]);
  const o = await registers.charts(fakeDb(), { day: '2026-08-04', follow: 0, tickers: 'OLD' }, { now: later, chart: y.chart });
  assert.deepEqual([o.every, o.charts.OLD.every, o.charts.OLD.bars.length], [60, 60, 7], 'summer time is New York’s as well');
});

test('days still to come are counted, and an unfinished window is asked for again', async () => {
  const D = '2026-12-30', y = yahoo({ NEW: { short: [bar(D, 570, 1, 1, 1, 1)] } }), go = (iso) => registers.charts(fakeDb(), { day: D, follow: 5, tickers: 'NEW' }, { now: new Date(iso), chart: y.chart });
  assert.equal((await go('2026-12-31T15:00:00Z')).left, 5, 'today counts as to come until its close'); await go('2026-12-31T15:04:00Z'); assert.equal(y.asked.length, 2);
  await go('2026-12-31T15:06:00Z'); assert.equal(y.asked.length, 4); assert.equal((await go('2026-12-31T21:30:00Z')).left, 4);
});

test('after a split the chart keeps the prices of the day it was found, and the split is no move', async () => {
  const D = '2026-11-16', N = '2026-11-17', db = fakeDb({ radar_snapshot_label: [label(D, 'REV', 2), label(D, 'MID', 2), label(D, 'ODD', 2)] });
  const y = yahoo({
    REV: { short: [bar(D, 570, 19, 21, 18, 20), bar(N, 570, 20, 24, 20, 23)], daily: [bar(D, 570, 19, 21, 18, 20), bar(N, 570, 20, 24, 20, 23)] },     // 1 for 10 since: everything re-written
    MID: { short: [bar(D, 570, 1.9, 2.1, 1.8, 2), bar(N, 570, 20, 24, 20, 23)], daily: [bar(D, 570, 19, 21, 18, 20), bar(N, 570, 20, 24, 20, 23)] },   // the short candles of the first day were not
    ODD: { short: [bar(D, 570, 1.9, 2.1, 1.8, 2.1)], daily: [bar(N, 570, 2, 3, 2, 3)] } });                                                            // no daily candle of one day, no short ones of the other
  const { charts } = await registers.charts(db, { day: D, follow: 1, tickers: 'REV,MID,ODD' }, { now: later, chart: y.chart }), p = (t) => charts[t].bars.map((b) => b.slice(1, 5));
  assert.deepEqual(p('REV'), [[1.9, 2.1, 1.8, 2], [2, 2.4, 2, 2.3]]);
  assert.deepEqual(p('MID'), [[1.9, 2.1, 1.8, 2], [2, 2.4, 2, 2.3]]);
  assert.deepEqual(p('ODD'), [[1.9, 2.1, 1.8, 2.1], [2, 3, 2, 3]]); assert.equal(charts.ODD.bars[1][6], 1, 'a whole day in one candle says so');
});

test('only sensible questions are answered', async () => {
  const none = { now: later, chart: () => assert.fail('not asked') };
  for (const q of [{}, { day: 'x', follow: 0 }, { day: '2026-11-11', follow: 3 }, { day: '2026-11-11', follow: 'x' }]) await assert.rejects(registers.charts(fakeDb(), q, none), /required/);
  assert.deepEqual(await registers.charts(fakeDb(), { day: '2026-12-25', follow: 5, tickers: 'AAA' }, none), { days: [], left: 0, every: 15, charts: {} });
  await assert.rejects(registers.charts(fakeDb(), { day: '2026-11-11', follow: 5, fine: 1, tickers: 'AAA' }, none), /1-minute candles: 0 or 1/);
  let n = 0; await registers.charts(fakeDb(), { day: '2026-11-11', follow: 0, tickers: Array.from({ length: 40 }, (_, i) => 'T' + i).join() }, { now: later, chart: async () => { n++; return { bars: [] }; } });
  assert.equal(n, 12, 'at most twelve stocks at once');
  assert.deepEqual(FOLLOW.map((f) => f[0]), Object.keys(registers.FOLLOW).map(Number));
});

// ── one find on its candles ──
const five = (day, from, ...p) => p.map(([o, h, l, c], i) => [at(day, from + 5 * i), o, h, l, c, 50]);
test('the reference point is the moment it was found: the candle, the first price after it, the result', () => {
  const D = '2026-11-11', bars = five(D, 570, [10, 11, 9, 10], [10, 12, 10, 11], [11, 11, 8, 9], [9, 10, 9, 10]), chart = { every: 5, bars };
  const saved = read({ firstSeenMin: 7, e: 11, m: 580, r: { 0: [-9.1, 0, -27.3] } }, D, 0, chart);
  assert.deepEqual([saved.found, saved.f, saved.b, saved.base, saved.now, saved.up, saved.dn, saved.soFar], [577, 1, 2, 11, -9.1, 0, -27.3, false]);
  assert.equal(foundText(saved), 'Found 09:37'); assert.equal(foundLabel(saved, D), 'found 11 Nov, 09:37');
  // not worked out yet: the same rule on the same candles, and it says that the day is not over
  const open = read({ firstSeenMin: 7, at: at(D, 577) + 20 }, D, 0, chart, 1);
  assert.deepEqual([open.e, open.m, open.b, open.soFar], [11, 580, 2, true]); assert.ok(Math.abs(open.now + 9.0909) < 1e-3 && Math.abs(open.dn + 27.27) < 0.01);
  const early = read({ firstSeenMin: -90, at: at(D, 480) }, D, 0, chart);
  assert.deepEqual([early.f, early.m, early.e, early.soFar], [0, 575, 10, false], 'found before the open: the first price is the one at 09:35'); assert.equal(foundText(early), 'Found 08:00, before the open');
  const noTime = read({ firstSeenMin: null }, D, 0, chart); assert.deepEqual([noTime.f, noTime.base, noTime.now], [0, null, null]); assert.equal(foundLabel(noTime, D), 'found 11 Nov'); assert.match(foundText(noTime), /time not recorded/);
  assert.deepEqual([read({ firstSeenMin: 7, e: 11, m: 580 }, D, 0, undefined).f, read({ firstSeenMin: 390 }, D, 0, chart).f], [-1, 4], 'no candles: no mark; found after all of them: the mark is behind the last one');
});

test('over several days the find keeps its place, also where a day is one candle', () => {
  const D = '2026-11-11', N = '2026-11-12', row = { firstSeenMin: 85, e: 5, m: 660, r: { 0: [1, 2, -1] } };
  const v = read(row, D, 1, { every: 15, bars: [[at(D, 570), 4, 5, 4, 5, 1], [at(D, 645), 5, 5, 5, 5, 1], [at(D, 660), 5, 6, 5, 6, 1], [at(N, 570), 6, 7, 5, 5.5, 1]] }, 1);
  assert.deepEqual([v.f, v.b, Math.round(v.now * 10) / 10, Math.round(v.up), v.soFar], [1, 2, 10, 40, true], 'no saved result for this time yet: counted from the first price, so far');
  const day = read(row, D, 1, { every: 15, bars: [[at(D, 570), 4, 6, 4, 5, 1, 1], [at(N, 570), 6, 7, 5, 5.5, 1]] }); assert.deepEqual([day.f, day.b], [0, 0]);
});

// one day minute by minute, with quiet minutes, from 08:00 on (no volume before the open)
const walk = (day, seed, from = 480) => { let x = seed, p = 20; const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }, out = []; for (let m = from; m < 960; m++) { const o = p; p = Math.max(1, p + (rnd() - 0.5) * 0.2); if (rnd() < 0.25) continue; const r = (v) => Math.round(v * 1e4) / 1e4; out.push([at(day, m), r(o), r(Math.max(o, p) + rnd() * 0.05), r(Math.min(o, p) - rnd() * 0.05), r(p), m < 570 ? 0 : Math.round(rnd() * 900) + 1]); } return out; };
test('longer candles are put together from the short ones, by the hours of the market', () => {
  const D = '2026-11-11', one = walk(D, 7);
  for (const size of [5, 15, 30, 60, 120]) {
    const b = join(one, size);
    assert.ok(b.every((x) => (newYork(x[0]).min - 570) % size === 0 && x[0] % 60 === 0), `${size} minutes: each begins on its slot`); assert.equal(new Set(b.map((x) => x[0])).size, b.length);
    for (const x of b) { const inside = one.filter((q) => q[0] >= x[0] && q[0] < x[0] + size * 60); assert.deepEqual(x.slice(1), [inside[0][1], Math.max(...inside.map((q) => q[2])), Math.min(...inside.map((q) => q[3])), inside.at(-1)[4], inside.reduce((s, q) => s + q[5], 0)]); }
    assert.deepEqual(join(join(one, 5), size), size === 5 ? join(one, 5) : b, 'the same from 5-minute candles');
  }
  assert.deepEqual(join(one, 60).map((x) => clock(newYork(x[0]).min)).slice(0, 4), ['07:30', '08:30', '09:30', '10:30'], 'nothing from before the open gets into the first candle of the day');
  // a day in one candle, and one that only came as a whole day
  const N = '2026-11-12', both = [...one, [at(N, 570), 5, 6, 4, 5, 9, 1]], d = join(both, 'D'); assert.equal(d.length, 2); assert.deepEqual([d[0][6], d[1]], [1, both.at(-1)]); assert.deepEqual([newYork(d[0][0]).min >= 570, d[0][1]], [true, one.find((x) => newYork(x[0]).min >= 570)[1]], 'a day begins at the open'); assert.deepEqual(join(both, 30).at(-1), both.at(-1));
  assert.deepEqual(join([[at('2026-08-04', 575, '-04:00') + 27, 1, 1, 1, 1, 0]], 15), [[at('2026-08-04', 570, '-04:00'), 1, 1, 1, 1, 0]], 'summer time, and a price from the middle of a minute'); assert.deepEqual(join([], 5), []);
});

test('every size of candle shows the same find: the same first price and the same result', () => {
  const D = '2026-11-11', one = walk(D, 11), charts = [[1, one], [5, join(one, 5)]].map(([every, bars]) => ({ every, bars }));
  for (const [found, sec] of [[-90, 3], [0, 0], [4, 59], [7, 20], [85, 10], [312, 0], [383, 1]]) {
    // the rule of the nightly job, on the 5-minute candles it uses
    const row = { firstSeenMin: found, at: at(D, 570 + found) + sec }, o = signalOutcome({ day: D, firstSeen: row.at, bars: join(one, 5).filter((x) => newYork(x[0]).min >= 570).map(([t, op, h, l, c, v]) => ({ t, o: op, h, l, c, v })), daily: [], minuteOf });
    for (const chart of charts) for (const size of [1, 5, 15, 30, 60, 'D']) {
      if (size !== 'D' && size < chart.every) continue;
      const v = read(row, D, 0, chart, 0, size), where = `found ${clock(570 + found)}, ${chart.every} → ${size}`;
      assert.equal(v.m, o.m, where); assert.ok(Math.abs(v.e - o.e) < 0.001, where); for (const [a, b] of [[v.now, o.d.r], [v.up, o.d.up], [v.dn, o.d.dn]]) assert.ok(Math.abs(a - b) < 0.02, `${where}: ${a} ${b}`);
      const n = (i) => v.here[i].min, span = size === 'D' ? 1440 : size;
      assert.ok(v.f >= 0 && 570 + found < n(v.f) + span && (v.f === 0 || size === 'D' || n(v.f - 1) + span <= 570 + found), `${where}: the mark is on the candle it was found in`); assert.ok(n(v.b) + span > o.m && (size === 'D' || v.b === 0 || n(v.b - 1) + span <= o.m), where);
    }
  }
});

test('before the open the small chart begins half an hour before the find, the large one shows it all', () => {
  const D = '2026-12-29', chart = { every: 1, bars: walk(D, 5, 420) }, first = (min, size, all) => clock(read({ firstSeenMin: min, at: at(D, 570 + min) }, D, 0, chart, 0, size, all).here[0].min);
  assert.ok(first(-30, 1) >= '08:30' && first(-30, 1) < '08:35'); assert.equal(first(-30, 5), '08:30'); assert.equal(first(-30, 15), '08:30'); assert.equal(first(-30, 60), '08:30'); assert.ok(first(20, 1) >= '09:30' && first(20, 1) < '09:34'); assert.equal(first(20, 5), '09:30');
  assert.ok(first(20, 1, true) < '07:05'); assert.equal(first(-30, 5, true), '07:00');
});

test('which candles a chart is made of, and which it still needs', () => {
  const plain = { every: 5, bars: [1] }, hour = { every: 60, bars: [1] }, fine = { every: 1, bars: [1] }, none = { every: 1, bars: [] }, wait = { every: 1, bars: [], wait: 9 }, off = { every: 5, bars: [], failed: true };
  for (const [a, b, size, chart, lacks] of [
    [undefined, undefined, 5, undefined, 'plain'], [undefined, undefined, 1, undefined, 'fine'], [plain, undefined, 5, plain, null], [plain, fine, 30, plain, null], [plain, undefined, 1, undefined, 'fine'], [plain, fine, 1, fine, null],
    [hour, undefined, 5, undefined, 'fine'], [hour, wait, 5, wait, 'fine'], [hour, fine, 5, fine, null], [hour, none, 5, none, null], [hour, undefined, 60, hour, null], [hour, fine, 60, fine, null], [hour, none, 60, hour, null], [hour, undefined, 'D', hour, null], [off, undefined, 5, off, null]])
    assert.deepEqual(source(a, b, size), [chart, lacks], JSON.stringify([a, b, size]));
  for (const [f] of FOLLOW) {
    assert.ok(CANDLES[f].includes(USUAL[f])); assert.ok(CANDLES[f].includes(60), 'the ones an old day has at once');
    for (const n of CANDLES[f]) { assert.ok(NAME[n]); assert.ok(n === 'D' || n % registers.FOLLOW[f] === 0 || (f <= 1 && n === 1), 'every size can be made of the candles that come'); }
  }
  assert.match(noChart(undefined), /Loading/); assert.match(noChart(wait), /Waiting/); assert.match(noChart(off), /No answer/); assert.match(noChart({ ...off, why: 'key' }), /Polygon key/); assert.match(noChart(none), /No 1-minute/); assert.match(noChart({ every: 5, bars: [] }, true), /yet today/); assert.match(noChart({ every: 5, bars: [] }), /No prices for this day/);
});

test('prices from another source are put on the scale of the day it was found', () => {
  const D = '2026-11-11', b = [bar(D, 570, 18, 22, 18, 20), bar(D, 1000, 30, 30, 30, 30), bar('2026-11-12', 570, 20, 40, 20, 40)];
  assert.deepEqual(onScale(b, D, 2).map((x) => x.c), [2, 3, 4]); assert.equal(onScale(b, D, 19), b, 'a small difference is no split'); assert.equal(onScale(b, D, undefined), b); assert.equal(onScale([], D, 2).length, 0);
});

test('the small chart: what came before the find is a part of its own', () => {
  const D = '2026-11-11', bars = five(D, 570, ...Array.from({ length: 78 }, (_, i) => [10 + i / 100, 10.2 + i / 100, 9.9 + i / 100, 10.1 + i / 100])), v = read({ firstSeenMin: 30, e: 10.07, m: 605 }, D, 0, { every: 5, bars });
  const s = shapes(v, 352, 168), marks = (p) => (p.up[1] + p.down[1]).split('M').length - 1;
  assert.deepEqual([marks(s.before), marks(s.after)], [6, 72]); assert.deepEqual(s.ticks.map((t) => t.text), ['10:00', '12:00', '14:00']); assert.equal(s.end, 300);
  for (const p of [9.9, 10.97]) assert.ok(s.y(p) >= 18 && s.y(p) <= 150, 'every price lies inside the chart');
  assert.ok(!/NaN|Infinity/.test(JSON.stringify([s.before, s.after])));
  // a stock that hardly moves looks like it, and a single price is no error
  const flat = five(D, 570, [10, 10.01, 10, 10], [10, 10.01, 9.99, 10]), f = shapes(read({ firstSeenMin: 0 }, D, 0, { every: 5, bars: flat }), 352, 168);
  assert.ok(f.y(9.99) - f.y(10.01) < 20); assert.ok(Number.isFinite(shapes({ bars: [flat[0].map((x, i) => (i && i < 5 ? 10 : x))], here: [newYork(flat[0][0])], f: 0, base: null }, 352, 168).y(10)));
  // over several days the days stand under it, as many as fit
  const many = sessionsFrom(D, 20).flatMap((d) => [570, 690, 810, 930].map((m) => [at(d, m), 1, 2, 1, 2, 1])), t = shapes(read({ firstSeenMin: 0 }, D, 20, { every: 120, bars: many }), 352, 168);
  assert.equal(t.days.length, 20); assert.deepEqual([t.ticks[0].text, t.ticks.at(-1).text], ['11 Nov', '10 Dec']); assert.ok(t.ticks.every((x, i) => !i || x.x - t.ticks[i - 1].x >= 46));
  // minute by minute, found before the open: a line where the market opens, thin strokes, no hours on top of each other
  const V = '2026-12-29', one = shapes(read({ firstSeenMin: -90 }, V, 0, { every: 1, bars: walk(V, 3) }), 352, 168);
  assert.equal(one.days.length, 1); assert.ok(one.days[0] > 40 && one.days[0] < 70); assert.ok(one.thin < 1 && one.bw < 1); assert.ok(one.ticks.length >= 3 && one.ticks.every((x, i) => !i || x.x - one.ticks[i - 1].x >= 36)); assert.ok(!/NaN|Infinity/.test(JSON.stringify([one.before, one.after])));
  // found after the last candle: all of them came before it
  const end = shapes(read({ firstSeenMin: 390 }, D, 0, { every: 5, bars }), 352, 168); assert.deepEqual([marks(end.before), marks(end.after)], [78, 0]);
});

test('words, prices and the order of the list', () => {
  assert.deepEqual([clock(575), money(0.0712), money(1234.5), money(null), pct(1.26), pct(-3), pct(0), pct(null), longDay('2026-11-11')], ['09:35', '$0.0712', '$1,234.50', '—', '+1.3%', '−3.0%', '0.0%', '—', 'Wed 11 Nov 2026']);
  assert.deepEqual([newYork(at('2026-11-11', 570)), newYork(at('2026-08-04', 575, '-04:00'))], [{ day: '2026-11-11', min: 570 }, { day: '2026-08-04', min: 575 }]);
  const rows = [{ ticker: 'A', r: { 0: [1], 5: [-9] } }, { ticker: 'B' }, { ticker: 'C', r: { 0: [3], 5: [2] } }], names = (o, f) => sorted(rows, o, f).map((r) => r.ticker).join('');
  assert.deepEqual([names('time', 0), names('best', 0), names('worst', 0), names('best', 5)], ['ABC', 'CAB', 'ACB', 'CAB']);
});

test('the chart of Radar and the one of the Lab are the same file', () => {
  const [a, b] = ['radar', 'lab'].map((x) => readFileSync(new URL(`../ui-${x}/src/qpchart.jsx`, import.meta.url), 'utf8')); assert.equal(a, b);
});
