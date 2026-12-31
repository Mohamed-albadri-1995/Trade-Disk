// The History tab: each stock a screener found, from the moment it was found until the end of
// that day or some market days later. The server side (api/registers.mjs) and how one find is
// read and drawn (ui-radar/src/findview.js). No network, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as registers from '../api/registers.mjs';
import { sessionsFrom } from '../core/calendar.mjs';
import { EVERY, FOLLOW, clock, foundLabel, foundText, longDay, money, newYork, onScale, pct, read, shapes, sorted } from '../ui-radar/src/findview.js';
import { fakeDb } from './helpers.mjs';

const at = (day, min, zone = '-05:00') => Date.parse(`${day}T00:00:00${zone}`) / 1000 + min * 60;
const bar = (day, min, o, h, l, c, v = 100) => ({ t: at(day, min), o, h, l, c, v });
// Yahoo, answering from lists: { T: { short: [bar…], daily: [bar…] } }; notes what it was asked
const yahoo = (data) => { const asked = []; return { asked, chart: async (t, q) => { asked.push([t, q]); if (!data[t]) throw new Error('404'); return { bars: (q.interval === '1d' ? data[t].daily || [] : data[t].short || []).map((b) => ({ ...b })) }; } }; };
const later = new Date('2026-12-31T12:00:00Z');
const label = (day, ticker, close, bars = null) => ({ day, ticker, close, bars });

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
  const db = fakeDb({ radar_snapshot_label: [label('2026-11-11', 'AAA', 3.6, [bar('2026-11-11', 570, 3, 4, 3, 3.5), { t: 1, o: null, h: 1, l: 1, c: 1 }, bar('2026-11-11', 575, 3.5, 4, 3, 3.6)])] });
  const y = yahoo({ BBB: { short: [bar('2026-11-11', 565, 1, 1, 1, 1), bar('2026-11-11', 570, 2, 3, 2, 2.5), bar('2026-11-11', 960, 9, 9, 9, 9)] } });
  const r = await registers.charts(db, { day: '2026-11-11', follow: 0, tickers: 'aaa,BBB,CCC,<x>' }, { now: later, chart: y.chart });
  assert.deepEqual([r.days, r.left], [['2026-11-11'], 0]);
  assert.deepEqual(r.charts.AAA, { every: 5, bars: [[at('2026-11-11', 570), 3, 4, 3, 3.5, 100], [at('2026-11-11', 575), 3.5, 4, 3, 3.6, 100]] });
  assert.deepEqual(r.charts.BBB.bars, [[at('2026-11-11', 570), 2, 3, 2, 2.5, 100]], 'not saved by Radar: Yahoo, in market hours only');
  assert.deepEqual(r.charts.CCC, { every: 5, bars: [], failed: true }, 'one stock without an answer does not stop the others');
  assert.deepEqual(y.asked.map((q) => q[0]).sort(), ['BBB', 'CCC']); assert.deepEqual(Object.keys(r.charts).sort(), ['AAA', 'BBB', 'CCC']);
});

test('some days later: every market day of the window, each ending on its official close', async () => {
  const E = '2026-12-24', M = '2026-12-28';
  const y = yahoo({ HOL: { short: [bar(E, 540, 5, 5, 5, 5), bar(E, 570, 10, 11, 9, 10.5), bar(E, 765, 10.5, 12, 10, 11), bar(E, 780, 50, 50, 50, 50), bar(E, 900, 50, 50, 50, 50), bar(M, 570, 11, 13, 11, 12), bar(M, 945, 12, 12.5, 11.5, 12.2), bar('2026-12-29', 570, 99, 99, 99, 99)],
    daily: [bar(E, 570, 10, 12, 9, 11.1), bar(M, 570, 11, 13, 11, 12.8), bar('2026-12-29', 570, 99, 99, 99, 99)] } });
  const go = () => registers.charts(fakeDb(), { day: E, follow: 1, tickers: 'HOL' }, { now: later, chart: y.chart });
  const r = await go(), b = r.charts.HOL.bars;
  assert.deepEqual([r.days, r.left, r.charts.HOL.every], [[E, M], 0, 15]);
  assert.deepEqual(b.map((x) => [x[0], x[4]]), [[at(E, 570), 10.5], [at(E, 765), 11.1], [at(M, 570), 12], [at(M, 945), 12.8]], 'nothing after the early close at 13:00, nothing after the last day');
  assert.equal(b[3][2], 12.8, 'the closing price lies inside its candle');
  const [short] = y.asked; assert.equal(short[1].interval, '15m'); assert.equal(new Date(short[1].from * 1000).toISOString(), '2026-12-24T00:00:00.000Z'); assert.ok(short[1].to > at(M, 960));
  await go(); assert.equal(y.asked.length, 2, 'a finished window is asked for once');
});

test('the longer the time, the longer the candles; old days get hourly ones', async () => {
  const D = '2026-11-12', short = [570, 630, 690, 750, 810, 870, 930].map((m, i) => bar(D, m, i + 1, i + 2, i + 0.5, i + 1.5, 10));
  const y = yahoo({ LNG: { short }, OLD: { short: short.map((b) => ({ ...b, t: b.t - (at(D, 0) - at('2026-08-04', 0, '-04:00')) })) } });
  const r = await registers.charts(fakeDb(), { day: D, follow: 20, tickers: 'LNG' }, { now: later, chart: y.chart });
  assert.equal(r.charts.LNG.every, 120); assert.deepEqual(r.charts.LNG.bars, [[at(D, 570), 1, 3, 0.5, 2.5, 20], [at(D, 690), 3, 5, 2.5, 4.5, 20], [at(D, 810), 5, 7, 4.5, 6.5, 20], [at(D, 930), 7, 8, 6.5, 7.5, 10]]);
  assert.equal(y.asked[0][1].interval, '60m');
  const o = await registers.charts(fakeDb(), { day: '2026-08-04', follow: 0, tickers: 'OLD' }, { now: later, chart: y.chart });
  assert.equal(o.charts.OLD.every, 60); assert.equal(o.charts.OLD.bars.length, 7, 'summer time is New York’s as well');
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
  assert.deepEqual(await registers.charts(fakeDb(), { day: '2026-12-25', follow: 5, tickers: 'AAA' }, none), { days: [], left: 0, charts: {} });
  let n = 0; await registers.charts(fakeDb(), { day: '2026-11-11', follow: 0, tickers: Array.from({ length: 40 }, (_, i) => 'T' + i).join() }, { now: later, chart: async () => { n++; return { bars: [] }; } });
  assert.equal(n, 12, 'at most twelve stocks at once');
  assert.deepEqual(FOLLOW.map((f) => f[0]), Object.keys(registers.FOLLOW).map(Number)); assert.ok(Object.values(registers.FOLLOW).every((m) => EVERY[m]), 'the page has a name for every candle length');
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
  assert.deepEqual([read({ firstSeenMin: 7, e: 11, m: 580 }, D, 0, undefined).f, read({ firstSeenMin: 500 }, D, 0, chart).f], [-1, -1], 'no candles, or found after the close: no mark');
});

test('over several days the find keeps its place, also where a day is one candle', () => {
  const D = '2026-11-11', N = '2026-11-12', row = { firstSeenMin: 85, e: 5, m: 660, r: { 0: [1, 2, -1] } };
  const v = read(row, D, 1, { every: 15, bars: [[at(D, 570), 4, 5, 4, 5, 1], [at(D, 645), 5, 5, 5, 5, 1], [at(D, 660), 5, 6, 5, 6, 1], [at(N, 570), 6, 7, 5, 5.5, 1]] }, 1);
  assert.deepEqual([v.f, v.b, Math.round(v.now * 10) / 10, Math.round(v.up), v.soFar], [1, 2, 10, 40, true], 'no saved result for this time yet: counted from the first price, so far');
  const day = read(row, D, 1, { every: 15, bars: [[at(D, 570), 4, 6, 4, 5, 1, 1], [at(N, 570), 6, 7, 5, 5.5, 1]] }); assert.deepEqual([day.f, day.b], [0, 0]);
});

test('prices from another source are put on the scale of the day it was found', () => {
  const D = '2026-11-11', b = [bar(D, 570, 18, 22, 18, 20), bar(D, 1000, 30, 30, 30, 30), bar('2026-11-12', 570, 20, 40, 20, 40)];
  assert.deepEqual(onScale(b, D, 2).map((x) => x.c), [2, 3, 4]); assert.equal(onScale(b, D, 19), b, 'a small difference is no split'); assert.equal(onScale(b, D, undefined), b); assert.equal(onScale([], D, 2).length, 0);
});

test('the small chart: what came before the find is a part of its own', () => {
  const D = '2026-11-11', bars = five(D, 570, ...Array.from({ length: 78 }, (_, i) => [10 + i / 100, 10.2 + i / 100, 9.9 + i / 100, 10.1 + i / 100])), v = read({ firstSeenMin: 30, e: 10.07, m: 605 }, D, 0, { every: 5, bars });
  const s = shapes(bars, v, 352, 168), marks = (p) => (p.up[1] + p.down[1]).split('M').length - 1;
  assert.deepEqual([marks(s.before), marks(s.after)], [6, 72]); assert.deepEqual(s.ticks.map((t) => t.text), ['10:00', '12:00', '14:00']); assert.equal(s.end, 300);
  for (const p of [9.9, 10.97]) assert.ok(s.y(p) >= 18 && s.y(p) <= 150, 'every price lies inside the chart');
  assert.ok(!/NaN|Infinity/.test(JSON.stringify([s.before, s.after])));
  // a stock that hardly moves looks like it, and a single price is no error
  const flat = five(D, 570, [10, 10.01, 10, 10], [10, 10.01, 9.99, 10]), f = shapes(flat, read({ firstSeenMin: 0 }, D, 0, { every: 5, bars: flat }), 352, 168);
  assert.ok(f.y(9.99) - f.y(10.01) < 20); assert.ok(Number.isFinite(shapes([flat[0].map((x, i) => (i && i < 5 ? 10 : x))], { here: [newYork(flat[0][0])], f: 0, base: null }, 352, 168).y(10)));
  // over several days the days stand under it, as many as fit
  const many = sessionsFrom(D, 20).flatMap((d) => [570, 690, 810, 930].map((m) => [at(d, m), 1, 2, 1, 2, 1])), t = shapes(many, read({ firstSeenMin: 0 }, D, 20, { every: 120, bars: many }), 352, 168);
  assert.equal(t.days.length, 20); assert.deepEqual([t.ticks[0].text, t.ticks.at(-1).text], ['11 Nov', '10 Dec']); assert.ok(t.ticks.every((x, i) => !i || x.x - t.ticks[i - 1].x >= 46));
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
