// Price research — the market as it was known on a day, from the stored files only.
// The definitions below were written down before any result was calculated (docs/screener-evaluation/PHASE-2-PRICES.md).
//   price       the close of that day, as traded (not adjusted)
//   dollarVol   average close × volume over the last 20 sessions, at least 15 of them traded
//   volatility  standard deviation of the daily log returns over the same 20 sessions, split-adjusted, at least 15
//   marketCap   shares outstanding known on the details date (corrected for later splits) × that close
//   sector      first two digits of the company's official SIC code; none = unknown, never guessed
import { safe } from './store.mjs';

export const WINDOW = 20, FEWEST = 15;
// screeners' names for a stock → Polygon's: JPM/PL (preferred L) is JPMpL there
export const polygonName = (t) => t.replace(/\/P([A-Z]?)$/, 'p$1').replace(/\/(WS|W)$/, '.WS').replace(/\/U$/, '.U').replace('/', '.');

// multiply a price of `day` by this to bring it to today's scale; every split AFTER that day counts
export const splitFactor = (splits, day) => { let f = 1; for (const [d, from, to] of splits || []) if (d > day) f *= from / to; return f; };
export function splitsOf(rows) {
  const out = new Map(), seen = new Set();
  for (const [t, d, from, to] of rows) { const k = `${t}|${d}`; if (!(from > 0) || !(to > 0)) throw new Error(`${t}: a split without numbers`); if (seen.has(k)) continue; seen.add(k); if (!out.has(t)) out.set(t, []); out.get(t).push([d, from, to]); }
  return out;
}

export function openMarket(store, sessions) {
  const names = store.list('splits'); if (!names.length) throw new Error('splits are missing'); const splits = splitsOf(store.read(`splits/${names.at(-1)}`));
  const days = sessions.map((d) => { const x = store.read(`days/${d}`), at = new Map(); x.T.forEach((t, i) => at.set(t, i)); return { d, at, x }; }), index = new Map(sessions.map((d, i) => [d, i]));
  const bar = (t, i) => { const q = days[i], k = q?.at.get(t); return k == null ? null : { o: q.x.o[k], h: q.x.h[k], l: q.x.l[k], c: q.x.c[k], v: q.x.v[k] }; };
  const facts = new Map(), details = (t) => { if (!facts.has(t)) facts.set(t, store.has(`details/${safe(t)}`) ? store.read(`details/${safe(t)}`) : null); return facts.get(t); };
  function measures(t, asOf) {
    const i = index.get(asOf), now = bar(t, i); if (i == null || i < WINDOW) throw new Error(`${asOf}: not enough market days before it`); if (!now) return { asOf: null };
    const own = splits.get(t); let sum = 0, n = 0, last = null; const r = [];
    for (let j = i - WINDOW; j <= i; j++) { const b = bar(t, j), c = b && b.c > 0 && b.v > 0 ? b.c * splitFactor(own, days[j].d) : null; if (c && j > i - WINDOW) { sum += b.c * b.v; n++; } if (c && last) r.push(Math.log(c / last)); last = c; }
    const m = r.reduce((a, x) => a + x, 0) / (r.length || 1), sd = r.length >= FEWEST ? Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1)) : null, k = details(t), known = k && !k.missing && k.d <= asOf;
    return { asOf, price: now.c, dollarVol: n >= FEWEST ? sum / n : null, volatility: sd > 0 ? sd : null, marketCap: known && k.shares > 0 ? k.shares * (splitFactor(own, k.d) / splitFactor(own, asOf)) ** -1 * now.c : null, sector: known && k.sic ? k.sic.slice(0, 2) : null };
  }
  const lists = new Map();
  // one dated list of the whole market, disappeared companies included
  const snapshot = (asOf) => { if (!lists.has(asOf)) lists.set(asOf, { id: `polygon ${asOf}`, asOf, stocks: store.read(`lists/${asOf}`).stocks.map(([t]) => ({ symbol: t, ...measures(t, asOf) })) }); return lists.get(asOf); };
  return { sessions, index, splits, bar, details, measures, snapshot };
}
