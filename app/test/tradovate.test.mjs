import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as journal from '../api/journal.mjs';
import { home } from '../api/home.mjs';
import { csvRows, num } from '../core/csv.mjs';
import { pointValue, productOf } from '../core/futures.mjs';
import { newYork, placeFees, readFiles, stamp, tradesOf } from '../core/tradovate.mjs';
import { fakeDb } from './helpers.mjs';

const R = 'Asia/Riyadh', NY = 'America/New_York', r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100, cash = (x) => (x < 0 ? `$(${Math.abs(x).toFixed(2)})` : `$${x.toFixed(2)}`);
const local = (ms, zone) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(ms).map((x) => [x.type, x.value])); return `${p.month}/${p.day}/${p.year} ${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}`; };
const HEAD = 'symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration', FEES = 'Account,Transaction ID,Timestamp,Date,Delta,Amount,Cash Change Type,Currency,Contract';
// [contract, buy fill, sell fill, contracts, bought at, sold at, UTC time bought, UTC time sold]
const perf = (rows, zone = R) => [HEAD, ...rows.map(([s, b, x, q, bp, sp, tb, ts]) => [s, -2, 0, 0.25, b, x, q, bp, sp, cash(r2((sp - bp) * q * pointValue(s))), local(Date.parse(tb), zone), local(Date.parse(ts), zone), '3min 2sec'].join(','))].join('\n');
const fees = (rows, zone = R) => [FEES, ...rows.map(([s, t, amount, type = 'Exchange Fee'], i) => ['A1', i, local(Date.parse(t), zone), t.slice(0, 10), cash(-amount), '50000', type, 'USD', s].join(','))].join('\n');
const D = (t, day = '2026-12-29') => `${day}T${t}Z`, one = [['MNQH7', 11, 12, 2, 21000, 21010.5, D('14:32:05'), D('14:40:31')]];

test('futures: the product of a contract and what a point is worth; an unknown one is never guessed', () => {
  assert.deepEqual(['MNQH7', 'MNQH27', 'M2KZ6', '6EH7', 'ES', 'esh7', 'QMF7', 'AAPL', ''].map(productOf), ['MNQ', 'MNQ', 'M2K', '6E', 'ES', 'ES', 'QM', null, null]); assert.deepEqual(['MNQH7', 'NQH7', 'MESH7', 'ESH7', 'M2KH7', 'MGCG7', 'CLG7', 'ABCH7'].map(pointValue), [2, 20, 5, 50, 5, 10, 1000, null]);
});

test('csv: money in brackets is a loss, blank is unknown, and ; or tabs are read too', () => {
  assert.deepEqual(['$41.00', '$(41.00)', '($1,041.50)', '-3', '−3', '', 'x', '0'].map(num), [41, -41, -1041.5, -3, -3, null, null, 0]); assert.deepEqual(csvRows('a;b\r\n"1;0";2\r\n'), [['a', 'b'], ['1;0', '2']]); assert.deepEqual(csvRows('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]); assert.deepEqual(csvRows('a,b;c\n1,2'), [['a', 'b;c'], ['1', '2']]); assert.deepEqual(csvRows('one'), [['one']]);
});

test('tradovate: a time is read as the clock of the chosen zone showed it, in summer and winter', () => {
  const at = (s, z, d) => { const t = stamp(s, z, d); return t == null ? null : new Date(t).toISOString(); };
  assert.equal(at('12/29/2026 17:32:05', R), '2026-12-29T14:32:05.000Z'); assert.equal(at('07/01/2026 09:30:00', NY), '2026-07-01T13:30:00.000Z'); assert.equal(at('12/29/2026 09:30', NY), '2026-12-29T14:30:00.000Z'); assert.equal(at('29/12/2026 17:32:05', R, true), '2026-12-29T14:32:05.000Z');
  assert.equal(at('12/29/2026 5:32:05 PM', R), '2026-12-29T14:32:05.000Z'); assert.equal(at('12/29/2026 12:05:00 AM', 'UTC'), '2026-12-29T00:05:00.000Z'); assert.equal(at('2026-12-29 17:32:05', R), '2026-12-29T14:32:05.000Z'); assert.equal(at('2026-12-29T14:32:05Z', R), '2026-12-29T14:32:05.000Z'); assert.equal(at('2026-12-29 14:32:05+01:00', R), '2026-12-29T13:32:05.000Z');
  assert.equal(at('03/08/2026 04:00:00', NY), '2026-03-08T08:00:00.000Z', 'the night the clocks change'); assert.equal(at('11/01/2026 00:30:00', NY), '2026-11-01T04:30:00.000Z');
  for (const bad of ['', 'soon', '13/45/2026 10:00:00', '02/30/2026 10:00:00', '12/29/2026', '12/29/2026 25:00:00']) assert.equal(at(bad, R), null, bad);
  assert.deepEqual(newYork(Date.parse('2026-12-29T02:10:00Z')), { date: '2026-12-28', time: '21:10', day: 1, min: 1270 });
});

test('tradovate: pieces of one trade are one trade; a turn from long to short is two', () => {
  const go = (rows) => tradesOf(readFiles([perf(rows)], { zones: [R] }).pairs).map((t) => `${t.symbol} ${t.side} ${t.qty} ${t.entry}>${t.exit} ${t.gross}`);
  assert.deepEqual(go(one), ['MNQH7 Long 2 21000>21010.5 42']);
  // bought 1 + 1, sold 2 in one go; then bought again a minute later
  assert.deepEqual(go([['MNQH7', 1, 3, 1, 100, 110, D('14:30:00'), D('14:40:00')], ['MNQH7', 2, 3, 1, 104, 110, D('14:35:00'), D('14:40:00')], ['MNQH7', 4, 5, 1, 111, 109, D('14:41:00'), D('14:42:00')]]), ['MNQH7 Long 2 102>110 32', 'MNQH7 Long 1 111>109 -4']);
  // left in two parts, and entered again before the second part was sold: still one
  assert.deepEqual(go([['ESH7', 1, 2, 1, 6000, 6001, D('14:30:00'), D('14:31:00')], ['ESH7', 1, 4, 1, 6000, 6004, D('14:30:00'), D('14:33:00')], ['ESH7', 3, 5, 1, 6002, 6003, D('14:32:00'), D('14:34:00')]]), ['ESH7 Long 3 6000.6666666667>6002.6666666667 300']);
  // one sell of 3 closes a long of 1 and opens a short of 2
  assert.deepEqual(go([['MESH7', 1, 2, 1, 6000, 6010, D('14:30:00'), D('14:35:00')], ['MESH7', 3, 2, 2, 6004, 6010, D('14:39:00'), D('14:35:00')]]), ['MESH7 Long 1 6000>6010 50', 'MESH7 Short 2 6010>6004 60']);
  // closed in another order than bought: still open until the last one is sold; buys and sells are never mixed in one trade
  assert.deepEqual(go([['ESH7', 1, 6, 1, 10, 16, D('14:00:00'), D('14:50:00')], ['ESH7', 2, 3, 1, 11, 12, D('14:10:00'), D('14:20:00')], ['ESH7', 4, 5, 1, 13, 14, D('14:30:00'), D('14:40:00')]]), ['ESH7 Long 3 11.3333333333>14 400']);
  assert.deepEqual(go([['ESH7', 1, 4, 1, 10, 12, D('14:00:00'), D('14:50:00')], ['ESH7', 3, 2, 1, 11, 14, D('14:20:00'), D('14:10:00')]]), ['ESH7 Long 1 10>12 100', 'ESH7 Short 1 14>11 150']);
  // two contracts at the same time are two trades; the same second is told apart by the number of the fill
  assert.deepEqual(go([['MNQH7', 1, 4, 1, 100, 101, D('14:30:00'), D('14:40:00')], ['MESH7', 2, 3, 1, 50, 51, D('14:31:00'), D('14:32:00')]]), ['MNQH7 Long 1 100>101 2', 'MESH7 Long 1 50>51 5']);
  assert.deepEqual(go([['MNQH7', 1, 2, 1, 100, 101, D('14:30:00'), D('14:40:00')], ['MNQH7', 3, 4, 1, 101, 103, D('14:40:00'), D('14:41:00')], ['MNQH7', 8, 7, 1, 99, 98, D('14:50:00'), D('14:50:00')]]), ['MNQH7 Long 1 100>101 2', 'MNQH7 Long 1 101>103 4', 'MNQH7 Short 1 98>99 -2']);
});

test('tradovate: thousands of random fills, against a plain count of the position', () => {
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = (l) => l[Math.floor(rnd() * l.length)];
  for (let round = 0; round < 60; round++) {
    const symbols = ['MNQH7', 'ESH7', 'MCLG7'].slice(0, 1 + (round % 3)), zone = pick([R, NY, 'America/Chicago', 'UTC']), state = new Map(symbols.map((s) => [s, { open: [], pos: 0 }])), lines = [], money = [], want = [], live = new Map(); let id = 1000, at = Date.parse('2026-12-28T14:30:00Z');
    for (let i = 0; i < 120 + symbols.length; i++) {   // at the end everything still open is closed
      const last = i >= 120, s = last ? symbols[i - 120] : pick(symbols), st = state.get(s), side = st.pos && (last || rnd() < 0.55) ? -Math.sign(st.pos) : pick([1, -1]); let qty = last ? Math.abs(st.pos) : 1 + Math.floor(rnd() * 4); if (!qty) continue;
      if (rnd() > 0.15) at += 1000 * (1 + Math.floor(rnd() * 90)); const px = Math.round((100 + rnd() * 20) * 4) / 4, f = ++id, m = pointValue(s), paid = r2(0.37 * qty); money.push([s, at, paid]);
      let t = live.get(s); const share = (q) => 0.37 * q;
      while (qty > 0 && st.open.length && Math.sign(st.pos) === -side) { const o = st.open[0], q = Math.min(qty, o.q), buy = side > 0 ? { f, px, at } : o, sell = side > 0 ? o : { f, px, at }; lines.push([s, buy.f, sell.f, q, buy.px, sell.px, new Date(buy.at).toISOString(), new Date(sell.at).toISOString()]); t.out += q * px; t.gross += q * (px - o.px) * m * -side; t.fees += share(q); t.to = at; o.q -= q; qty -= q; st.pos += side * q; if (!o.q) st.open.shift(); if (!st.pos) { want.push(t); live.delete(s); t = null; } }
      if (qty > 0) { if (!t) { t = { s, side, in: 0, out: 0, q: 0, gross: 0, fees: 0, from: at }; live.set(s, t); } st.open.push({ f, px, at, q: qty }); st.pos += side * qty; t.q += qty; t.in += qty * px; t.fees += share(qty); }
    }
    const read = readFiles([perf(lines.sort(() => rnd() - 0.5), zone), fees(money.map(([s, t, a]) => [s, new Date(t).toISOString(), a]), zone)], { zone }), got = tradesOf(read.pairs); assert.equal(read.bad.length, 0); assert.equal([...state.values()].every((x) => !x.pos), true, 'everything is sold at the end'); placeFees(got, read.fees);
    const show = (l) => l.sort((a, b) => a.from - b.from || (a.s < b.s ? -1 : 1) || a.to - b.to).map((t) => [t.s, t.side, t.q, t.in.toFixed(6), t.out.toFixed(6), t.gross.toFixed(2), new Date(t.from).toISOString(), new Date(t.to).toISOString()].join(' '));
    assert.deepEqual(show(got.map((t) => ({ s: t.symbol, side: t.side === 'Long' ? 1 : -1, q: t.qty, in: t.entry * t.qty, out: t.exit * t.qty, gross: t.gross, from: t.from, to: t.to }))), show(want), `round ${round}`);
    const all = (l, k) => l.reduce((a, t) => a + t[k], 0); assert.equal(got.every((t) => t.fees != null), true); assert.ok(Math.abs(all(got, 'fees') - all(money.map(([, , a]) => ({ a })), 'a')) < 0.02 * got.length + 0.01, 'every cent of the fees is somewhere');
  }
});

test('tradovate: fees belong to the trade of that second; a part of them is not taken for all', () => {
  const rows = [['MESH7', 1, 2, 1, 6000, 6010, D('14:30:00'), D('14:35:00')], ['MESH7', 3, 2, 2, 6004, 6010, D('14:39:00'), D('14:35:00')], ['MNQH7', 4, 5, 1, 100, 101, D('14:30:00'), D('14:50:00')]], all = [['MESH7', D('14:30:00'), 0.6], ['MESH7', D('14:35:01'), 1.8, 'Commission'], ['MESH7', D('14:39:00'), 1.2], ['MNQH7', D('14:30:00'), 0.5], ['MNQH7', D('14:50:00'), 0.5], ['', D('20:00:00'), 25, 'Fund Transaction']];
  const go = (l) => { const x = readFiles([perf(rows), fees(l)], { zones: [R] }), t = tradesOf(x.pairs), left = placeFees(t, x.fees); return [...t.map((y) => `${y.symbol} ${y.side} ${y.fees}`), left]; };
  assert.deepEqual(go(all), ['MESH7 Long 1.2', 'MNQH7 Long 1', 'MESH7 Short 2.4', 0]); assert.deepEqual(go(all.slice(0, 4)), ['MESH7 Long 1.2', 'MNQH7 Long null', 'MESH7 Short 2.4', 0.5]); assert.deepEqual(go([['MNQH7', D('18:00:00'), 3]]), ['MESH7 Long null', 'MNQH7 Long null', 'MESH7 Short null', 3]);
  assert.deepEqual(go([...all, ['MNQH7', D('09:00:00'), 7], ['MNQH7', D('14:40:00'), 0.25]]), ['MESH7 Long 1.2', 'MNQH7 Long 1.25', 'MESH7 Short 2.4', 7], 'an older fee is not this trade’s, one while it was open is');
});

test('tradovate: wrong lines are refused and said, other files are not taken for this one', () => {
  const lines = perf([...one, ['MNQH7', 13, 14, 1, 21000, 21001, D('15:00:00'), D('15:01:00')], ['MNQH7', 15, 16, 1, 21000, 21002, D('15:02:00'), D('15:03:00')]]).split('\n'); lines[2] = lines[2].replace('$2.00', '$9.00'); lines[3] = lines[3].replace('12/29/2026 18:02:00', 'soon');
  const x = readFiles([lines.join('\n')], { zones: [R] }); assert.deepEqual(x.pairs.map((p) => p.key), ['11-12']); assert.deepEqual(x.bad, [{ line: 3, why: 'the result does not fit the prices' }, { line: 4, why: 'a time' }]);
  assert.deepEqual(readFiles(['symbol,side,qty\nA,Long,1', '']).unknown, ['symbol, side, qty', 'an empty file']);
  // a contract that is not in the list: its value comes from the broker's dollars
  const odd = [HEAD, 'ABCH7,-2,0,1,1,2,2,100,103,$42.00,12/29/2026 17:30:00,12/29/2026 17:31:00,1min', 'ABCH7,-2,0,1,3,4,1,100,100,$0.00,12/29/2026 17:32:00,12/29/2026 17:33:00,1min'].join('\n'), y = readFiles([odd], { zones: [R] }); assert.equal(y.worth.get('ABCH7'), 7); assert.equal(y.pairs.length, 2);
  // the names of the page itself, and no numbers of fills: two equal lines are two, but only within one file
  const page = 'Symbol,Qty,Buy Price,Buy Time,Duration,Sell Time,Sell Price,P&L', row = 'MNQH7,1,100.00,12/29/2026 17:32:05,1min,12/29/2026 17:33:05,101.00,$2.00', twice = [page, row, row].join('\n'), same = (l) => readFiles(l, { zones: [R] }).pairs.map((p) => p.key);
  assert.equal(new Set(same([twice])).size, 2); assert.equal(new Set(same([twice, twice])).size, 2); assert.deepEqual(tradesOf(readFiles([twice], { zones: [R] }).pairs).map((t) => [t.side, t.qty, t.gross]), [['Long', 2, 4]]);
  // the names of the other report
  const pos = 'Position ID,Timestamp,Net Pos,Account,Contract,Product,Pair ID,Buy Fill ID,Sell Fill ID,Paired Qty,Buy Price,Sell Price,P/L,Currency,Bought Timestamp,Sold Timestamp\n1,x,0,A1,MNQH7,MNQ,5,11,12,2,21000.00,21010.50,42.00,USD,12/29/2026 17:32:05,12/29/2026 17:40:31'; assert.deepEqual(tradesOf(readFiles([pos], { zones: [R] }).pairs), tradesOf(readFiles([perf(one)], { zones: [R] }).pairs).map((t) => ({ ...t, pairs: t.pairs })));
});

test('tradovate: the time zone is the first in which no trade falls into the hours when the exchange is shut', () => {
  const night = [['MNQH7', 1, 2, 1, 100, 101, '2026-12-28T23:10:00Z', '2026-12-28T23:12:00Z'], ['MNQH7', 3, 4, 1, 100, 101, '2026-12-29T15:00:00Z', '2026-12-29T15:12:00Z']];   // 18:10 in New York: just open again
  assert.equal(readFiles([perf(night, NY)], { zones: [R, NY] }).zone, R, 'both fit: the first'); const evening = [['MNQH7', 1, 2, 1, 100, 101, '2026-12-29T00:30:00Z', '2026-12-29T00:40:00Z']];   // 19:30 in New York, read as Riyadh time: 11:30 there
  assert.equal(readFiles([perf(evening, NY)], { zones: [R, NY] }).odd, 0); const late = [['MNQH7', 1, 2, 1, 100, 101, '2027-01-04T06:30:00Z', '2027-01-04T06:40:00Z']];   // Monday 01:30 in New York = Sunday 17:30 there when read as Riyadh time
  const shut = (t, s = 'MNQH7') => readFiles([perf([[s, 1, 2, 1, 100, 101, t, t]], NY)], { zone: NY }).odd; assert.deepEqual(['2026-12-29T21:59:00Z', '2026-12-29T22:00:00Z', '2026-12-29T22:59:59Z', '2026-12-29T23:00:00Z', '2027-01-01T21:59:00Z', '2027-01-01T22:00:00Z', '2027-01-02T15:00:00Z', '2027-01-03T22:59:00Z', '2027-01-03T23:00:00Z'].map((t) => shut(t)), [0, 1, 1, 0, 0, 1, 1, 1, 0]); assert.equal(shut('2027-01-02T15:00:00Z', 'MBTF7'), 0, 'crypto also trades at the weekend');
  const x = readFiles([perf(late, NY)], { zones: [R, NY] }); assert.deepEqual([x.zone, x.odd], [NY, 0]); assert.equal(readFiles([perf(late, NY)], { zone: R }).odd, 1);
});

const trades = (db) => db.tables.trade.filter((t) => t.account === 'Tradovate').sort((a, b) => (a.date + a.entry_time < b.date + b.entry_time ? -1 : 1)), slim = (t) => [t.id, t.symbol, t.side, t.qty, t.gross, t.fees, t.net, t.date, t.entry_time, t.exit_time, t.tags.join()].join(' ');
const load = (db, files, o = {}) => journal.importTradovate(db, 'me', { files, zones: [R, NY], ...o });

test('journal: a Tradovate file is shown first, saved once, and completed later', async () => {
  const db = fakeDb({ trade: [{ id: 'TD-1007', owner_id: 'me', symbol: 'META', side: 'Long', asset_type: 'stock', qty: 10, entry: 600, exit: 620, net: 199.7, date: '2026-10-20', status: 'Closed', account: 'Manual / CSV', batch: null }] }), first = perf(one);
  const look = await load(db, [first]); assert.deepEqual([look.saved, look.added, look.same, look.trades, look.contracts, look.gross, look.net, look.noFees, look.zone, look.list[0].entryTime], [false, 1, 0, 1, 2, 42, 42, 1, R, '09:32']); assert.equal(db.tables.trade.length, 1, 'looking saves nothing'); assert.equal((db.tables.journal_account || []).length, 0);
  await load(db, [first], { save: true }); assert.deepEqual(trades(db).map(slim), ['TD-1008 MNQH7 Long 2 42 0 42 2026-12-29 09:32 09:40 fees missing']); const t = trades(db)[0]; assert.deepEqual([t.asset_type, t.mult, t.duration, t.source, t.owner_id], ['future', 2, 8, 'Tradovate file', 'me']); assert.equal(db.tables.journal_account[0].name, 'Tradovate');
  const again = await load(db, [first], { save: true }); assert.deepEqual([again.added, again.changed, again.same], [0, 0, 1]); assert.equal(trades(db).length, 1);
  // the user writes a stop, a Playbook and a note; then the fees come, alone
  await journal.updateTrade(db, 'TD-1008', { stop: 20990, notes: 'late', setup: 'VWAP pullback', links: { playbook: { id: 'p', name: 'Plan' } } }); assert.deepEqual([trades(db)[0].gross, trades(db)[0].initial_risk, trades(db)[0].links.fills.length, trades(db)[0].links.playbook.id], [42, 40, 1, 'p']);
  const money = fees([['MNQH7', D('14:32:05'), 1.24], ['MNQH7', D('14:40:31'), 1.24]]), f = await load(db, [money], { save: true }); assert.deepEqual([f.added, f.changed, f.hasFees, f.noFees, f.feesLeft], [0, 1, true, 0, 0]);
  const u = trades(db)[0]; assert.equal(slim(u), 'TD-1008 MNQH7 Long 2 42 2.48 39.52 2026-12-29 09:32 09:40 '); assert.deepEqual([u.notes, u.setup, u.stop, u.links.playbook.id, u.r], ['late', 'VWAP pullback', 20990, 'p', 0.988]); assert.equal((await load(db, [first])).same, 1, 'known fees stay when a file without fees comes again'); assert.equal((await load(db, [first, money])).same, 1);
  // three times half a tick: the broker rounds every line to a cent, and a note does not change its dollars; typed fees are known fees
  const zn = fakeDb({}), z = [[1, 2], [3, 4], [5, 6]].map(([i, j], k) => ['ZNH7', i, j, 1, 110, 110.015625, D(`15:0${k}:00`), D(`15:1${k}:00`)]); await load(zn, [perf(z)], { save: true }); const cents = trades(zn)[0].gross; await journal.updateTrade(zn, 'TD-1001', { notes: 'x', fees: 0 }); assert.deepEqual([cents, trades(zn)[0].gross, trades(zn)[0].tags], [46.89, 46.89, ['fees missing']]);
  await journal.updateTrade(zn, 'TD-1001', { fees: 4.5 }); assert.deepEqual([trades(zn)[0].net, trades(zn)[0].tags], [42.39, []]); assert.equal((await load(zn, [perf(z)])).same, 1); await journal.updateTrade(zn, 'TD-1001', { exit: 110.5 }); assert.equal(trades(zn)[0].gross, 1500, 'a corrected exit counts');
  // the page gets the fills apart from the links
  const [shown] = (await journal.trades(db)).filter((x) => x.account === 'Tradovate'); assert.deepEqual(shown.links, { playbook: { id: 'p', name: 'Plan' }, strategy: null, screener: null, event: null, plan: null }); assert.equal(shown.fills[0][0], '11-12');
  assert.equal(db.tables.trade.find((x) => x.id === 'TD-1007').net, 199.7, 'other trades are never touched');
});

test('journal: a trade cut in two by the dates of a file becomes whole; the wrong time zone is put right', async () => {
  const a = ['ESH7', 1, 2, 1, 6000, 6001, D('20:30:00'), D('20:40:00')], b = ['ESH7', 1, 3, 1, 6000, 6005, D('20:30:00'), D('15:00:00', '2026-12-30')], c = ['ESH7', 5, 6, 1, 6000, 6002, D('16:00:00', '2026-12-30'), D('16:01:00', '2026-12-30')], db = fakeDb({});
  await load(db, [perf([a])], { save: true }); db.tables.trade[0].notes = 'mine'; const x = await load(db, [perf([a, b, c])], { save: true }); assert.deepEqual([x.added, x.changed, x.same], [1, 1, 0]); assert.deepEqual(trades(db).map((t) => [t.id, t.qty, t.gross, t.exit_date, t.notes]), [['TD-1001', 2, 300, '2026-12-30', 'mine'], ['TD-1002', 1, 100, '2026-12-30', '']]);
  const wrong = await load(db, [perf([a, b, c])], { zone: NY, save: true }); assert.equal(wrong.changed, 2); assert.deepEqual(trades(db).map((t) => t.entry_time), ['23:30', '19:00']); await load(db, [perf([a, b, c])], { zone: R, save: true }); assert.deepEqual(trades(db).map((t) => t.entry_time), ['15:30', '11:00']); assert.equal(db.tables.trade.length, 2);
  // the fees of the first part are not the fees of the whole
  const grown = fakeDb({}); await load(grown, [perf([a]), fees([['ESH7', D('20:30:00'), 2], ['ESH7', D('20:40:00'), 2]])], { save: true }); assert.equal(slim(trades(grown)[0]).slice(-1), ' '); const g2 = await load(grown, [perf([a, b])], { save: true }); assert.deepEqual([g2.noFees, trades(grown)[0].fees, trades(grown)[0].net, trades(grown)[0].tags], [1, 0, 300, ['fees missing']]);
  // the middle came last: two trades kept so far were one
  const gap = fakeDb({}), l = [['ESH7', 1, 3, 1, 10, 11, D('14:00:00'), D('14:10:00')], ['ESH7', 2, 5, 1, 12, 13, D('14:05:00'), D('14:30:00')], ['ESH7', 4, 6, 1, 12, 14, D('14:20:00'), D('14:40:00')]]; await load(gap, [perf([l[0], l[2]])], { save: true }); gap.tables.trade.forEach((t, i) => { t.notes = `n${i}`; }); await load(gap, [perf([l[1]])], { save: true }); assert.deepEqual(trades(gap).map((t) => [t.id, t.qty, t.gross, t.notes]), [['TD-1001', 3, 200, 'n0\nn1']]);
});

test('journal: fees typed per contract, and what cannot be read', async () => {
  const db = fakeDb({}), x = await load(db, [perf(one)], { perContract: '1.5', save: true }); assert.deepEqual([x.fees, x.net, x.noFees], [3, 39, 0]); assert.equal(slim(trades(db)[0]), 'TD-1001 MNQH7 Long 2 42 3 39 2026-12-29 09:32 09:40 '); assert.equal((await load(db, [perf(one)])).same, 1);
  const paid = fees([['MNQH7', D('14:32:05'), 1.24], ['MNQH7', D('14:40:31'), 1.24]]), real = fakeDb({}); await load(real, [perf(one), paid], { save: true }); assert.equal((await load(real, [perf(one)], { perContract: '9' })).fees, 2.48, 'typed fees never replace the real ones'); await load(db, [paid], { save: true }); assert.equal(trades(db)[0].fees, 2.48, 'but the real ones replace typed fees');
  await assert.rejects(load(db, []), /choose a file/); await assert.rejects(load(db, [perf(one)], { perContract: 'x' }), /per contract/); await assert.rejects(load(db, [perf(one)], { zone: 'Mars/City' }), /time zone/); await assert.rejects(load(db, [fees([['MNQH7', D('14:32:05'), 1]]) + '\nA2,9,12/29/2026 17:32:05,x,-1,1,Exchange Fee,USD,MNQH7']), /2 accounts/);
  const none = await load(db, ['hello,world\n1,2']); assert.deepEqual([none.trades, none.unknown.length], [0, 1]);
});

test('journal: only the examples go when the examples are removed; a future by hand uses its own value', async () => {
  const db = fakeDb({}); await journal.loadSamples(db, 'me'); const seeds = db.tables.trade.length, es = db.tables.trade.find((t) => t.symbol === 'ES'); assert.deepEqual([es.mult, es.gross], [50, 1150]); await load(db, [perf(one)], { save: true }); db.tables.day_note.push({ owner_id: 'me', day: '2026-12-29', note: 'mine' });
  assert.equal((await home(db, { now: new Date('2026-12-29T18:00:00Z') })).journal.today.net, 42, 'on the home page too'); assert.deepEqual(await journal.removeExamples(db, 'me'), { removed: seeds }); assert.deepEqual(db.tables.trade.map((t) => t.symbol), ['MNQH7']); assert.deepEqual(db.tables.day_note.map((x) => x.note), ['mine']); assert.deepEqual(db.tables.journal_account.map((x) => x.name).sort(), ['Manual / CSV', 'Tradovate']);
  for (const again of [journal.loadSamples, journal.reset]) await assert.rejects(again(db, 'me'), /your own trades/); assert.equal(db.tables.trade.length, 1, 'the examples never replace real trades');
  const hand = await journal.addTrade(db, 'me', { symbol: 'MNQH7', side: 'Long', assetType: 'future', qty: 1, entry: 100, exit: 110, fees: 1, date: '2026-12-29' }); assert.deepEqual([hand.mult, hand.gross, hand.net], [2, 20, 19]); await assert.rejects(journal.addTrade(db, 'me', { symbol: 'WHAT', assetType: 'future', qty: 1, entry: 1, exit: 2 }), /not known/);
});
