// A futures trade written down by hand: the dollars of its points, the usual fee, and its own place in the filters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as journal from '../api/journal.mjs';
import { isMicro, usualFees } from '../core/futures.mjs';
import { DEFAULT_FILTERS, filtered, kindsIn, price } from '../ui/src/lib.js';
import { fakeDb } from './helpers.mjs';

const add = (db, x) => journal.addTrade(db, 'me', { side: 'Long', assetType: 'future', date: '2026-12-29', ...x });

test('small and full contracts, and what one costs there and back', () => {
  for (const c of ['MES', 'MNQH7', 'M2KH7', 'MGCG7', 'SILH7', 'MHGH7', 'M6EH7', 'MBTF7', 'MCLG7']) assert.equal(isMicro(c), true, c);
  for (const c of ['ES', 'NQH7', 'SIH7', '6EH7', 'CLG7', 'ZCH7', 'BTCF7', 'XX', '']) assert.equal(isMicro(c), false, c);
  assert.equal(usualFees('MESH7', 2), 3.8); assert.equal(usualFees('ESH7', 1), 5.8);
});

test('the dollars: points × contracts × dollars a point, minus the fee that was given or the usual one', async () => {
  const db = fakeDb({}), t = await add(db, { symbol: 'mesh7', qty: 2, entry: 7000, exit: 7010, stop: 6995 });
  assert.deepEqual([t.symbol, t.mult, t.gross, t.fees, t.net, t.initialRisk, t.r], ['MESH7', 5, 100, 3.8, 96.2, 50, 1.924]);
  const s = await add(db, { symbol: 'ESH7', side: 'Short', qty: 1, entry: 7000, exit: 7004, fees: 4.5 }); assert.deepEqual([s.mult, s.gross, s.fees, s.net], [50, -200, 4.5, -204.5]);
  await assert.rejects(add(db, { symbol: 'NVDA', qty: 1, entry: 100, exit: 101 }), /not known/);
  const stock = await add(db, { symbol: 'NVDA', assetType: 'stock', qty: 10, entry: 100, exit: 101 }); assert.deepEqual([stock.gross, stock.fees, stock.net], [10, 0.3, 9.7]);
});

test('a future that is closed later gets the usual fee, a typed fee stays', async () => {
  const db = fakeDb({}), t = await add(db, { symbol: 'MNQH7', qty: 1, entry: 25000 }); assert.deepEqual([t.status, t.fees], ['Open', 0]);
  const c = await journal.updateTrade(db, t.id, { exit: 25010, fees: 0 }); assert.deepEqual([c.status, c.gross, c.fees, c.net], ['Closed', 20, 1.9, 18.1]);
  const u = await add(db, { symbol: 'MNQH7', qty: 1, entry: 25000 }), d = await journal.updateTrade(db, u.id, { exit: 25010, fees: 1.24 }); assert.deepEqual([d.fees, d.net], [1.24, 18.76]);
  const v = await add(db, { symbol: 'NVDA', assetType: 'stock', qty: 10, entry: 100 }), e = await journal.updateTrade(db, v.id, { exit: 101, fees: 0 }); assert.deepEqual([e.fees, e.net], [0, 10]);
});

test('the lists: stocks and futures can be looked at apart, and a futures price is points, not dollars', () => {
  const list = [{ assetType: 'stock', symbol: 'NVDA' }, { assetType: 'future', symbol: 'MESH7' }], see = (kind) => filtered(list, { ...DEFAULT_FILTERS, kind }).map((t) => t.symbol);
  assert.deepEqual([see('all'), see('stock'), see('future')], [['NVDA', 'MESH7'], ['NVDA'], ['MESH7']]); assert.deepEqual(filtered(list, { period: 'all', account: 'all', setup: 'all', symbol: '' }).length, 2);
  assert.deepEqual([kindsIn(list), kindsIn(list.slice(0, 1))], [['stock', 'future'], ['stock']]);
  assert.deepEqual([price('future', 25310.25), price('future', 7000), price('future', 1.05765), price('future', 0.0061735), price('future', 55.65), price('stock', 620), price('stock', 3.1)], ['25,310.25', '7,000.00', '1.05765', '0.0061735', '55.65', '$620.00', '$3.1000']);
});
