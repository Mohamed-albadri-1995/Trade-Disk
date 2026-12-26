// Price research — decides what to collect: node tools/prices/plan.mjs <folder> <finds.csv> details|minutes
//   details  company facts for every stock that could be a control of any find
//   minutes  picks the controls with the evaluation's own rule, then asks for the minutes of finds and controls;
//            finds without enough of them also get stocks of other industries, for a separate check
// It never looks at what happened after a find.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { matchControls } from '../../core/evaluation/controls.mjs';
import { METHOD } from '../../core/evaluation/method.mjs';
import { TESTS } from '../../core/evaluation/tests.mjs';
import { readFinds } from './finds.mjs';
import { openMarket } from './market.mjs';
import { openStore } from './store.mjs';

const ORDER = ['growth-pullback', 'premarket-movers', 'volume-surges', 'trend-leaders', 'ma-stack-breakout'], KEYS = METHOD.controls.required;
const listDay = (m, session) => { const i = m.index.get(session); if (!(i > 0)) throw new Error(`no market day before ${session}`); return m.sessions[i - 1]; };

export function wantDetails(finds, market) {
  const first = new Map(), by = Map.groupBy(finds, (f) => listDay(market, f.entry.session)), days = [...by.keys()].sort();
  for (const d of days) {
    const s = market.snapshot(d).stocks.filter((x) => x.asOf === d && KEYS.every((k) => x[k] > 0)).map((x) => ({ x, v: KEYS.map((k) => Math.log(x[k])) })), at = new Map(s.map((q) => [q.x.symbol, q])), own = [...new Set(by.get(d).map((f) => f.symbol))], lim = KEYS.map((k) => METHOD.controls.calipers[k]);
    for (const t of own) if (!first.has(t)) first.set(t, d);
    const f = own.map((t) => at.get(t)?.v).filter(Boolean); for (const q of s) if (!first.has(q.x.symbol) && f.some((v) => v.every((x, i) => Math.abs(x - q.v[i]) <= lim[i]))) first.set(q.x.symbol, d);
  }
  return [...first];           // [ticker, the first list day it matters]: facts from after that day are never used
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
  return finds.map((f) => { const list = market.snapshot(listDay(market, f.entry.session)), o = { picked: picked.get(`${f.screener}|${f.entry.session}`), tests: TESTS[f.screener] }, main = matchControls({ symbol: f.symbol, session: f.entry.session }, list, o); return { ...f, match: main, other: main.status === 'ok' ? null : matchOther(f, list, o) }; });
}

export function wantMinutes(matched, market) {
  const { lookback, horizons } = METHOD.tracks.swing, back = lookback + Math.max(...horizons) + 1, fwd = Math.max(...horizons), out = new Map(), last = market.sessions.length - 1;
  for (const f of [...matched].sort((a, b) => ORDER.indexOf(a.screener) - ORDER.indexOf(b.screener))) {
    const i = market.index.get(f.entry.session); if (i == null) continue; const lo = Math.max(0, i - back), hi = Math.min(last, i + fwd);
    for (const t of [f.symbol, ...f.match.controls.map((c) => c.symbol), ...(f.other?.controls || []).map((c) => c.symbol)]) { const e = out.get(t); if (e) { e[0] = Math.min(e[0], lo); e[1] = Math.max(e[1], hi); } else out.set(t, [lo, hi]); }
  }
  return [...out].map(([t, [a, b]]) => [t, market.sessions[a], market.sessions[b]]);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [folder, file, step] = process.argv.slice(2), store = openStore(folder), want = store.read('want'), market = openMarket(store, want.days), last = want.days.at(-1);
  const all = readFinds(readFileSync(file, 'utf8')), finds = all.filter((f) => f.entry.session <= last); console.log(`${finds.length} finds, ${all.length - finds.length} not yet enterable`);
  if (step === 'details') { want.details = wantDetails(finds, market); console.log(`${want.details.length} stocks need company facts`); store.write('want', want); }
  else if (step === 'minutes') {
    const missing = want.details.filter(([t]) => !market.details(t)).length; if (missing) throw new Error(`${missing} company facts are not collected yet`);
    const m = match(finds, market); want.minutes = wantMinutes(m, market); store.write('matched', m); store.write('want', want);
    for (const [s, l] of Map.groupBy(m, (f) => f.screener)) { const why = {}; for (const f of l) if (f.match.status !== 'ok') { const w = f.match.why.replace(/\d+/g, 'N'); why[w] = (why[w] || 0) + 1; } console.log(s, l.length, 'finds,', l.filter((f) => f.match.status === 'ok').length, 'with controls,', l.filter((f) => f.other?.status === 'ok').length, 'more with controls of other industries only,', JSON.stringify(why)); }
    const n = want.minutes.reduce((a, [, x, y]) => a + market.index.get(y) - market.index.get(x) + 1, 0); console.log(`${want.minutes.length} stocks, ${n} stock-days of minutes`);
  } else throw new Error('details or minutes?');
}
