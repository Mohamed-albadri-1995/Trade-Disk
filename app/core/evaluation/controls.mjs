// Screener Evaluation — similar stocks the screener did NOT pick, at the same moment.
//
// Matched ONLY on background facts known before the session: price, dollars traded, volatility,
// company size, sector. Never on what the screener looks for: if volume surges are the idea under
// test, controls that also surge would hide the very thing we want to measure. Each screener must
// therefore say what it tests, and the report proves the two groups still differ in it.
//
// snapshot: one dated list of the whole market, taken BEFORE the session:
//   { id, asOf, stocks: [{ symbol, asOf, price, dollarVol, volatility, marketCap?, sector }] }
// The find's own facts are read from the same list as its controls', so the two can never come from
// different days. A row dated otherwise is stale and left out; a list older than maxAge sessions is
// not used. Today's list would leave out companies that have since disappeared, so it is refused.
import { METHOD } from './method.mjs';
import { reaches } from './stats.mjs';
import { isSession, nextSession } from './time.mjs';

const KNOWN = [...Object.keys(METHOD.controls.calipers), 'sector'];

// How many sessions old a list is: 1 = taken after the session just before. The list must itself be
// dated on a session: one dated on a Sunday does not say which market day it shows.
export function ageOf(asOf, session, most = 60) {
  if (!asOf || !(asOf < session)) throw new Error('controls must come from a list dated before the session');
  if (!isSession(session)) throw new Error(`${session} is not a session`); if (!isSession(asOf)) throw new Error(`the market list is dated ${asOf}, which is not a session`);
  let n = 0, d = asOf; while (d < session && n <= most) { d = nextSession(d); n++; } return n;
}
// Used where the pairs are compared too: a find and its controls must name the same list.
export function sameSnapshot(find, controls, { controls: c } = METHOD) {
  const s = find.snapshot; if (!s?.id || !s.asOf) throw new Error('a find needs the market list its facts came from');
  for (const k of controls) if (k.snapshot?.id !== s.id || k.snapshot?.asOf !== s.asOf) throw new Error('a control must come from the same market list as its find');
  const age = ageOf(s.asOf, find.entry.session); if (controls.length && age > c.maxAge) throw new Error(`the market list is ${age} sessions old, ${c.maxAge} allowed`); return age;
}

// tests: { features: [{ key, name, main }], drop: [] } — see tests.mjs
export function checkTests(tests) {
  if (!tests?.features?.some((f) => f.main) || !Array.isArray(tests.drop)) throw new Error('say what this screener tests before choosing its controls');
  for (const f of tests.features) if (KNOWN.includes(f.key) && !tests.drop.includes(f.key)) throw new Error(`${f.key} is what this screener tests, so it cannot be matched on`);
  if (tests.drop.some((k) => !KNOWN.includes(k))) throw new Error('unknown measure'); return tests;
}

export function matchControls({ symbol, session }, snapshot, { picked, tests, method = METHOD } = {}) {
  if (!(picked instanceof Set)) throw new Error('the stocks this screener picked that session are needed');
  checkTests(tests); if (!snapshot?.id || !Array.isArray(snapshot.stocks)) throw new Error('one dated market list with a name is needed');
  if (new Set(snapshot.stocks.map((u) => u.symbol)).size < snapshot.stocks.length) throw new Error('a stock is in the market list twice');
  const { calipers, wanted, fewest, sameSector, maxAge } = method.controls, age = ageOf(snapshot.asOf, session), from = { id: snapshot.id, asOf: snapshot.asOf, age }, fresh = (u) => u.asOf === snapshot.asOf, own = snapshot.stocks.find((u) => u.symbol === symbol);
  const left = { picked: 0, stale: 0, 'sector-unknown': 0, 'other-sector': 0, 'facts-missing': 0, 'not-similar': 0 }, no = (why, available = 0) => ({ status: 'unmatched', why, controls: [], matched: 0, available, left, snapshot: from, background: own && fresh(own) ? own : null });
  if (age > maxAge) return no(`the market list is ${age} sessions old, ${maxAge} allowed`);
  if (!own) return no('the find is not in the market list'); if (!fresh(own)) return no('the find’s own facts are stale');
  const use = (k) => !tests.drop.includes(k), required = method.controls.required.filter(use), dims = Object.keys(calipers).filter((k) => use(k) && own[k] > 0), bySector = sameSector && use('sector');
  const lacking = [...required.filter((k) => !(own[k] > 0)), ...(bySector && !own.sector ? ['sector'] : [])]; if (lacking.length) return no(`the find’s own ${lacking.join(', ')} is unknown`);
  const out = [];
  for (const u of snapshot.stocks) {
    if (u === own) continue;
    if (picked.has(u.symbol)) { left.picked++; continue; }
    if (!fresh(u)) { left.stale++; continue; }
    if (bySector && !u.sector) { left['sector-unknown']++; continue; }        // unknown is not the same as equal
    if (bySector && u.sector !== own.sector) { left['other-sector']++; continue; }
    if (required.some((k) => !(u[k] > 0))) { left['facts-missing']++; continue; }
    let sum = 0, n = 0, fits = true; const unverified = [];
    for (const k of dims) { if (!(u[k] > 0)) { unverified.push(k); continue; } const x = Math.abs(Math.log(u[k] / own[k])) / calipers[k]; if (x > 1) { fits = false; break; } sum += x * x; n++; }
    if (!fits) { left['not-similar']++; continue; }
    out.push({ symbol: u.symbol, distance: n ? Math.sqrt(sum / n) : 0, unverified, snapshot: from, measures: Object.fromEntries(KNOWN.map((k) => [k, u[k] ?? null])) });
  }
  // a control whose company size is unknown comes after one that was checked on it
  out.sort((a, b) => a.unverified.length - b.unverified.length || a.distance - b.distance || (a.symbol < b.symbol ? -1 : 1));
  if (out.length < fewest) return no(out.length ? `only ${out.length} similar stocks, ${fewest} are needed` : 'no similar stock', out.length);
  const controls = out.slice(0, wanted);
  return { status: 'ok', controls, matched: controls.length, available: out.length, on: [...dims, ...(bySector ? ['sector'] : [])], left, snapshot: from, background: own };
}

// Were the two groups really alike? pairs: [{ event: {…measures, features, age}, controls: [{ symbol, measures, features }] }]
// How many controls each find has is told for every find. Everything after that describes ONLY the
// finds with enough controls: exactly the ones the performance comparison uses.
// gap = the average difference in standard deviations of the finds (0 is perfect); within one
// find its controls share one vote.
export function matchReport(pairs, tests, { method = METHOD } = {}) {
  const { calipers, wanted, fewest, sameSector, balance, contrast, minCoverage, maxAge } = method.controls, { features, drop } = checkTests(tests), some = pairs.filter((p) => p.controls.length >= fewest), counts = Array.from({ length: wanted + 1 }, () => 0), used = new Map();
  for (const p of pairs) counts[Math.min(wanted, p.controls.length)]++;
  for (const p of some) for (const c of p.controls) { const who = c.stock ?? c.symbol; used.set(who, (used.get(who) || 0) + 1); }
  const uses = [...used.values()], total = uses.reduce((a, b) => a + b, 0), avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null), sector = some.filter((p) => p.event.sector), ages = some.map((p) => p.event.age).filter(Number.isFinite);
  const gap = (k) => {
    const log = (o) => (o?.[k] > 0 ? Math.log(o[k]) : NaN), d = some.map((p) => { const x = log(p.event), ys = p.controls.map((c) => log(c.measures)).filter(Number.isFinite); return Number.isFinite(x) && ys.length ? [x, avg(ys)] : null; }).filter(Boolean), known = d.length / (some.length || 1); if (d.length < 2) return { known, gap: null };
    const m = avg(d.map((v) => v[0])), n = avg(d.map((v) => v[1])), v = d.reduce((a, q) => a + (q[0] - m) ** 2, 0) / (d.length - 1);
    return { known, gap: v > 0 ? (m - n) / Math.sqrt(v) : m === n ? 0 : Math.sign(m - n) * Infinity };
  };
  // a tested feature: how often is the find above its own controls? 0.5 = no different. Needs no units.
  const feature = (f) => {
    const of = (o) => o.features?.[f.key], beats = some.map((p) => { const x = of(p.event), ys = p.controls.map(of).filter(Number.isFinite); return Number.isFinite(x) && ys.length ? avg(ys.map((y) => (x > y ? 1 : x === y ? 0.5 : 0))) : null; }).filter((x) => x != null), known = beats.length / (some.length || 1), above = avg(beats);
    return { key: f.key, name: f.name, main: !!f.main, known, above, state: above == null || known < minCoverage ? 'unknown' : reaches(Math.abs(above - 0.5), contrast) ? 'differs' : 'matched-away' };
  };
  const measures = Object.fromEntries(Object.keys(calipers).map((k) => [k, { ...gap(k), matched: !drop.includes(k) }])), gaps = Object.values(measures).filter((x) => x.matched && x.gap != null).map((x) => Math.abs(x.gap)), told = method.controls.required.filter((k) => !drop.includes(k)).every((k) => measures[k].known >= minCoverage), worst = gaps.length ? Math.max(...gaps) : null;
  return { events: pairs.length, perEvent: counts, matched: some.length, averagePerEvent: some.length ? total / some.length : null, controlStocks: used.size, mostUsed: total ? Math.max(...uses) / total : null, worthControls: total ? total ** 2 / uses.reduce((a, b) => a + b * b, 0) : 0,
    listAge: { oldest: ages.length ? Math.max(...ages) : null, allowed: maxAge }, measures, sameSector: sameSector && !drop.includes('sector') && some.length ? sector.filter((p) => p.controls.every((c) => c.measures?.sector === p.event.sector)).length / some.length : null,
    worst, balance: worst == null ? 'unknown' : worst > balance.worst ? 'poor' : !told ? 'unknown' : worst <= balance.good ? 'good' : 'fair', features: features.map(feature) };
}
