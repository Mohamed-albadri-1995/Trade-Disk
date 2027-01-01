// Trade-Disk — the futures side of Radar: the market list, the cards and ready-made screeners, the futures day, the traded
// contract, price levels, hours, the words on the page, and the API with a stand-in for the internet. All prices here are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COLUMNS, GROUPS, MARKETS, SCREENERS, card, findsOf, marketOf } from '../core/futuresMarkets.mjs';
import { contractOf, dayOf, hoursOf, levelsOf, marketOpen, newYork, openAt, opensNext, shareAt, volumeBy } from '../core/futuresDay.mjs';
import { averageLine, clockText, digits, dollars, ladder, longer, ofLastDay, percent, priceText, sized, tagsOf, times } from '../ui-radar/src/futview.js';
import * as futures from '../api/futures.mjs';
import { fakeDb, stubFetch } from './helpers.mjs';

const at = (iso) => Date.parse(iso) / 1000, ES = marketOf('ES'), GC = marketOf('gc');
const row = (o = {}) => ({ close: 5010, change_abs: 60, change: 1.2, open: 4955, high: 5030, low: 4940, volume: 150, average_volume_10d_calc: 100, ADR: 80, EMA20: 5000, SMA50: 4900, SMA200: 4800, RSI: 60, ADX: 25, 'High.1M': 5030, 'Low.1M': 4500, price_52_week_high: 5500, price_52_week_low: 4000, 'close[1]': 4950, 'high[1]': 4990, 'low[1]': 4900, open_interest: 9, minmov: 25, pricescale: 100, 'update-time': 1, ...o });

test('every market has its dollars per point, its table row and its kind, once', () => {
  assert.equal(new Set(MARKETS.map((m) => m.key)).size, MARKETS.length); assert.equal(new Set(MARKETS.map((m) => m.tv)).size, MARKETS.length);
  for (const m of MARKETS) { assert.ok(m.point > 0, m.key); assert.ok(GROUPS[m.group], m.key); assert.match(m.tv, /^[A-Z_]+:[A-Z0-9]{2,3}1!$/); assert.ok(m.day[0] < m.day[1]); if (m.micro) { assert.ok(m.micro.point > 0 && m.point > m.micro.point, m.key); assert.equal(Math.round(m.point / m.micro.point * 1e6) / 1e6 % 1, 0, m.key); } }
  assert.equal(marketOf('mes'), ES); assert.equal(marketOf('XX'), null); assert.equal(marketOf(''), null); assert.equal(marketOf(undefined), null);
});

test('a card measures against the normal day; what is missing stays missing', () => {
  const c = card(ES, row()); assert.equal(c.move, 0.75); assert.equal(c.used, 90 / 80); assert.equal(c.busy, 1.5); assert.equal(c.tick, 0.25); assert.equal(c.trend, 'up'); assert.equal(c.edge, 'high'); assert.equal(c.edgeYear, null); assert.equal(c.inside, false); assert.deepEqual(c.before, { high: 4990, low: 4900, close: 4950 }); assert.deepEqual(c.micro, { key: 'MES', point: 5 });
  assert.equal(card(ES, row({ ADR: null })).move, null); assert.equal(card(ES, row({ ADR: 0 })).used, null); assert.equal(card(ES, row({ ADR: null })).edge, null);
  assert.equal(card(ES, row({ SMA200: null })).trend, null); assert.equal(card(ES, row({ SMA50: 4700 })).trend, 'mixed'); assert.equal(card(ES, row({ close: 4000, EMA20: 4100, SMA50: 4200, SMA200: 4300 })).trend, 'down');
  const empty = card(ES, Object.fromEntries(COLUMNS.map((k) => [k, null]))); for (const k of ['price', 'move', 'used', 'busy', 'trend', 'edge', 'edgeYear', 'inside', 'tick']) assert.equal(empty[k], null, k);
  assert.equal(card(ES, row({ high: 4990, low: 4900 })).inside, true); assert.equal(card(ES, row({ 'high[1]': null })).inside, null);
});

test('each ready-made screener keeps its limit and says which way a find points', () => {
  const side = (key, o) => SCREENERS.find((s) => s.key === key).side(card(ES, row(o)));
  assert.equal(side('big-move', { change_abs: 48 }), 'up'); assert.equal(side('big-move', { change_abs: 47.9 }), null); assert.equal(side('big-move', { change_abs: -48 }), 'down'); assert.equal(side('big-move', { change_abs: null }), null);
  assert.equal(side('trend', {}), 'up'); assert.equal(side('trend', { ADX: 19.9 }), null); assert.equal(side('trend', { ADX: null }), null); assert.equal(side('trend', { SMA50: 4700 }), null); assert.equal(side('trend', { close: 4000, EMA20: 4100, SMA50: 4200, SMA200: 4300, ADX: 20 }), 'down');
  assert.equal(side('edge', { 'High.1M': 5030 }), 'up'); assert.equal(side('edge', { 'High.1M': 5030.1 }), null); assert.equal(side('edge', { 'High.1M': 5300, 'Low.1M': 4990 }), 'down');
  assert.equal(side('busy', { volume: 150 }), 'up'); assert.equal(side('busy', { volume: 149 }), null); assert.equal(side('busy', { change_abs: -3 }), 'down'); assert.equal(side('inside', { high: 4980, low: 4910 }), 'flat'); assert.equal(side('inside', {}), null);
  const all = findsOf([card(ES, row()), card(GC, row({ change_abs: -1, volume: 1 }))]); assert.deepEqual(all['big-move'], [{ key: 'ES', side: 'up' }]); assert.deepEqual(Object.keys(all), SCREENERS.map((s) => s.key));
});

test('the futures day runs from 18:00 to 17:00 New York time, over weekends, holidays and both clocks', () => {
  for (const [t, day] of [['2026-12-30T21:59:00Z', '2026-12-30'], ['2026-12-30T22:00:00Z', '2026-12-31'], ['2026-12-30T23:00:00Z', '2026-12-31'], ['2026-12-31T05:30:00Z', '2026-12-31'], ['2026-12-31T23:00:00Z', '2027-01-04'], ['2027-01-02T12:00:00Z', '2027-01-04'], ['2027-01-03T23:30:00Z', '2027-01-04'], ['2026-12-11T22:30:00Z', '2026-12-14'], ['2026-07-14T20:59:00Z', '2026-07-14'], ['2026-07-14T22:00:00Z', '2026-07-15'], ['2027-01-18T15:00:00Z', '2027-01-19']]) assert.equal(dayOf(at(t)), day, t);
  assert.deepEqual(newYork(at('2026-07-14T13:31:20Z')), { day: '2026-07-14', min: 571 }); assert.deepEqual(newYork(at('2026-12-14T04:59:59Z')), { day: '2026-12-13', min: 1439 });
});

test('open or closed, and when it opens again', () => {
  for (const [t, open] of [['2026-12-30T21:59:00Z', true], ['2026-12-30T22:00:00Z', false], ['2026-12-30T22:59:00Z', false], ['2026-12-30T23:00:00Z', true], ['2026-12-11T21:59:00Z', true], ['2026-12-11T23:00:00Z', false], ['2026-12-12T15:00:00Z', false], ['2026-12-13T22:59:00Z', false], ['2026-12-13T23:00:00Z', true], ['2026-12-31T23:30:00Z', false], ['2027-01-01T15:00:00Z', false], ['2026-12-24T23:30:00Z', false], ['2026-12-25T15:00:00Z', false], ['2027-03-26T14:00:00Z', false], ['2027-01-18T15:00:00Z', true]]) assert.equal(openAt(at(t)), open, t);
  assert.equal(opensNext(at('2027-01-01T07:40:00Z')), at('2027-01-03T23:00:00Z')); assert.equal(opensNext(at('2026-12-30T22:10:00Z')), at('2026-12-30T23:00:00Z')); assert.equal(opensNext(at('2026-07-10T21:05:00Z')), at('2026-07-12T22:00:00Z'));
});

test('one market’s own hours: grains pause, cattle has no night, crypto never closes, holidays stop early', () => {
  const m = (k) => marketOf(k), says = (k, t) => marketOpen(m(k), at(t));
  for (const [k, t, open] of [['ZC', '2026-12-30T13:44:00Z', true], ['ZC', '2026-12-30T13:45:00Z', false], ['ZC', '2026-12-30T14:30:00Z', true], ['ZC', '2026-12-30T19:19:00Z', true], ['ZC', '2026-12-30T19:20:00Z', false], ['ZC', '2026-12-31T00:59:00Z', false], ['ZC', '2026-12-31T01:00:00Z', true], ['LE', '2026-12-30T19:04:00Z', true], ['LE', '2026-12-30T19:05:00Z', false], ['LE', '2026-12-31T02:00:00Z', false], ['BTC', '2027-01-01T12:00:00Z', true], ['ES', '2027-01-01T12:00:00Z', false],
    // Martin Luther King Day, Monday 18 January 2027
    ['ES', '2027-01-18T17:59:00Z', true], ['ES', '2027-01-18T18:00:00Z', false], ['ZN', '2027-01-18T18:00:00Z', false], ['CL', '2027-01-18T19:29:00Z', true], ['GC', '2027-01-18T19:30:00Z', false], ['6E', '2027-01-18T21:59:00Z', true], ['ZC', '2027-01-18T02:00:00Z', false], ['ZC', '2027-01-18T15:00:00Z', false], ['ZC', '2027-01-19T01:00:00Z', true], ['ES', '2027-01-18T23:00:00Z', true],
    // a holiday that is a Friday, and the day after Thanksgiving
    ['6E', '2027-06-18T16:59:00Z', true], ['6E', '2027-06-18T17:00:00Z', false], ['ES', '2027-11-26T18:14:00Z', true], ['ES', '2027-11-26T18:15:00Z', false], ['6E', '2027-11-26T19:44:00Z', true], ['6E', '2027-11-26T19:45:00Z', false], ['LE', '2027-11-26T18:05:00Z', false],
    // grains after Independence Day and Thanksgiving
    ['ZC', '2027-07-06T01:00:00Z', false], ['ZC', '2027-07-06T13:30:00Z', true], ['ZC', '2027-11-26T02:00:00Z', false], ['ZC', '2027-11-26T14:30:00Z', true], ['ES', '2027-11-26T02:00:00Z', true]]) assert.equal(says(k, t), open, `${k} ${t}`);
  for (const [k, t, then] of [['ES', '2027-01-18T18:10:00Z', '2027-01-18T23:00:00Z'], ['ZC', '2027-01-16T12:00:00Z', '2027-01-19T01:00:00Z'], ['LE', '2027-01-15T20:00:00Z', '2027-01-19T14:30:00Z'], ['ZC', '2026-12-30T13:50:00Z', '2026-12-30T14:30:00Z'], ['6E', '2027-06-18T17:10:00Z', '2027-06-20T22:00:00Z']]) assert.equal(opensNext(at(t), m(k)), at(then), `${k} ${t}`);
});

test('busy: measured against the volume a market usually has by then, and nothing is said too early', () => {
  // 12 whole days with half of the volume in the half hour of 9:30, and one short day that is left out
  const bars = []; for (let d = 1; d <= 18; d++) { const day = `2026-12-${String(d).padStart(2, '0')}`; if ([0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay())) continue; for (let h = 0; h < (d === 18 ? 8 : 46); h++) { const t = Date.parse(`${day}T05:00:00Z`) / 1000 - 6 * 3600 + h * 1800; bars.push({ t, h: 2, l: 1, v: h === 31 ? 450 : 10 }); } }
  const by = volumeBy(bars), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`); near(by[0], 0); near(by[31], 310 / 900); near(by[32], 760 / 900); near(by[46], 1); near(shareAt(by, at('2026-12-21T14:30:00Z')), 310 / 900); near(shareAt(by, at('2026-12-21T14:45:00Z')), 535 / 900); near(shareAt(by, at('2026-12-21T22:30:00Z')), 1); assert.equal(shareAt(null, 1), null); assert.equal(volumeBy(bars.slice(0, 46 * 8)), null);
  assert.equal(card(ES, row(), 0.5).busy, 3); assert.equal(card(ES, row(), 1).busy, 1.5); assert.equal(card(ES, row(), 0.04).busy, null); assert.equal(card(ES, row({ volume: null }), 0.5).busy, null);
});

const rows = [{ s: 'CME_MINI:ESM2027', root: 'CME_MINI:ES', close: 5060, volume: 900, expiration: 20270617 }, { s: 'CME_MINI:ESH2027', root: 'CME_MINI:ES', close: 5010, volume: 150, expiration: 20270319 }, { s: 'COMEX:GCG2027', root: 'COMEX:GC', close: 5010, volume: 150, expiration: 20270224 }, { s: 'CME_MINI:ES1!', root: 'CME_MINI:ES', close: 5010, volume: 150, expiration: null }];
test('the contract behind a price is the one with the same price and volume; a busier one is named', () => {
  const c = contractOf(ES, rows, card(ES, row())); assert.deepEqual({ ...c, moved: null }, { letter: 'H7', month: 'Mar 2027', last: '2027-03-19', yahoo: 'ESH27.CME', moved: null }); assert.equal(c.moved.month, 'Jun 2027');
  assert.equal(contractOf(ES, rows, card(ES, row({ close: 1 }))).letter, 'M7'); assert.equal(contractOf(ES, rows, card(ES, row({ close: 5060, volume: 900 }))).moved, null); assert.equal(contractOf(GC, rows, card(GC, row())).yahoo, 'GCG27.CMX'); assert.equal(contractOf(marketOf('CL'), rows, card(ES, row())), null);
});

// one futures day in 5-minute candles: the night from 18:00 to 9:30, then the day session
const night = [[0, 5000, 5010, 4990, 5005, 10], [300, 5005, 5020, 5000, 5015, 10]].map(([t, ...x]) => ({ t: at('2026-12-15T23:00:00Z') + t, o: x[0], h: x[1], l: x[2], c: x[3], v: x[4] }));
const session = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ t: at('2026-12-16T14:30:00Z') + i * 300, o: 5015, h: 5030 + i, l: 5012 - i, c: 5016, v: 20 }));
test('levels: night, first half hour, average and week come from the newest day only, and wait until they are complete', () => {
  const before = { t: at('2026-12-14T15:00:00Z'), o: 5100, h: 5200, l: 4800, c: 5100, v: 50 }, last = { ...before, t: at('2026-12-11T15:00:00Z'), h: 9999, l: 1 }, l = levelsOf([last, before, ...night, ...session], ES.day);
  assert.equal(l.day, '2026-12-16'); assert.deepEqual(l.night, { high: 5020, low: 4990 }); assert.deepEqual(l.first, { high: 5035, low: 5007 }); assert.deepEqual(l.week, { high: 5200, low: 4800 }); assert.deepEqual(l.day_, { high: 5036, low: 5006 });
  const all = [...night, ...session], sum = all.reduce((a, b) => a + ((b.h + b.l + b.c) / 3) * b.v, 0) / all.reduce((a, b) => a + b.v, 0); assert.ok(Math.abs(l.average - sum) < 1e-9);
  assert.equal(levelsOf([...night, ...session.slice(0, 5)], ES.day).first, null); assert.deepEqual(levelsOf([...night, ...session.slice(0, 6)], ES.day).first, { high: 5035, low: 5007 }); const early = levelsOf(night, ES.day); assert.equal(early.first, null); assert.equal(early.day_, null); assert.deepEqual(early.night, { high: 5020, low: 4990 }); assert.equal(levelsOf([], ES.day), null); assert.equal(levelsOf(night.map((b) => ({ ...b, v: 0 })), ES.day).average, null);
});

test('hours: the average of each hour, only where ten days are known, from the evening on', () => {
  const bars = []; for (let d = 1; d <= 12; d++) { const day = `2026-12-${String(d).padStart(2, '0')}`; bars.push({ t: at(`${day}T15:00:00Z`), h: 10 + d, l: 10, v: 5 }, { t: at(`${day}T00:00:00Z`), h: 12, l: 10, v: 0 }); if (d < 9) bars.push({ t: at(`${day}T16:00:00Z`), h: 11, l: 10, v: 5 }); bars.push({ t: at(`${day}T17:00:00Z`), h: 10, l: 10, v: 0 }); }
  assert.deepEqual(hoursOf(bars), [{ hour: 19, move: 2, days: 12 }, { hour: 10, move: 6.5, days: 12 }]);
});

test('prices are written on the contract’s own steps, bonds in 32nds, dollars without needless cents', () => {
  assert.deepEqual([0.25, 1, 0.1, 0.005, 0.00005, 0.0000005, 0.025, 5].map(digits), [2, 0, 1, 3, 5, 7, 3, 0]);
  const es = { tick: 0.25, group: 'index' }, zn = { tick: 1 / 64, group: 'rates' }, zt = { tick: 1 / 256, group: 'rates' };
  assert.equal(priceText(7315.5, es), '7,315.50'); assert.equal(priceText(-76, es, true), '−76.00'); assert.equal(priceText(76.1, es, true), '+76.00'); assert.equal(priceText(0, es, true), '0.00'); assert.equal(priceText(null, es), '—'); assert.equal(priceText(0.006173, { tick: 5e-7, group: 'fx' }), '0.0061730');
  assert.equal(priceText(104.859375, zn), "104'27.5"); assert.equal(priceText(104, zn), "104'00"); assert.equal(priceText(-0.953125, zn, true), "−0'30.5"); assert.equal(priceText(103.999, zn), "104'00"); assert.equal(priceText(101.515625, zt), "101'16.5"); assert.equal(priceText(0.27734375, zt), "0'08.875");
  assert.equal(dollars(-380, true), '−$380'); assert.equal(dollars(1379.4, true), '+$1,379'); assert.equal(dollars(1.25), '$1.25'); assert.equal(dollars(5), '$5'); assert.equal(dollars(0), '$0'); assert.equal(dollars(NaN), '—'); assert.equal(percent(-1.028), '−1.03%'); assert.equal(times(-0.63), '0.6×'); assert.equal(times(null), '—'); assert.equal(clockText(-360), '18:00'); assert.equal(clockText(1445), '00:05');
});

test('the dollars are for the chosen contract; a market without a micro stays on its standard one', () => {
  const es = card(ES, row()), zn = card(marketOf('ZN'), row()); assert.deepEqual(sized(es, 'micro'), { key: 'MES', point: 5, kind: 'micro' }); assert.deepEqual(sized(es, 'standard'), { key: 'ES', point: 50, kind: 'standard' }); assert.deepEqual(sized(zn, 'micro'), { key: 'ZN', point: 1000, kind: 'standard' });
  assert.deepEqual(tagsOf(es).map((t) => t[1]), ['Trend up', 'At the month’s high', 'Busy 1.5×']); assert.deepEqual(tagsOf(card(ES, row({ price_52_week_low: 5005, 'High.1M': 5400, volume: 1, SMA200: null }))).map((t) => t.join()), ['down,At the year’s low']);
});

test('longer candles, and an average price that starts anew at 18:00', () => {
  const l = longer([[at('2026-12-16T14:30:00Z'), 1, 5, 1, 2, 10], [at('2026-12-16T14:40:00Z'), 2, 9, 2, 3, 10], [at('2026-12-16T14:45:00Z'), 3, 4, 0, 4, 10]], 15); assert.deepEqual(l, [{ t: at('2026-12-16T14:30:00Z'), o: 1, h: 9, l: 1, c: 3, v: 20 }, { t: at('2026-12-16T14:45:00Z'), o: 3, h: 4, l: 0, c: 4, v: 10 }]);
  const b = [['2026-12-15T21:55:00Z', 30], ['2026-12-15T23:00:00Z', 60], ['2026-12-15T23:05:00Z', 90]].map(([t, p]) => ({ t: at(t), h: p, l: p, c: p, v: 1 })); assert.deepEqual(averageLine(b), [30, null, 75]); assert.equal(ofLastDay(b), 2); assert.equal(ofLastDay([]), 0); assert.deepEqual(averageLine([{ ...b[0], v: 0 }]), [null]);
});

test('the ladder puts every level in its place, joins equal ones and leaves out what is far', () => {
  const c = card(ES, row()), l = ladder(c, { night: { high: 5030, low: 4990 }, first: null, average: 4999.9, week: { high: 5030, low: 4940 } }), now = l.findIndex((r) => r.now);
  assert.equal(l[now].price, 5010); assert.ok(l.every((r, i) => !i || l[i - 1].price >= r.price)); assert.equal(l[0].name, 'High of the month, week and day, Night: high'); assert.equal(l[0].away, 20); assert.ok(l.some((r) => r.name === 'Average price of the day' && r.price === 5000) || l.some((r) => /Average price/.test(r.name))); assert.ok(l.some((r) => r.name === 'Low of the day and week')); assert.ok(!l.some((r) => /year/.test(r.name || ''))); assert.ok(!l.some((r) => /First/.test(r.name || '')));
  const none = ladder(card(ES, row({ ADR: null })), null); assert.ok(none.some((r) => r.name === 'High of the year')); assert.ok(none.length <= 17);
});

// the internet, made up: the table, the single contracts and the candles of one contract
const web = (over = {}) => stubFetch((url, body) => {
  if (url.includes('futures/scan')) { const list = body.symbols ? body.symbols.tickers.filter((s) => s !== over.without).map((s) => ({ s, ...row() })) : over.noContracts ? null : rows; if (!list) return { status: 500, json: {} }; return { json: { data: list.map((r) => ({ s: r.s, d: body.columns.map((k) => r[k] ?? null) })) } }; }
  if (over.noCandles) return { status: 404, json: {} }; const day = /interval=1d/.test(url), t = day ? [at('2026-12-15T05:00:00Z')] : [...night, ...session].map((b) => b.t), q = day ? [{ o: 5000.000122, h: 5040, l: 4980, c: 5010, v: 7 }] : [...night, ...session];
  return { json: { chart: { result: [{ meta: {}, timestamp: t, indicators: { quote: [{ open: q.map((b) => b.o), high: q.map((b) => b.h), low: q.map((b) => b.l), close: q.map((b) => b.c), volume: q.map((b) => b.v) }] } }] } } };
});
const home = (mode = 'personal') => fakeDb({ app_setting: [{ key: 'mode', value: mode }] });
// what is kept for a minute belongs to one test only
const fresh = () => import(`../api/futures.mjs?${Math.random()}`);

test('the list: every market with its contract, the finds and when it opens; only in personal mode', async (t) => {
  const f = web({ without: 'CME:HE1!' }); t.after(f.restore); const api = await fresh(), b = await api.board(home(), { now: Date.parse('2027-01-01T07:40:00Z') });
  assert.equal(b.markets.length, MARKETS.length - 1); assert.deepEqual(b.missing, ['HE']); assert.equal(b.open, false); assert.equal(b.next, at('2027-01-03T23:00:00Z')); assert.equal(b.markets[0].contract.month, 'Mar 2027'); assert.equal(b.markets.find((m) => m.key === 'CL').contract, null); assert.equal(b.finds['big-move'].length, MARKETS.length - 1);
  const asked = f.calls?.length; await api.board(home()); if (asked != null) assert.equal(f.calls.length, asked); await assert.rejects(api.board(home('commercial')), /Personal mode/); await assert.rejects(api.market(home('commercial'), 'ES'), /Personal mode/);
});

test('one market: the candles of its own contract on its own steps, and a page even when something is missing', async (t) => {
  const f = web(); const api = await fresh(), m = await api.market(home(), 'mes', { now: Date.parse('2026-12-16T15:10:00Z') }); f.restore();
  assert.equal(m.card.key, 'ES'); assert.equal(m.source, 'ESH27.CME'); assert.equal(m.bars.length, 9); assert.deepEqual(m.daily[0], [at('2026-12-15T05:00:00Z'), 5000, 5040, 4980, 5010, 7]); assert.equal(m.levels.first.high, 5035); assert.equal(m.open, true); assert.equal(m.next, null); assert.equal(m.last, session.at(-1).t); assert.equal(m.today, '2026-12-16'); await assert.rejects(api.market(home(), 'XYZ'), /not on the list/);
  const g = web({ noContracts: true, noCandles: true }), other = await fresh(), n = await other.market(home(), 'GC'); g.restore(); assert.deepEqual([n.bars, n.daily, n.levels, n.hours, n.last, n.card.contract, n.source], [[], [], null, [], null, null, 'GC=F']);
});
void futures;
