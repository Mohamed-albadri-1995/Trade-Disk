// Price research — the market as it was known on a day, from the stored files only.
// The definitions below were written down before any result was calculated (docs/screener-evaluation/PHASE-2-PRICES.md).
//   price       the close of that day, as traded (not adjusted)
//   dollarVol   average close × volume over the last 20 sessions, at least 15 of them traded
//   volatility  standard deviation of the daily log returns over the same 20 sessions, at least 15; splits and payouts are no movement
//   marketCap   shares outstanding known on the details date (corrected for later splits) × that close
//   sector      first two digits of the company's official SIC code, from Polygon or, where it has none, from the SEC itself
//               (industries.mjs); none = unknown, never guessed
import { readFileSync } from 'node:fs';
import { industriesOf } from './industries.mjs';
import { kept } from './store.mjs';

export const WINDOW = 20, FEWEST = 15, LARGE = 0.05, SHOWN = 0.15;
// Public facts the price files do not tell: who is who after a change of name, what a holder received on the side, and what a
// company that was taken over paid. No prices. Every line was compared with the prices around its day
export const EVENTS = JSON.parse(readFileSync(new URL('./events.json', import.meta.url), 'utf8'));
// Those written by hand, and those the nightly updates found by themselves (names.mjs), one file for each update: changes/<day>.
// `drop` takes back a line that a later day showed to be wrong. A line found by an update carries `found`
export const eventsOf = (store, own = EVENTS, more = []) => {
  const files = [...store.list('changes').map((d) => store.read(`changes/${d}`)), ...more], gone = new Set(files.flatMap((x) => (x.drop || []).map(([kind, t, d]) => `${kind}|${t}|${d}`))), all = (kind) => [...(own[kind] || []), ...files.flatMap((x) => (x[kind] || []).map((l) => Object.assign([...l], { found: true })))].filter((l) => !gone.has(`${kind}|${l[0]}|${l[1]}`)), hand = (kind, day) => (own[kind] || []).filter((x) => !gone.has(`${kind}|${x.t}|${x[day]}`));
  return { ...own, names: all('names'), shells: all('shells'), reused: all('reused'), notSplits: all('notSplits'), payouts: hand('payouts', 'day'), ends: hand('ends', 'last') };
};
// The lists of cash payouts, one for each month. The running month is asked again after every session: its newest list replaces the older ones
export const payoutLists = (store) => [...new Map(store.list('payouts').map((f) => [f.slice(0, 7), f])).values()];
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
//   payouts  cash, or shares of another company, given to every holder: the price falls by as much, and nobody lost anything.
//            Cash is read from Polygon's own list too (`lines`: name, day, cash, currency, kind, times a year)
//   ends     bought by another company: what one share became
function register({ sessions, bar, splits, lines, events }) {
  const N = sessions.length, on = (d) => { const k = sessions.findIndex((s) => s >= d); return k < 0 ? N : k; }, inside = (x) => x.k > 0 && x.k < N, last = (t, k) => { for (let j = k; j >= 0 && j > k - 9; j--) { const b = bar(t, j); if (b?.c > 0) return { j, c: b.c }; } return null; };
  const wrong = (t, d, why, line) => { throw Object.assign(new Error(`events.json, ${t} on ${d}: ${why}`), { line, why }); }, here = (t) => sessions.some((_, j) => bar(t, j)), moves = [];
  for (const [kind, l] of [['name', events.names], ['shell', events.shells]]) for (const [old, d, now] of l || []) {
    const x = { old, now, k: on(d), shell: kind === 'shell', line: [`${kind}s`, old, d] }; if (!inside(x)) continue; const before = last(old, x.k - 1), first = bar(now, x.k); if (!before && !first) continue;       // a market in which neither exists
    if (!before) wrong(old, d, 'no price just before it', x.line); if (!first) wrong(now, d, 'no price of the new name', x.line); if (!bar(old, x.k - 1) && bar(now, x.k - 1)) wrong(now, d, 'the new name already had a price the day before', x.line); moves.push(x);
  }
  const given = (events.reused || []).map(([t, d]) => ({ t, d, k: on(d) })).filter((x) => inside(x) && here(x.t)); for (const x of given) if (!bar(x.t, x.k)) wrong(x.t, x.d, 'no price of the share that has this name now', ['reused', x.t, x.d]);
  const starts = Map.groupBy([...moves.map((x) => ({ t: x.now, k: x.k })), ...given], (x) => x.t), leaves = Map.groupBy(moves, (x) => x.old);
  // the stretch of sessions in which this name meant one and the same share
  const span = (t, i) => { const s = (starts.get(t) || []).map((x) => x.k), from = Math.max(0, ...s.filter((k) => k <= i)); return [t, from, Math.min(N, ...s.filter((k) => k > from), ...(leaves.get(t) || []).map((x) => x.k).filter((k) => k > from)) - 1]; };
  for (const { old, k, line } of moves) { const z = Math.min(N, ...(starts.get(old) || []).map((x) => x.k).filter((x) => x >= k)); for (let j = k; j < z; j++) if (bar(old, j)) wrong(old, sessions[j], 'the old name still has a price', line); }
  const pays = (events.payouts || []).map((p) => ({ ...p, k: on(p.day) })).filter(inside).flatMap((p) => {
    const b = last(p.t, p.k - 1); if (!b) { if (here(p.t)) wrong(p.t, p.day, 'no price just before the payout', ['payouts', p.t, p.day]); return []; } let value = p.cash || 0; for (const [r, n] of p.shares || []) { const o = bar(r, p.k)?.o; if (!(o > 0)) wrong(p.t, p.day, `no price of ${r}`, ['payouts', p.t, p.day]); value += n * o; }
    if (!(value > 0 && value < b.c) || !p.source) wrong(p.t, p.day, 'a payout needs a source, and a value below the price', ['payouts', p.t, p.day]); return [{ t: p.t, day: sessions[p.k], k: p.k, value, keep: 1 - value / b.c }];
  });
  // every name a share had, each with its stretch of sessions
  const follow = (t, i) => {
    const parts = [span(t, i)];
    for (;;) { const [n, from] = parts[0], x = moves.find((m) => m.now === n && m.k === from && !m.shell); if (!x) break; parts.unshift(span(x.old, x.k - 1)); }
    for (;;) { const [n, , to] = parts.at(-1), x = moves.find((m) => m.old === n && m.k === to + 1); if (!x) break; parts.push(span(x.now, x.k)); }
    return parts;
  }, idOf = (parts) => parts.map((p) => p.join('|')).join(' '), nameIn = (parts, j) => parts.find(([, from, to]) => j >= from && j <= to)?.[0] ?? null;
  // The list: the same line twice is one payout, different lines of a day add up. Counted from 5% of the last price on, in dollars, and only if the
  // opening price shows it (within 15%). A large one that is not clear, for example on the day of a split, is not counted but told in `doubtful`: it needs a line in the facts
  const sums = new Map(), seen = new Set(), doubtful = [];
  for (const l of lines) { const [t, d, cash, currency] = l, k = currency === 'USD' ? on(d) : 0, one = l.join('|'); if (!inside({ k }) || seen.has(one)) continue; seen.add(one); if (!sums.has(k)) sums.set(k, new Map()); sums.get(k).set(t, (sums.get(k).get(t) || 0) + cash); }
  for (const [k, l] of sums) for (const [t, value] of l) {
    let old = t, b = last(t, k - 1); if (!b && starts.has(t)) { old = nameIn(follow(t, k), k - 1); b = old && last(old, k - 1); } if (!b || value < LARGE * b.c) continue;       // it may stand under the new name already
    const was = follow(old, k - 1), now = follow(t, k), one = [idOf(was), idOf(now)], name = nameIn(was, k), o = name && bar(name, k)?.o; if (pays.some((p) => p.k === k && one.includes(idOf(follow(p.t, k - 1))))) continue;      // the facts tell it already
    if (one[0] === one[1] && o > 0 && value < b.c && Math.abs((o + value) / b.c - 1) <= SHOWN) pays.push({ t: old, day: sessions[k], k, value, keep: 1 - value / b.c }); else doubtful.push([t, sessions[k], value, b.c, o ?? null]);
  }
  const ends = (events.ends || []).map((e) => ({ ...e, k: on(e.last), start: e.from ? on(e.from) : N })).filter((e) => e.k < N && here(e.t)), known = new Map(), same = new Map(); for (const e of ends) if (!bar(e.t, e.k)) wrong(e.t, e.last, 'no price on its last day', ['ends', e.t, e.last]);
  function share(t, i) {
    const key = `${t}|${span(t, i)[1]}`; if (known.has(key)) return known.get(key); const parts = follow(t, i), id = idOf(parts), z = parts.length - 1; if (!same.has(id)) {
      // a split on the very day of a new name may stand under the old one
      const own = []; parts.forEach(([n, from, to], p) => { for (const s of splits.get(n) || []) { const k = on(s[0]); if (k >= from && (k <= to || (p < z ? k === to + 1 : to === N - 1)) && !own.some((x) => x[0] === s[0] && x[1] / x[2] === s[1] / s[2])) own.push(s); } });
      const paid = pays.filter((x) => parts.some(([n, from, to]) => n === x.t && x.k - 1 >= from && x.k - 1 <= to)), end = ends.find((e) => e.t === parts[z][0] && e.k >= parts[z][1] && e.k <= parts[z][2]) || null, name = (j) => nameIn(parts, j);
      const count = (day) => splitFactor(own, day), keep = (day) => { let f = 1; for (const p of paid) if (p.day > day) f *= p.keep; return f; };
      if (end && !(end.source && end.cash >= 0 && (!end.shares?.length || end.from > end.last))) wrong(end.t, end.last, 'an end needs a source, the cash, and the first day of the shares received', ['ends', end.t, end.last]);
      if (end) for (let j = end.k + 1; j < N; j++) { const n = name(j); if (n && bar(n, j)) wrong(end.t, sessions[j], 'a price after its end', ['ends', end.t, end.last]); }
      // got: what a holder since `from` had received by `day`, in the price of one share of `from`; not put back into the stock
      same.set(id, { id, parts, name, splits: own, payouts: paid, end, count, keep, scale: (day) => count(day) * keep(day), got: (from, day) => { let a = 0; for (const p of paid) if (p.day > from && p.day <= day) a += p.value * count(sessions[p.k - 1]) / count(from); return a; } });
    }
    known.set(key, same.get(id)); return same.get(id);
  }
  for (const e of ends) share(e.t, e.k);       // looks at each of them now, not only at those that are used
  return { share, doubtful };
}

export function openMarket(store, sessions, events = eventsOf(store)) {
  const names = store.list('splits'); if (!names.length) throw new Error('splits are missing'); const splits = splitsOf(store.read(`splits/${names.at(-1)}`), events), paid = payoutLists(store); if (!paid.length) throw new Error('the lists of payouts are missing');
  const days = sessions.map((d) => { const x = store.read(`days/${d}`), at = new Map(); x.T.forEach((t, i) => at.set(t, i)); return { d, at, x }; }), index = new Map(sessions.map((d, i) => [d, i])), N = sessions.length;
  const bar = (t, i) => { const q = days[i], k = q?.at.get(t); return k == null ? null : { o: q.x.o[k], h: q.x.h[k], l: q.x.l[k], c: q.x.c[k], v: q.x.v[k] }; }, { share, doubtful } = register({ sessions, bar, splits, lines: paid.flatMap((f) => store.read(`payouts/${f}`)), events });
  const facts = new Map(), codes = industriesOf(store), read = kept(store, 'details'), details = (t) => { if (!facts.has(t)) facts.set(t, read(t)); return facts.get(t); }, minutes = kept(store, 'minutes');
  // the newest record about this very share that was known on asOf, under whichever name it had then
  const company = (s, asOf) => s.parts.flatMap(([n, from, to]) => details(n).filter((k) => !k.missing && k.d <= asOf && (from === 0 || k.d >= sessions[from]) && (to === N - 1 || k.d < sessions[to + 1]))).sort((a, b) => (a.d < b.d ? 1 : -1))[0] || null;
  // at: the session at which the name is asked for, if that is not the day of the facts
  function measures(t, asOf, at = index.get(asOf)) {
    const i = index.get(asOf); if (i == null || i < WINDOW) throw new Error(`${asOf}: not enough market days before it`); const s = share(t, at), now = bar(s.name(i), i); if (!now) return { asOf: null };
    let sum = 0, n = 0, last = null; const r = [];
    for (let j = i - WINDOW; j <= i; j++) { const b = bar(s.name(j), j), c = b && b.c > 0 && b.v > 0 ? b.c * s.scale(days[j].d) : null; if (c && j > i - WINDOW) { sum += b.c * b.v; n++; } if (c && last) r.push(Math.log(c / last)); last = c; }
    const m = r.reduce((a, x) => a + x, 0) / (r.length || 1), sd = r.length >= FEWEST ? Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1)) : null, k = company(s, asOf);
    return { asOf, price: now.c, dollarVol: n >= FEWEST ? sum / n : null, volatility: sd > 0 ? sd : null, marketCap: k?.shares > 0 ? k.shares * (s.count(k.d) / s.count(asOf)) ** -1 * now.c : null, sector: (k?.sic || codes.get(k?.cik))?.slice(0, 2) ?? null };
  }
  const lists = new Map();
  // one dated list of the whole market, disappeared companies included. symbol = its name on the next session, when it could be bought;
  // name = its name on the list. A shell that turns into a company that very morning is left out: its facts are not the company's
  const snapshot = (asOf) => { if (!lists.has(asOf)) { const i = index.get(asOf), next = Math.min(i + 1, N - 1), rows = new Map(); for (const [t] of store.read(`lists/${asOf}`).stocks) { const s = share(t, i), symbol = s.name(next); if (symbol && share(symbol, next) === s) rows.set(symbol, { symbol, name: t, ...measures(t, asOf) }); } lists.set(asOf, { id: `polygon ${asOf}`, asOf, stocks: [...rows.values()] }); } return lists.get(asOf); };
  return { sessions, index, splits, doubtful, bar, share, details, minutes, company, measures, snapshot };
}
