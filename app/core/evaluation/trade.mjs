// Screener Evaluation — what a find gave after costs, in two ways.
// heldTrade: in at the entry, out at the end of the holding time. No stop and no target. The answers read only this one:
// a screener is judged by what its stocks did, not by one way of trading them.
// referenceTrade: target 1.5 U, stop 1 U, else sold at the end of the period. A description beside the answers, never part
// of one, not advice and not your strategy. Results are in R: 1 R = what the trade risks between entry and stop.
//   a bar that opens past a level is filled at that open, better or worse
//   a bar that touches both levels has an unknown order: the stop counts first, and the case is
//   marked, with the kinder answer beside it
// Costs are never assumed to be zero: every trade needs a stated cost and where it came from.
//   costs = { roundTripPct, source, borrow: { records: [...] } }
// borrow is for shorts: the daily records of borrow.mjs. Saying "verified" is worth nothing; without
// a record for this stock and every day held, the result is a price-only simulation.
import { checkBorrow } from './borrow.mjs';
import { METHOD } from './method.mjs';

export const PRICE_ONLY = 'Price-only short simulation: borrowing not verified';
export function statedCosts(side, costs) {
  if (side !== 'long' && side !== 'short') throw new Error('a trade is long or short');
  if (!costs || !Number.isFinite(costs.roundTripPct) || costs.roundTripPct < 0 || !costs.source) throw new Error(`the ${side} trade needs a stated cost and its source`);
  if (side === 'short' && !Array.isArray(costs.borrow?.records)) throw new Error('the short trade needs its borrow records, even if there are none');
  return costs;
}

// A short must be borrowed on every day held, so its fee and its proof cover the whole hold.
export function heldTrade({ side, entry, steps, costs, at = null, method = METHOD }) {
  const cost = statedCosts(side, costs), price = steps?.at(-1)?.c; if (!(entry > 0) || !(price > 0)) return { status: 'no-trade' };
  const held = [...new Set(steps.map((s) => s.day))], borrow = side === 'short' ? checkBorrow({ at, price: entry, held, records: cost.borrow.records }, method) : null, paid = (cost.roundTripPct + (borrow?.feePct || 0)) / 100, gross = (side === 'short' ? -1 : 1) * (price - entry) / entry;
  return { status: 'ok', side, entry, held, exit: 'time', price, gross, net: gross - paid, costPct: 100 * paid, costSource: cost.source, borrow, label: borrow?.status === 'unverified' ? PRICE_ONLY : null };
}

// steps: as in movement.mjs, plus `day` = the session of each step; at: { symbol, session, minute }. Both are needed for a short.
export function referenceTrade({ side, entry, steps, U, costs, at = null, method = METHOD, profile = method.trade.primary }) {
  const cost = statedCosts(side, costs);
  if (!(entry > 0) || !(U > 0) || !steps?.length) return { status: 'no-trade' };
  const d = side === 'short' ? -1 : 1, target = entry * Math.exp(d * profile[0] * U), stop = entry * Math.exp(-d * profile[1] * U), risk = Math.abs(entry - stop) / entry;
  const past = (price, level, dir) => (dir > 0 ? price >= level : price <= level);
  const close = (price, exit, s, kinder = null) => {
    const held = [...new Set(steps.slice(0, steps.indexOf(s) + 1).map((x) => x.day))], borrow = side === 'short' ? checkBorrow({ at, price: entry, held, records: cost.borrow.records }, method) : null;
    const paid = (cost.roundTripPct + (borrow?.feePct || 0)) / 100, net = (p) => d * (p - entry) / entry - paid, r = net(price) / risk;
    return { status: 'ok', side, entry, held, exit, at: s.at, price, target, stop, gross: d * (price - entry) / entry, net: net(price), r, costPct: 100 * paid, costR: paid / risk, costSource: cost.source, ambiguous: kinder != null, kinderR: kinder != null ? net(kinder) / risk : r, borrow, label: borrow?.status === 'unverified' ? PRICE_ONLY : null };
  };
  for (const s of steps) {
    if (past(s.o, stop, -d)) return close(s.o, 'stop', s);
    if (past(s.o, target, d)) return close(s.o, 'target', s);
    const hitStop = d > 0 ? s.l <= stop : s.h >= stop, hitTarget = d > 0 ? s.h >= target : s.l <= target;
    if (hitStop) return close(stop, 'stop', s, hitTarget ? target : null);
    if (hitTarget) return close(target, 'target', s);
  }
  return close(steps.at(-1).c, 'time', steps.at(-1));
}
