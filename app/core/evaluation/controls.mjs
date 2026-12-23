// Screener Evaluation — similar stocks the screener did NOT pick, at the same moment.
// universe: every stock that could have been picked that session, as known BEFORE it:
//   { symbol, asOf, price, dollarVol, volatility, marketCap?, sector? }
// It must be a list from that day. Today's list would leave out companies that have since
// disappeared, so a row without a date, or dated on or after the session, is refused.
import { METHOD } from './method.mjs';

// ignore: what the screener itself looks for. Matching on it would hide the thing being tested.
export function matchControls(event, universe, { picked, ignore = [], method = METHOD } = {}) {
  if (!(picked instanceof Set)) throw new Error('the stocks this screener picked that session are needed');
  if (universe.some((u) => !u.asOf || !(u.asOf < event.session))) throw new Error('controls must come from a list dated before the session');
  const { calipers, wanted, required } = method.controls, dims = Object.keys(calipers).filter((k) => !ignore.includes(k) && event[k] > 0), lacking = required.filter((k) => !ignore.includes(k) && !(event[k] > 0));
  if (lacking.length) return { status: 'unmatched', why: `unknown ${lacking.join(', ')}`, controls: [] };
  const useSector = !ignore.includes('sector') && event.sector, out = [];
  for (const u of universe) {
    if (u.symbol === event.symbol || picked.has(u.symbol) || (useSector && u.sector && u.sector !== event.sector)) continue;
    let sum = 0, n = 0, fits = true;
    for (const k of dims) {
      if (!(u[k] > 0)) { if (required.includes(k)) { fits = false; break; } continue; }
      const x = Math.abs(Math.log(u[k] / event[k])) / calipers[k]; if (x > 1) { fits = false; break; } sum += x * x; n++;
    }
    if (fits && n) out.push({ symbol: u.symbol, distance: Math.sqrt(sum / n), matchedOn: n });
  }
  out.sort((a, b) => a.distance - b.distance || (a.symbol < b.symbol ? -1 : 1));
  return out.length ? { status: 'ok', controls: out.slice(0, wanted), available: out.length, on: [...dims, ...(useSector ? ['sector'] : [])] } : { status: 'unmatched', why: 'no similar stock', controls: [] };
}

// How alike the two groups are, per measure: the average gap in units of its caliper. 0 is perfect.
export function balance(pairs, { calipers } = METHOD.controls) {
  return Object.fromEntries(Object.keys(calipers).map((k) => { const d = pairs.filter((p) => p.event[k] > 0 && p.controls.length && p.controls.every((c) => c[k] > 0)).map((p) => p.controls.reduce((s, c) => s + Math.log(p.event[k] / c[k]), 0) / p.controls.length / calipers[k]); return [k, d.length ? d.reduce((a, b) => a + b, 0) / d.length : null]; }));
}
