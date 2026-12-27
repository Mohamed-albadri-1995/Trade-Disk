// Price research — the market as it was known on a day, from the stored files only.
// The definitions below were written down before any result was calculated (docs/screener-evaluation/PHASE-2-PRICES.md).
//   price       the close of that day, as traded (not adjusted)
//   dollarVol   average close × volume over the last 20 sessions, at least 15 of them traded
//   volatility  standard deviation of the daily log returns over the same 20 sessions, at least 15; splits and payouts are no movement
//   marketCap   shares outstanding known on the details date (corrected for later splits) × that close
//   sector      first two digits of the company's official SIC code; none = unknown, never guessed
import { readFileSync } from 'node:fs';
import { kept } from './store.mjs';

export const WINDOW = 20, FEWEST = 15;
// Public facts the price files do not tell: who is who after a change of name, what a holder received on the side, and what a
// company that was taken over paid. No prices. Every line was compared with the prices around its day
export const EVENTS = JSON.parse(readFileSync(new URL('./events.json', import.meta.url), 'utf8'));
// screeners' names for a stock → Polygon's: JPM/PL (preferred L) is JPMpL there
export const polygonName = (t) => t.replace(/\/P([A-Z]?)$/, 'p$1').replace(/\/(WS|W)$/, '.WS').replace(/\/U$/, '.U').replace('/', '.');

// multiply a price of `day` by this to bring it to today's scale; every split AFTER that day counts
export const splitFactor = (splits, day) => { let f = 1; for (const [d, from, to] of splits || []) if (d > day) f *= from / to; return f; };
export function splitsOf(rows, { notSplits = [], splits = [] } = {}) {
  const out = new Map(), none = new Set(notSplits.map(([t, d]) => `${t}|${d}`)), seen = new Set();       // the same line twice is one split; two different ones on a day (3,000 into 1 and back) are two
  for (const [t, d, from, to] of [...rows, ...splits]) { const k = `${t}|${d}|${from / to}`; if (!(from > 0) || !(to > 0)) throw new Error(`${t}: a split without numbers`); if (none.has(`${t}|${d}`) || seen.has(k)) continue; seen.add(k); if (!out.has(t)) out.set(t, []); out.get(t).push([d, from, to]); }
  return out;
}

// A share is followed through its names, and a name alone does not say which share is meant: SUPN was one company until
// October and is another since November. So a share is always asked for by a name and a session: share(name, i).
//   names    a new name: the same share goes on
//   shells   a cash shell became a company: who held the shell now holds the company, but the shell's quiet past is not the company's
//   reused   the name went to another share, which has no past before that day
//   payouts  cash, or shares of another company, given to every holder: the price falls by as much, and nobody lost anything
//   ends     bought by another company: what one share became
function register({ sessions, bar, splits, events }) {
  const N = sessions.length, on = (d) => { const k = sessions.findIndex((s) => s >= d); return k < 0 ? N : k; }, inside = (x) => x.k > 0 && x.k < N, last = (t, k) => { for (let j = k; j >= 0 && j > k - 9; j--) { const b = bar(t, j); if (b?.c > 0) return { j, c: b.c }; } return null; };
  const wrong = (t, d, why) => { throw new Error(`events.json, ${t} on ${d}: ${why}`); }, here = (t) => sessions.some((_, j) => bar(t, j)), moves = [];
  for (const [kind, l] of [['name', events.names], ['shell', events.shells]]) for (const [old, d, now] of l || []) {
    const x = { old, now, k: on(d), shell: kind === 'shell' }; if (!inside(x)) continue; const before = last(old, x.k - 1), first = bar(now, x.k); if (!before && !first) continue;       // a market in which neither exists
    if (!before) wrong(old, d, 'no price just before it'); if (!first) wrong(now, d, 'no price of the new name'); if (!bar(old, x.k - 1) && bar(now, x.k - 1)) wrong(now, d, 'the new name already had a price the day before'); moves.push(x);
  }
  const given = (events.reused || []).map(([t, d]) => ({ t, d, k: on(d) })).filter((x) => inside(x) && here(x.t)); for (const x of given) if (!bar(x.t, x.k)) wrong(x.t, x.d, 'no price of the share that has this name now');
  const starts = Map.groupBy([...moves.map((x) => ({ t: x.now, k: x.k })), ...given], (x) => x.t), leaves = Map.groupBy(moves, (x) => x.old);
  // the stretch of sessions in which this name meant one and the same share
  const span = (t, i) => { const s = (starts.get(t) || []).map((x) => x.k), from = Math.max(0, ...s.filter((k) => k <= i)); return [t, from, Math.min(N, ...s.filter((k) => k > from), ...(leaves.get(t) || []).map((x) => x.k).filter((k) => k > from)) - 1]; };
  for (const { old, k } of moves) { const z = Math.min(N, ...(starts.get(old) || []).map((x) => x.k).filter((x) => x >= k)); for (let j = k; j < z; j++) if (bar(old, j)) wrong(old, sessions[j], 'the old name still has a price'); }
  const pays = (events.payouts || []).map((p) => ({ ...p, k: on(p.day) })).filter(inside).flatMap((p) => {
    const b = last(p.t, p.k - 1); if (!b) { if (here(p.t)) wrong(p.t, p.day, 'no price just before the payout'); return []; } let value = p.cash || 0; for (const [r, n] of p.shares || []) { const o = bar(r, p.k)?.o; if (!(o > 0)) wrong(p.t, p.day, `no price of ${r}`); value += n * o; }
    if (!(value > 0 && value < b.c) || !p.source) wrong(p.t, p.day, 'a payout needs a source, and a value below the price'); return [{ t: p.t, day: sessions[p.k], k: p.k, value, keep: 1 - value / b.c }];
  });
  const ends = (events.ends || []).map((e) => ({ ...e, k: on(e.last), start: e.from ? on(e.from) : N })).filter((e) => e.k < N && here(e.t)), known = new Map(), same = new Map(); for (const e of ends) if (!bar(e.t, e.k)) wrong(e.t, e.last, 'no price on its last day');
  function share(t, i) {
    const one = span(t, i), key = `${t}|${one[1]}`; if (known.has(key)) return known.get(key); const parts = [one];
    for (;;) { const [n, from] = parts[0], x = moves.find((m) => m.now === n && m.k === from && !m.shell); if (!x) break; parts.unshift(span(x.old, x.k - 1)); }
    for (;;) { const [n, , to] = parts.at(-1), x = moves.find((m) => m.old === n && m.k === to + 1); if (!x) break; parts.push(span(x.now, x.k)); }
    const id = parts.map((p) => p.join('|')).join(' '), z = parts.length - 1; if (!same.has(id)) {
      // a split on the very day of a new name may stand under the old one
      const own = []; parts.forEach(([n, from, to], p) => { for (const s of splits.get(n) || []) { const k = on(s[0]); if (k >= from && (k <= to || (p < z ? k === to + 1 : to === N - 1)) && !own.some((x) => x[0] === s[0] && x[1] / x[2] === s[1] / s[2])) own.push(s); } });
      const paid = pays.filter((x) => parts.some(([n, from, to]) => n === x.t && x.k - 1 >= from && x.k - 1 <= to)), end = ends.find((e) => e.t === parts[z][0] && e.k >= parts[z][1] && e.k <= parts[z][2]) || null, name = (j) => parts.find(([, from, to]) => j >= from && j <= to)?.[0] ?? null;
      const count = (day) => splitFactor(own, day), keep = (day) => { let f = 1; for (const p of paid) if (p.day > day) f *= p.keep; return f; };
      if (end && !(end.source && end.cash >= 0 && (!end.shares?.length || end.from > end.last))) wrong(end.t, end.last, 'an end needs a source, the cash, and the first day of the shares received');
      if (end) for (let j = end.k + 1; j < N; j++) { const n = name(j); if (n && bar(n, j)) wrong(end.t, sessions[j], 'a price after its end'); }
      // got: what a holder since `from` had received by `day`, in the price of one share of `from`; not put back into the stock
      same.set(id, { id, parts, name, splits: own, payouts: paid, end, count, keep, scale: (day) => count(day) * keep(day), got: (from, day) => { let a = 0; for (const p of paid) if (p.day > from && p.day <= day) a += p.value * count(sessions[p.k - 1]) / count(from); return a; } });
    }
    known.set(key, same.get(id)); return same.get(id);
  }
  for (const e of ends) share(e.t, e.k);       // looks at each of them now, not only at those that are used
  return share;
}

export function openMarket(store, sessions, events = EVENTS) {
  const names = store.list('splits'); if (!names.length) throw new Error('splits are missing'); const splits = splitsOf(store.read(`splits/${names.at(-1)}`), events);
  const days = sessions.map((d) => { const x = store.read(`days/${d}`), at = new Map(); x.T.forEach((t, i) => at.set(t, i)); return { d, at, x }; }), index = new Map(sessions.map((d, i) => [d, i])), N = sessions.length;
  const bar = (t, i) => { const q = days[i], k = q?.at.get(t); return k == null ? null : { o: q.x.o[k], h: q.x.h[k], l: q.x.l[k], c: q.x.c[k], v: q.x.v[k] }; }, share = register({ sessions, bar, splits, events });
  const facts = new Map(), read = kept(store, 'details'), details = (t) => { if (!facts.has(t)) facts.set(t, read(t)); return facts.get(t); }, minutes = kept(store, 'minutes');
  // the newest record about this very share that was known on asOf, under whichever name it had then
  const company = (s, asOf) => s.parts.flatMap(([n, from, to]) => details(n).filter((k) => !k.missing && k.d <= asOf && (from === 0 || k.d >= sessions[from]) && (to === N - 1 || k.d < sessions[to + 1]))).sort((a, b) => (a.d < b.d ? 1 : -1))[0] || null;
  // at: the session at which the name is asked for, if that is not the day of the facts
  function measures(t, asOf, at = index.get(asOf)) {
    const i = index.get(asOf); if (i == null || i < WINDOW) throw new Error(`${asOf}: not enough market days before it`); const s = share(t, at), now = bar(s.name(i), i); if (!now) return { asOf: null };
    let sum = 0, n = 0, last = null; const r = [];
    for (let j = i - WINDOW; j <= i; j++) { const b = bar(s.name(j), j), c = b && b.c > 0 && b.v > 0 ? b.c * s.scale(days[j].d) : null; if (c && j > i - WINDOW) { sum += b.c * b.v; n++; } if (c && last) r.push(Math.log(c / last)); last = c; }
    const m = r.reduce((a, x) => a + x, 0) / (r.length || 1), sd = r.length >= FEWEST ? Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1)) : null, k = company(s, asOf);
    return { asOf, price: now.c, dollarVol: n >= FEWEST ? sum / n : null, volatility: sd > 0 ? sd : null, marketCap: k?.shares > 0 ? k.shares * (s.count(k.d) / s.count(asOf)) ** -1 * now.c : null, sector: k?.sic ? k.sic.slice(0, 2) : null };
  }
  const lists = new Map();
  // one dated list of the whole market, disappeared companies included. symbol = its name on the next session, when it could be bought;
  // name = its name on the list. A shell that turns into a company that very morning is left out: its facts are not the company's
  const snapshot = (asOf) => { if (!lists.has(asOf)) { const i = index.get(asOf), next = Math.min(i + 1, N - 1), rows = new Map(); for (const [t] of store.read(`lists/${asOf}`).stocks) { const s = share(t, i), symbol = s.name(next); if (symbol && share(symbol, next) === s) rows.set(symbol, { symbol, name: t, ...measures(t, asOf) }); } lists.set(asOf, { id: `polygon ${asOf}`, asOf, stocks: [...rows.values()] }); } return lists.get(asOf); };
  return { sessions, index, splits, bar, share, details, minutes, company, measures, snapshot };
}
