// A made-up market for testing the whole evaluation from matching to answer. Built to be awkward in
// the ways real ones are: quiet and wild spells, market and sector moves shared by everyone, fat
// tails, U that fits some stocks badly, favourite stocks found again and again, busy days, holds
// that overlap, and few similar stocks, so the same controls serve many finds.
// theme > 0: what one screener finds moves together, up as often as down, while its controls move as much but each on its own:
// one lucky week then lifts dozens of finds at once. Still no advantage.
// lift = 0: the screeners know nothing. lift > 0: a found stock drifts up by that many daily moves.
// wild > 0: a found stock moves that much more, up and down alike: more strong moves both ways, and still no direction.
// alone > 0: that share of the stocks has no known industry, so their finds can never be compared, like many real ones.
import { METHOD } from '../core/evaluation/method.mjs';
import { matchControls } from '../core/evaluation/controls.mjs';
import { TESTS } from '../core/evaluation/tests.mjs';
import { outcome, spread } from '../core/evaluation/movement.mjs';
import { heldTrade, referenceTrade } from '../core/evaluation/trade.mjs';
import { random } from '../core/evaluation/stats.mjs';
import { nextSession } from '../core/evaluation/time.mjs';

export const COSTS = { roundTripPct: 0.2, source: 'made up for the test', borrow: { records: [] } };
const PAST = 200, ENTRY = 575, NAMES = Object.keys(TESTS);
export function nullMarket({ seed, stocks = 240, sectors = 6, sessions = 110, screeners = 5, perDay = 7, lift = 0, theme = 0.5, wild: wilder = 0, alone: lonely = 0, horizons = METHOD.tracks.swing.horizons, costs = COSTS, rules = 'v1' }) {
  const r = random(seed), normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()), fat = () => normal() / Math.sqrt((normal() ** 2 + normal() ** 2 + normal() ** 2 + normal() ** 2) / 4);
  const last = Math.max(...horizons), T = PAST + sessions + last + 1, dates = ['2025-12-31']; while (dates.length < T - PAST + 1) dates.push(nextSession(dates.at(-1))); const date = (d) => dates[d - PAST + 1];
  const info = Array.from({ length: stocks }, (_, i) => ({ symbol: `S${i}`, sector: `X${i % sectors}`, price: 40 * Math.exp(0.3 * normal()), dollarVol: 2e7 * Math.exp(0.5 * normal()), volatility: 0.03 * Math.exp(0.22 * normal()), beta: 0.6 + 0.8 * r(), later: Math.exp(0.2 * normal()) })), r3 = random(seed + 7e6); for (const s of info) if (r3() < lonely) s.sector = null;
  const R = info.map(() => new Float64Array(T)); let wild = 0;
  for (let d = 0; d < T; d++) { wild = 0.95 * wild + 0.12 * normal(); const k = Math.exp(wild), m = 0.012 * k * normal(), sec = Array.from({ length: sectors }, () => 0.008 * k * normal()); info.forEach((s, i) => { R[i][d] = s.beta * m + sec[i % sectors] + s.volatility * 0.7 * k * fat() * (d >= PAST ? s.later : 1); }); }
  const chosen = Array.from({ length: screeners }, () => { const taste = info.map(() => Math.exp(1.2 * normal())), all = taste.reduce((a, b) => a + b, 0), by = []; let before = [];
    for (let d = PAST; d < PAST + sessions; d++) { const now = new Set(before.filter(() => r() < 0.4)), n = Math.round(perDay * (r() < 0.15 ? 3 : 0.4 + 0.8 * r())); for (let g = 0; now.size < n && g < 500; g++) { let x = r() * all, i = 0; while ((x -= taste[i]) > 0 && i < stocks - 1) i++; now.add(i); } by.push([...now]); before = [...now]; } return by; });
  const U = new Map(horizons.map((h) => [h, info.map((_, i) => { const w = []; for (let d = 0; d + h < PAST; d++) { let x = 0; for (let k = 0; k <= h; k++) x += R[i][d + k]; w.push(x); } return 1.4826 * spread(w).mad; })]));
  const mood = chosen.map(() => Float64Array.from({ length: T }, () => theme * normal()));
  const alone = info.map(() => Float64Array.from({ length: T }, () => theme * normal()));      // controls move just as much, each on its own
  const memo = new Map(), result = (i, d, h, s = null) => { const key = `${i}|${d}|${h}|${s}`; let v = memo.get(key); if (v) return v; let x = 0; const steps = Array.from({ length: h + 1 }, (_, k) => { const o = 100 * Math.exp(x); x += (R[i][d + k] + (s == null ? alone[i][d + k] : lift + mood[s][d + k]) * info[i].volatility) * (s == null ? 1 : 1 + wilder); const c = 100 * Math.exp(x); return { o, c, h: Math.max(o, c), l: Math.min(o, c), at: k, day: date(d + k) }; }), base = { U: U.get(h)[i], status: 'ok', returns: [] };
    const both = (f) => Object.fromEntries(['long', 'short'].map((side) => [side, f({ side, entry: 100, steps, U: base.U, costs, at: { symbol: info[i].symbol, session: date(d), minute: ENTRY } })])); v = { outcome: outcome({ entry: 100, steps, complete: true, base }), holds: both(heldTrade), trades: both(referenceTrade) }; memo.set(key, v); return v; };
  const surge = (found) => (found ? 10 + 10 * r() : 0.5 + r());
  const groups = []; let matched = 0, asked = 0;
  chosen.forEach((by, s) => { const tests = TESTS[NAMES[s]], has = (v) => Object.fromEntries(tests.features.map((f) => [f.key, v])), rows = by.flatMap((found, k) => { const d = PAST + k, session = date(d), asOf = date(d - 1), snapshot = { id: `list ${asOf}`, asOf, stocks: info.map((x) => ({ ...x, asOf })) }, picked = new Set(found.map((i) => info[i].symbol)); return found.map((i) => { const m = matchControls({ symbol: info[i].symbol, session }, snapshot, { picked, tests }); asked++; if (m.status === 'ok') matched++; return { i, d, k, session, snapshot: m.snapshot, features: has(surge(true)), c: m.controls.map((c) => ({ ...c, i: +c.symbol.slice(1), features: has(surge(false)) })) }; }); });
    for (const h of horizons) groups.push({ screener: NAMES[s], rules, track: 'swing', horizon: h, rows: rows.map((q) => ({ account: 'a', rules, symbol: info[q.i].symbol, session: q.session, sessionIndex: q.k, entry: { session: q.session, minute: ENTRY }, snapshot: q.snapshot, measures: info[q.i], features: q.features, ...result(q.i, q.d, h, s), controls: q.c.map((c) => ({ symbol: c.symbol, measures: c.measures, features: c.features, snapshot: c.snapshot, entry: { session: q.session, minute: ENTRY }, outcome: result(c.i, q.d, h).outcome })) })) }); });
  return { groups, matched: matched / asked };
}
