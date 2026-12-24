// Screener Evaluation — the reference trade: one fixed yardstick, the same for every screener.
// Target 1.5 U, stop 1 U, else sold at the end of the period. It is not advice and not your
// strategy. Results are in R: 1 R = what the trade risks between entry and stop.
//   a bar that opens past a level is filled at that open, better or worse
//   a bar that touches both levels has an unknown order: the stop counts first, and the case is
//   marked, with the kinder answer beside it
// Costs are never assumed to be zero: every trade needs a stated cost and where it came from.
//   costs = { roundTripPct, source, borrow: { status: 'verified' | 'unverified', feePctPerYear, source } }
// borrow is for shorts: could the shares be borrowed, and at what yearly fee? Until both are
// verified the result is a price-only simulation and a short can never be called Good.
import { METHOD } from './method.mjs';

export function statedCosts(side, costs) {
  if (side !== 'long' && side !== 'short') throw new Error('a trade is long or short');
  if (!costs || !Number.isFinite(costs.roundTripPct) || costs.roundTripPct < 0 || !costs.source) throw new Error(`the ${side} trade needs a stated cost and its source`);
  if (side === 'long') return { roundTripPct: costs.roundTripPct, source: costs.source, borrow: null, feePctPerYear: 0 };
  const b = costs.borrow; if (!b || !['verified', 'unverified'].includes(b.status)) throw new Error('the short trade must say whether borrowing was verified');
  const verified = b.status === 'verified'; if (verified && !(Number.isFinite(b.feePctPerYear) && b.feePctPerYear >= 0 && b.source)) throw new Error('verified borrowing needs its yearly fee and its source');
  return { roundTripPct: costs.roundTripPct, source: costs.source, borrow: b.status, feePctPerYear: Number.isFinite(b.feePctPerYear) ? b.feePctPerYear : 0, borrowSource: b.source || null };
}

// steps: as in movement.mjs, plus `days` = calendar days since the entry, for the borrow fee
export function referenceTrade({ side, entry, steps, U, costs, profile = METHOD.trade.primary }) {
  const cost = statedCosts(side, costs);
  if (!(entry > 0) || !(U > 0) || !steps?.length) return { status: 'no-trade' };
  const d = side === 'short' ? -1 : 1, target = entry * Math.exp(d * profile[0] * U), stop = entry * Math.exp(-d * profile[1] * U), risk = Math.abs(entry - stop) / entry;
  const past = (price, level, dir) => (dir > 0 ? price >= level : price <= level);
  const close = (price, exit, s, kinder = null) => {
    if (cost.feePctPerYear > 0 && !Number.isFinite(s.days)) throw new Error('the borrow fee needs the days held');
    const paid = cost.roundTripPct / 100 + cost.feePctPerYear / 100 * (s.days || 0) / 360, net = (p) => d * (p - entry) / entry - paid, r = net(price) / risk;
    return { status: 'ok', side, exit, at: s.at, price, target, stop, gross: d * (price - entry) / entry, net: net(price), r, costPct: 100 * paid, costR: paid / risk, costSource: cost.source, ambiguous: kinder != null, kinderR: kinder != null ? net(kinder) / risk : r, borrow: cost.borrow, label: cost.borrow === 'unverified' ? 'Price-only short simulation: borrowing not verified' : null };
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
