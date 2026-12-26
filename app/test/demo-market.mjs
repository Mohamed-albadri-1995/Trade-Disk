// An invented market for the example report (tools/prices/page.mjs demo). Each of the five screeners has a known character, so
// every kind of answer can be seen: it leans up, it is only wilder, it leans down, it knows nothing, it has too few finds.
// A stock has one path per day, whoever looks at it, and what any screener found that day is nobody's similar stock.
// For testing the statistics use evaluation-null.mjs: that market is awkward on purpose, this one is only clear.
import { matchControls } from '../core/evaluation/controls.mjs';
import { METHOD } from '../core/evaluation/method.mjs';
import { outcome, spread } from '../core/evaluation/movement.mjs';
import { random } from '../core/evaluation/stats.mjs';
import { TESTS } from '../core/evaluation/tests.mjs';
import { nextSession } from '../core/evaluation/time.mjs';
import { heldTrade } from '../core/evaluation/trade.mjs';
import { matchOther } from '../tools/prices/plan.mjs';

const SIC = ['73', '28', '36', '60', '13', '38'], COSTS = { roundTripPct: 0.12, source: 'invented', borrow: { records: [] } }, T = METHOD.tracks;
// push: a drift in daily moves (+ up, − down); wild: how much wilder than usual; perDay: finds a day
export const CHARACTERS = [{ push: 0.42, wild: 1.25, perDay: 7 }, { push: 0, wild: 1.5, perDay: 8 }, { push: -0.4, wild: 1.25, perDay: 7 }, { push: 0, wild: 1, perDay: 7 }, { push: 0.15, wild: 1.1, perDay: 0.7 }];
export function demoMarket({ seed, track, stocks = 300, sessions = 72, offset = 0 }) {
  const r = random(seed), normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()), mix = () => 1 / Math.sqrt((normal() ** 2 + normal() ** 2 + normal() ** 2 + normal() ** 2 + normal() ** 2) / 5), swing = track === 'swing', H = T[track].horizons;
  const days = ['2025-12-31']; while (days.length < sessions + 24) days.push(nextSession(days.at(-1)));
  const info = Array.from({ length: stocks }, (_, i) => { const dollarVol = 2e7 * Math.exp(0.5 * normal()), n = i + offset; return { symbol: `X${String.fromCharCode(65 + (n % 26), 65 + Math.floor(n / 26))}`, sector: SIC[i % 6], price: 40 * Math.exp(0.3 * normal()), dollarVol, volatility: 0.03 * Math.exp(0.22 * normal()), marketCap: dollarVol * 40, beta: 0.6 + 0.8 * r() }; });
  // steps: minutes of the entry day, or 13 pieces of every session held; part = how much of a day's move falls inside the session
  const S = swing ? 13 : 385, part = swing ? 1 : 0.7, market = days.map(() => 0.007 * normal()), sector = days.map(() => SIC.map(() => 0.006 * normal()));
  const length = (h) => (h === 'close' ? S : h) / 390, U = new Map(H.map((h) => [h, info.map((x) => { const past = Array.from({ length: 160 }, () => { let v = 0; for (let k = 0; k < (swing ? h + 1 : 1); k++) v += (x.beta * 0.007 * normal() + 0.006 * normal() + x.volatility * 0.8 * normal() * mix()) * (swing ? 1 : part * Math.sqrt(length(h))); return v; }); return 1.4826 * spread(past).mad; })]));
  const by = days.slice(1, sessions + 1).map(() => { const taken = new Set(); return CHARACTERS.map((c) => { const n = Math.floor(c.perDay * (0.6 + 0.8 * r()) + r()), out = []; while (out.length < n) { const i = Math.floor(r() * stocks); if (!taken.has(i)) { taken.add(i); out.push(i); } } return out; }); });
  const paths = new Map(), path = (i, d, c = null) => {
    const key = `${i}|${d}`; if (paths.has(key)) return paths.get(key); const x = info[i], steps = []; let y = 0, t = 0, was = 0;
    for (let k = 0; k < (swing ? 21 : 1); k++) { const g = mix() * (c?.wild ?? 1), common = (x.beta * market[d + k] + sector[d + k][i % 6]) * part; for (let j = 0; j < S; j++) { const o = 100 * Math.exp(y); t += 1 / S; const lean = (c?.push ?? 0) * x.volatility * part * Math.sqrt(t); y += common / S + x.volatility * 0.8 * part * g * normal() / Math.sqrt(S) + lean - was; was = lean; const z = 100 * Math.exp(y); steps.push({ o, c: z, h: Math.max(o, z), l: Math.min(o, z), at: swing ? k : j, day: days[d + k] }); } }
    paths.set(key, steps); return steps;
  };
  const result = (i, d, h) => { const steps = path(i, d).slice(0, swing ? (h + 1) * S : h === 'close' ? S : h), base = { U: U.get(h)[i], status: 'ok', returns: [] }; return { outcome: outcome({ entry: 100, steps, complete: true, base }), holds: Object.fromEntries(['long', 'short'].map((side) => [side, heldTrade({ side, entry: 100, steps, costs: COSTS, at: { symbol: info[i].symbol, session: days[d], minute: 575 } })])) }; };
  by.forEach((l, k) => l.forEach((f, s) => f.forEach((i) => path(i, k + 1, CHARACTERS[s]))));      // the finds first, so nobody else decides their path
  const at = new Map(info.map((x, i) => [x.symbol, i])), feature = (tests, v) => Object.fromEntries(tests.features.map((f) => [f.key, v])), groups = [], other = [];
  Object.keys(TESTS).forEach((screener, s) => {
    const tests = TESTS[screener], rows = by.flatMap((l, k) => { const d = k + 1, session = days[d], asOf = days[d - 1], snapshot = { id: `list ${asOf}`, asOf, stocks: info.map((x) => ({ ...x, asOf })) }, o = { picked: new Set(l.flat().map((i) => info[i].symbol)), tests };
      return l[s].map((i, q) => { const f = { symbol: info[i].symbol, entry: { session } }, m = matchControls({ symbol: f.symbol, session }, snapshot, o), few = m.status !== 'ok' || (k + q) % 9 === 4; return { i, d, k, session, snapshot: { id: snapshot.id, asOf }, features: feature(tests, 10 + 10 * r()), own: few ? m.controls.slice(0, (k + q) % 3) : m.controls, others: few ? matchOther(f, snapshot, o).controls : [] }; }); });      // some are left with too few, to show the separate check
    for (const h of H) {
      const row = (q, l) => ({ account: 'a', rules: null, symbol: info[q.i].symbol, session: q.session, sessionIndex: q.k, entry: { session: q.session, minute: 575 }, snapshot: q.snapshot, measures: info[q.i], features: q.features, same: q.own.length, others: q.others.length, ...result(q.i, q.d, h), controls: l.map((c, n) => ({ symbol: c.symbol, measures: c.measures, features: feature(tests, 0.5 + ((q.k * 7 + n * 3) % 10) / 10), snapshot: q.snapshot, entry: { session: q.session, minute: 575 }, outcome: result(at.get(c.symbol), q.d, h).outcome })) });
      groups.push({ screener, rules: null, track, horizon: h, rows: rows.map((q) => row(q, q.own)) }); other.push({ screener, rules: null, track, horizon: h, rows: rows.filter((q) => q.others.length >= METHOD.controls.fewest).map((q) => row(q, q.others)) });
    }
  });
  return { groups, other };
}
