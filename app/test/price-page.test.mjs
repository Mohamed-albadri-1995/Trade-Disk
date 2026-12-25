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
import { overall, REASONS, viewOf } from '../tools/prices/view.mjs';
import { nullMarket } from './evaluation-null.mjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`), clone = (x) => structuredClone(x);
const swing = nullMarket({ seed: 3, sessions: 30, stocks: 120 }).groups, H = METHOD.tracks.intraday.horizons, day = nullMarket({ seed: 4, sessions: 30, stocks: 120, horizons: [1, 2, 3, 4, 5] }).groups.map((g) => ({ ...g, track: 'intraday', horizon: H[g.horizon - 1] }));

test('page: every percentage can be counted again from the stocks shown behind it', () => {
  const v = viewOf(swing, evaluate(swing)); let seen = 0;
  for (const c of Object.values(v.cards).flat()) for (const [k, b] of [['up', 1], ['down', -1]]) {
    const n = c.rows.filter((r) => r.b === b).length, s = c.rows.flatMap((r) => r.c).filter((x) => x.b === b).length; assert.equal(c[k].n, n); assert.equal(c[k].similar, s); near(c[k].rate, n / c.compared); near(c[k].normal, c.rows.reduce((a, r) => a + r.c.filter((x) => x.b === b).length / r.c.length, 0) / c.rows.length);
    for (const r of c.rows) { assert.equal(r.b, r.z >= 1.5 ? 1 : r.z <= -1.5 ? -1 : 0); assert.ok(Math.abs(Math.log(1 + r.m) / r.u - r.z) < 0.001); assert.ok(v.facts[`${r.s}|${r.f}`] && r.c.every((x) => v.facts[`${x.s}|${r.f}`]) && r.f < r.d); seen++; }
  }
  assert.ok(seen > 1000);
});
test('page: finds without a result are named with their reason, never counted, and add up to all', () => {
  const g = clone(swing), x = g.find((q) => q.screener === 'volume-surges' && q.horizon === 5), all = x.rows.length; x.rows[0].outcome = { status: 'not-on-an-exchange' }; x.rows[0].trades = {}; x.rows[1].controls.length = 2; const gone = x.rows.pop(), was = x.rows.filter((r) => r.outcome.status === 'ok' && r.controls.length >= 3).length;
  const c = viewOf(g, evaluate(g), { planned: [...x.rows, gone].map((r) => ({ screener: 'volume-surges', symbol: r.symbol, entry: r.entry })) }).cards[5].find((q) => q.key === 'volume-surges'), why = Object.groupBy(c.left, (l) => l.why);
  assert.equal(c.compared + c.left.length, all); assert.equal(c.compared, was); assert.equal(why['not-on-an-exchange'].length, 1); assert.ok(why['few-similar'].some((l) => l.s === x.rows[1].symbol)); assert.deepEqual(why.unfinished, [{ s: gone.symbol, d: gone.session, e: 575, why: 'unfinished' }]); assert.ok(c.left.every((l) => REASONS[l.why]));
});
test('page: no page is made when the stocks do not give the number of the engine', () => {
  const e = evaluate(swing), a = e.answers.find((x) => x.side === 'long').evidence.all; a.matchedRate += 0.001; assert.throws(() => viewOf(swing, e), /do not give the engine's number/);
});
test('page: intraday stands apart and changes no swing answer', () => {
  const both = [...swing, ...day], a = evaluate(swing), b = evaluate(both), v = viewOf(both, b), alone = viewOf(swing, a); assert.deepEqual(v.tracks, [{ key: 'intraday', horizons: [15, 30, 60, 120, 'close'], main: 60 }, { key: 'swing', horizons: [1, 5, 10, 20], main: 5 }]);
  for (const h of [1, 5, 10, 20]) assert.deepEqual(v.cards[h], alone.cards[h]); assert.equal(Object.keys(v.cards).length, 9); assert.equal(b.questionsByTrack.swing, 40); assert.equal(b.questionsByTrack.intraday, 50);
});
test('page: what is said overall names the direction, and never promises more than the labels', () => {
  const s = (rate, label = 'Insufficient data') => ({ rate, normal: 0.1, label }); assert.match(overall(s(0.3), s(0.3)).join(), /^So far: .*both directions.*direction is unclear/); assert.match(overall(s(0.3, 'Promising'), s(0.1)).join(), /^more strong moves up.*chance for buying, worth/); assert.match(overall(s(0.3), s(0.1)).join(), /not yet a reliable/); assert.match(overall(s(0.1), s(0.3, 'Promising')).join(), /moves down.*if the shares can be borrowed/); assert.match(overall(s(0.12), s(0.02)).join(), /^No clear difference/);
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
    near(r[h].outcome.U, 1.4826 * med(l.map((x) => Math.abs(x - m)))); near(r[h].outcome.closing.log, Math.log(wave(E, h === 'close' ? closeMinute(S[E]) : 575 + h) / wave(E, 575))); assert.ok(r[h].trades.long.held.length === 1);
  }
  assert.equal(new Set(H.map((h) => r[h].outcome.U)).size, 5, 'every length has its own U');
});
test('intraday: nothing from the find day changes U, nothing after the hold changes the result, and a split changes neither', () => {
  const a = run(stock(), at(E)), s = stock(), bars = s.days.get(S[E]); bars.forEach((b) => { if (b.m >= 575 + 60) for (const k of ['o', 'h', 'l', 'c']) b[k] *= 3; }); const b = run(s, at(E)); for (const h of [15, 30, 60]) assert.deepEqual(b[h], a[h]); assert.equal(b[120].outcome.U, a[120].outcome.U); assert.notEqual(b[120].outcome.closing.ret, a[120].outcome.closing.ret);
  const half = run(stock(0.5), at(E)); for (const h of H) { near(half[h].outcome.U, a[h].outcome.U); near(half[h].outcome.closing.ret, a[h].outcome.closing.ret); near(half[h].outcome.entry, a[h].outcome.entry); }
});
test('intraday: too late in the day is left out by the clock; a missing price is missing', () => {
  const late = run(stock(), at(E, 930)); assert.deepEqual(H.map((h) => late[h].due), [true, true, false, false, true]); const i = S.indexOf('2026-11-27'); assert.equal(closeMinute(S[i]), 780); assert.deepEqual(H.map((h) => run(stock(), at(i, 700))[h].due), [true, true, true, false, true], 'a half day');
  const hole = run(stock(1, (k, m) => k === E && m >= 575 && m < 582), at(E)); assert.ok(H.every((h) => hole[h].outcome.status === 'no-price-within-5-minutes' && !hole[h].trades)); const two = run(stock(1, (k, m) => k === E && m >= 575 && m < 577), at(E)); near(two[15].outcome.closing.log, Math.log(wave(E, 592) / wave(E, 577)));
  assert.equal(run(stock(), at(40))[60].outcome.status, 'baseline-insufficient'); assert.equal(baseline([], { track: 'intraday', before: 'x' }).status, 'baseline-insufficient');
});
