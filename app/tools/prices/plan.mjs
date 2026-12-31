// Price research — decides what to collect: node tools/prices/plan.mjs <folder> <finds.csv> payouts|details|minutes
//   payouts  the lists of cash paid to holders, one for each month
//   details  company facts for every stock that could be a control of any find
//            (then industries.mjs asks the SEC for the industries that Polygon does not have)
//   minutes  picks the controls with the evaluation's own rule, then asks for the minutes of finds and controls;
//            finds without enough of them also get stocks of other industries, for a separate check
// It never looks at what happened after a find.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { matchControls } from '../../core/evaluation/controls.mjs';
import { METHOD } from '../../core/evaluation/method.mjs';
import { testsFor } from '../../core/evaluation/plan.mjs';
import { beside } from './collect.mjs';
import { readFinds } from './finds.mjs';
import { unasked } from './industries.mjs';
import { openMarket } from './market.mjs';
import { reach } from './measure.mjs';
import { openStore } from './store.mjs';

const ORDER = ['growth-pullback', 'premarket-movers', 'volume-surges', 'trend-leaders', 'ma-stack-breakout'], KEYS = METHOD.controls.required;
const listDay = (m, session) => { const i = m.index.get(session); if (!(i > 0)) throw new Error(`no market day before ${session}`); return m.sessions[i - 1]; };

// A stock is called by the name it had on the entry day, like in the market lists: a screener may show an old name a little longer.
// Seen under both names, it is one find: the first sighting counts
export function named(finds, market) {
  const out = new Map(); for (const f of [...finds].sort((a, b) => a.discovered - b.discovered)) { const i = market.index.get(f.entry.session), symbol = (i == null ? null : market.share(f.symbol, i).name(i)) ?? f.symbol, k = [f.screener, f.rules, symbol, f.entry.session].join('|'), x = out.get(k); if (x) x.seen += f.seen; else out.set(k, { ...f, symbol }); }
  return [...out.values()];
}

// from the second session on, without a gap: a payout of the first one is before everything
export function wantPayouts(days) { let from = days[1]; return [...Map.groupBy(days.slice(1), (d) => d.slice(0, 7)).values()].map((l) => { const one = [from, l.at(-1)]; from = beside(one[1], 1); return one; }); }

// fresh: [days, days, most]: a find's record may be so old, another stock's so old, and so many of the others are asked again at a time, the oldest first
export function wantDetails(finds, market, fresh = null) {
  const first = new Map(), old = [], age = (k, d) => (Date.parse(d) - Date.parse(k.d)) / 864e5, by = Map.groupBy(finds, (f) => listDay(market, f.entry.session)), days = [...by.keys()].sort();
  for (const d of days) {
    const s = market.snapshot(d).stocks.filter((x) => x.asOf === d && KEYS.every((k) => x[k] > 0)).map((x) => ({ x, v: KEYS.map((k) => Math.log(x[k])) })), at = new Map(s.map((q) => [q.x.symbol, q])), own = [...new Set(by.get(d).map((f) => f.symbol))], lim = KEYS.map((k) => METHOD.controls.calipers[k]), i = market.index.get(d), add = (t, find) => { const s = market.share(t, i + 1); if (first.has(s.id)) return; const k = market.company(s, d), now = [s.name(i) ?? t, d]; first.set(s.id, k ? [k.t, k.d] : now); if (k && fresh && age(k, d) > fresh[find ? 0 : 1]) old.push({ id: s.id, now, own: find, age: age(k, d) }); };
    for (const t of own) add(t, true);
    const f = own.map((t) => at.get(t)?.v).filter(Boolean); for (const q of s) if (f.some((v) => v.every((x, i) => Math.abs(x - q.v[i]) <= lim[i]))) add(q.x.symbol, false);
  }
  if (fresh) for (const x of [...old.filter((x) => x.own), ...old.filter((x) => !x.own).sort((a, b) => b.age - a.age).slice(0, fresh[2])]) first.set(x.id, x.now);
  return [...first.values()];           // [ticker on that list, the first list day it matters], or the older record that is already there: facts from after that day are never used
}

// A supplementary look, never part of the main comparison: for a find with too few similar stocks of its own industry,
// similar stocks of OTHER, known industries. The engine's own matching with the same limits, the same list and the same
// exclusion of the screener's other picks; only the industry differs. Decided before any price after a find was seen.
const OTHER = { ...METHOD, controls: { ...METHOD.controls, sameSector: false } };
export function matchOther(f, snapshot, options) {
  const own = snapshot.stocks.find((x) => x.symbol === f.symbol); return matchControls({ symbol: f.symbol, session: f.entry.session }, { ...snapshot, stocks: snapshot.stocks.filter((x) => x.symbol === f.symbol || (x.sector && x.sector !== own?.sector)) }, { ...options, method: OTHER });
}
export function match(finds, market) {
  const picked = new Map(); for (const f of finds) { const k = `${f.screener}|${f.entry.session}`; if (!picked.has(k)) picked.set(k, new Set()); picked.get(k).add(f.symbol); }
  return finds.map((f) => { const list = market.snapshot(listDay(market, f.entry.session)), o = { picked: picked.get(`${f.screener}|${f.entry.session}`), tests: testsFor(f.screener) }, main = matchControls({ symbol: f.symbol, session: f.entry.session }, list, o); return { ...f, match: main, other: main.status === 'ok' ? null : matchOther(f, list, o) }; });
}

// what the main comparison needs comes first, then what only the separate check with other industries needs
export function wantMinutes(matched, market) {
  const out = new Map(), n = market.sessions.length, l = [...matched].sort((a, b) => ORDER.indexOf(a.screener) - ORDER.indexOf(b.screener));
  for (const names of [(f) => [f.symbol, ...f.match.controls.map((c) => c.symbol)], (f) => (f.other?.controls || []).map((c) => c.symbol)]) for (const f of l) {
    const i = market.index.get(f.entry.session); if (i == null) continue; const [lo, hi] = reach(i, n);
    // under every name the share had in that time
    for (const t of names(f)) for (const [name, from, to] of market.share(t, i).parts) { const a = Math.max(lo, from), z = Math.min(hi, to), e = out.get(name); if (a > z) continue; if (e) { e[0] = Math.min(e[0], a); e[1] = Math.max(e[1], z); } else out.set(name, [a, z]); }
  }
  return [...out].map(([t, [a, b]]) => [t, market.sessions[a], market.sessions[b]]);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [folder, file, step] = process.argv.slice(2), store = openStore(folder), want = store.read('want'), last = want.days.at(-1);
  if (step !== 'payouts' && !(want.payouts?.length && want.payouts.every(([, to]) => store.has(`payouts/${to}`)))) throw new Error('the lists of payouts are not collected yet');
  const market = step === 'payouts' ? null : openMarket(store, want.days), all = readFinds(readFileSync(file, 'utf8')), known = all.filter((f) => f.entry.session <= last), finds = market ? named(known, market) : known; if (market) console.log(`${finds.length} finds, ${all.length - known.length} not yet enterable, ${known.length - finds.length} seen under two names`);
  if (step === 'payouts') { want.payouts = wantPayouts(want.days); console.log(`${want.payouts.length} lists of payouts`); store.write('want', want); }
  else if (step === 'details') { want.details = wantDetails(finds, market); console.log(`${want.details.length} stocks need company facts`); store.write('want', want); }
  else if (step === 'minutes') {
    const missing = want.details.filter(([t, d]) => !market.details(t).some((k) => k.d === d)).length; if (missing) throw new Error(`${missing} company facts are not collected yet`); const open = unasked(store).length; if (open) throw new Error(`${open} companies have no industry yet and the SEC was not asked: industries.mjs`);
    const m = match(finds, market); want.minutes = wantMinutes(m, market); store.write('matched', m); store.write('want', want);
    for (const [s, l] of Map.groupBy(m, (f) => f.screener)) { const why = {}; for (const f of l) if (f.match.status !== 'ok') { const w = f.match.why.replace(/\d+/g, 'N'); why[w] = (why[w] || 0) + 1; } console.log(s, l.length, 'finds,', l.filter((f) => f.match.status === 'ok').length, 'with controls,', l.filter((f) => f.other?.status === 'ok').length, 'more with controls of other industries only,', JSON.stringify(why)); }
    const n = want.minutes.reduce((a, [, x, y]) => a + market.index.get(y) - market.index.get(x) + 1, 0); console.log(`${want.minutes.length} stocks, ${n} stock-days of minutes`);
  } else throw new Error('payouts, details or minutes?');
}
