// Screener Evaluation — the reference trade: one fixed yardstick, the same for every screener.
// Target 1.5 U, stop 1 U, else sold at the end of the period. It is not advice and not your
// strategy. Results are in R: 1 R = what the trade risks between entry and stop.
//   a bar that opens past a level is filled at that open, better or worse
//   a bar that touches both levels has an unknown order: the stop counts first, and the case is
//   marked, with the kinder answer beside it
import { METHOD } from './method.mjs';

export function referenceTrade({ side, entry, steps, U, costPct = 0, profile = METHOD.trade.primary }) {
  if (!(entry > 0) || !(U > 0) || !steps?.length) return { status: 'no-trade' };
  const d = side === 'short' ? -1 : 1, target = entry * Math.exp(d * profile[0] * U), stop = entry * Math.exp(-d * profile[1] * U), risk = Math.abs(entry - stop) / entry;
  const past = (price, level, dir) => (dir > 0 ? price >= level : price <= level);
  const close = (price, exit, at, kinder = null) => {
    const net = (p) => d * (p - entry) / entry - costPct / 100, r = net(price) / risk;
    return { status: 'ok', side, exit, at, price, target, stop, gross: d * (price - entry) / entry, net: net(price), r, costR: costPct / 100 / risk, ambiguous: kinder != null, kinderR: kinder != null ? net(kinder) / risk : r, borrow: side === 'short' ? 'unverified' : null };
  };
  for (const s of steps) {
    if (past(s.o, stop, -d)) return close(s.o, 'stop', s.at);
    if (past(s.o, target, d)) return close(s.o, 'target', s.at);
    const hitStop = d > 0 ? s.l <= stop : s.h >= stop, hitTarget = d > 0 ? s.h >= target : s.l <= target;
    if (hitStop) return close(stop, 'stop', s.at, hitTarget ? target : null);
    if (hitTarget) return close(target, 'target', s.at);
  }
  return close(steps.at(-1).c, 'time', steps.at(-1).at);
}
