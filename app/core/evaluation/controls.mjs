// Screener Evaluation — similar stocks the screener did NOT pick, at the same moment.
//
// Matched ONLY on background facts known before the session: price, dollars traded, volatility,
// company size, sector. Never on what the screener looks for: if volume surges are the idea under
// test, controls that also surge would hide the very thing we want to measure. Each screener must
// therefore say what it tests, and the report proves the two groups still differ in it.
//
// universe: every stock that could have been picked that session, as known BEFORE it:
//   { symbol, asOf, price, dollarVol, volatility, marketCap?, sector }
// It must be a list from that day. Today's list would leave out companies that have since
// disappeared, so a row without a date, or dated on or after the session, is refused.
import { METHOD } from './method.mjs';

// What each built-in screener is testing, from its rules in core/screeners.mjs. `drop` = background
// facts that are part of the idea and so must not be matched. A screener you built yourself has to
// be described the same way before it can be evaluated.
export const TESTS = {
  'trend-leaders': { feature: 'relativeVolume', idea: 'an uptrend today with volume at least 1.5 times normal', drop: [] },
  'premarket-movers': { feature: 'premarketVolume', idea: 'heavy trading before the open', drop: [] },
  'volume-surges': { feature: 'relativeVolume', idea: 'volume at least 10 times normal', drop: [] },
  'ma-stack-breakout': { feature: 'toMonthHigh', idea: 'price breaking its 1-month high', drop: [] },
  'growth-pullback': { feature: 'epsGrowth', idea: 'fast growing companies pulling back', drop: [] },
};
const KNOWN = [...Object.keys(METHOD.controls.calipers), 'sector'];

export function matchControls(event, universe, { picked, tests, method = METHOD } = {}) {
  if (!(picked instanceof Set)) throw new Error('the stocks this screener picked that session are needed');
  if (!tests?.feature || !Array.isArray(tests.drop)) throw new Error('say what this screener tests before choosing its controls');
  if (KNOWN.includes(tests.feature) && !tests.drop.includes(tests.feature)) throw new Error(`${tests.feature} is what this screener tests, so it cannot be matched on`);
  if (tests.drop.some((k) => !KNOWN.includes(k))) throw new Error('unknown measure');
  if (!event.asOf || !(event.asOf < event.session)) throw new Error('the find’s own background facts must also be from before the session: today’s volume may be the very thing under test');
  if (universe.some((u) => !u.asOf || !(u.asOf < event.session))) throw new Error('controls must come from a list dated before the session');
  const { calipers, wanted, fewest, sameSector } = method.controls, use = (k) => !tests.drop.includes(k), required = method.controls.required.filter(use), dims = Object.keys(calipers).filter((k) => use(k) && event[k] > 0), bySector = sameSector && use('sector');
  const lacking = [...required.filter((k) => !(event[k] > 0)), ...(bySector && !event.sector ? ['sector'] : [])], left = { picked: 0, 'sector-unknown': 0, 'other-sector': 0, 'facts-missing': 0, 'not-similar': 0 }, no = (why) => ({ status: 'unmatched', why, controls: [], matched: 0, available: 0, left });
  if (lacking.length) return no(`the find’s own ${lacking.join(', ')} is unknown`);
  const out = [];
  for (const u of universe) {
    if (u.symbol === event.symbol) continue;
    if (picked.has(u.symbol)) { left.picked++; continue; }
    if (bySector && !u.sector) { left['sector-unknown']++; continue; }        // unknown is not the same as equal
    if (bySector && u.sector !== event.sector) { left['other-sector']++; continue; }
    if (required.some((k) => !(u[k] > 0))) { left['facts-missing']++; continue; }
    let sum = 0, n = 0, fits = true; const unverified = [];
    for (const k of dims) { if (!(u[k] > 0)) { unverified.push(k); continue; } const x = Math.abs(Math.log(u[k] / event[k])) / calipers[k]; if (x > 1) { fits = false; break; } sum += x * x; n++; }
    if (!fits) { left['not-similar']++; continue; }
    out.push({ symbol: u.symbol, distance: n ? Math.sqrt(sum / n) : 0, unverified, measures: Object.fromEntries(KNOWN.map((k) => [k, u[k] ?? null])) });
  }
  // a control whose company size is unknown comes after one that was checked on it
  out.sort((a, b) => a.unverified.length - b.unverified.length || a.distance - b.distance || (a.symbol < b.symbol ? -1 : 1));
  if (out.length < fewest) return { ...no(out.length ? `only ${out.length} similar stocks, ${fewest} are needed` : 'no similar stock'), available: out.length };
  const controls = out.slice(0, wanted);
  return { status: 'ok', controls, matched: controls.length, available: out.length, on: [...dims, ...(bySector ? ['sector'] : [])], left };
}

// Were the two groups really alike? pairs: [{ event: {…measures, feature}, controls: [{ symbol, measures, feature }] }]
// gap = the average difference in standard deviations of the finds (0 is perfect); within one
// find its controls share one vote.
export function matchReport(pairs, { method = METHOD, drop = [] } = {}) {
  const { calipers, wanted, sameSector, balance } = method.controls, some = pairs.filter((p) => p.controls.length), counts = Array.from({ length: wanted + 1 }, () => 0), used = new Map();
  for (const p of pairs) { counts[Math.min(wanted, p.controls.length)]++; for (const c of p.controls) used.set(c.symbol, (used.get(c.symbol) || 0) + 1); }
  const uses = [...used.values()], total = uses.reduce((a, b) => a + b, 0), sector = some.filter((p) => p.event.sector);
  const gap = (of, own) => {
    const d = some.map((p) => { const x = own(p.event), ys = p.controls.map(of).filter(Number.isFinite); return Number.isFinite(x) && ys.length ? [x, ys.reduce((a, b) => a + b, 0) / ys.length] : null; }).filter(Boolean); if (d.length < 2) return { known: d.length / (some.length || 1), gap: null };
    const m = d.reduce((a, v) => a + v[0], 0) / d.length, n = d.reduce((a, v) => a + v[1], 0) / d.length, v = d.reduce((a, q) => a + (q[0] - m) ** 2, 0) / (d.length - 1);
    return { known: d.length / some.length, gap: v > 0 ? (m - n) / Math.sqrt(v) : m === n ? 0 : Math.sign(m - n) * Infinity };
  };
  const log = (k) => (o) => (o?.[k] > 0 ? Math.log(o[k]) : NaN), measures = Object.fromEntries(Object.keys(calipers).map((k) => [k, { ...gap((c) => log(k)(c.measures), log(k)), matched: !drop.includes(k) }]));
  const gaps = Object.values(measures).filter((x) => x.matched && x.gap != null).map((x) => Math.abs(x.gap)), worst = gaps.length ? Math.max(...gaps) : null;
  // the tested feature: how often is the find above its own controls? 0.5 = no different. Needs no units.
  const beats = some.map((p) => { const ys = p.controls.map((c) => c.feature).filter(Number.isFinite); return Number.isFinite(p.event.feature) && ys.length ? ys.reduce((a, y) => a + (p.event.feature > y ? 1 : p.event.feature === y ? 0.5 : 0), 0) / ys.length : null; }).filter((x) => x != null), known = beats.length / (some.length || 1), above = beats.length ? beats.reduce((a, b) => a + b, 0) / beats.length : null;
  return { events: pairs.length, matched: some.length, perEvent: counts, averagePerEvent: some.length ? total / some.length : null, controlStocks: used.size, mostUsed: total ? Math.max(...uses) / total : null, worthControls: total ? total ** 2 / uses.reduce((a, b) => a + b * b, 0) : 0,
    measures, sameSector: sameSector && !drop.includes('sector') && sector.length ? sector.filter((p) => p.controls.every((c) => c.measures?.sector === p.event.sector)).length / some.length : null,
    worst, balance: worst == null ? 'unknown' : worst <= balance.good ? 'good' : worst <= balance.worst ? 'fair' : 'poor',
    feature: { known, above, state: above == null || known < method.controls.minCoverage ? 'unknown' : Math.abs(above - 0.5) >= method.controls.contrast ? 'differs' : 'matched-away' } };
}
