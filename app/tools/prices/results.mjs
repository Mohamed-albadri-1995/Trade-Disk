// Price research — measures every find and control and asks the evaluation engine.
//   node tools/prices/results.mjs <folder> earnings     past earnings of the stocks Growth Pullback needs (SEC, free)
//   node tools/prices/results.mjs <folder> measure 0/4  one quarter of the stocks, to run four at once
//   node tools/prices/results.mjs <folder> ruler 0/4    is U a fair ruler? Asked of the time before the first list; read it before any result
//   node tools/prices/results.mjs <folder> ruler
//   node tools/prices/results.mjs <folder> checks       how good the data is, in counts only: no move, no direction, no label
//   node tools/prices/results.mjs <folder> report       the answer, as <folder>/report.json.gz, and the page to read it, <folder>/report.html, and in parts
//                                                       for the tab in the tool (page/<version>_…; current.json.gz names the newest). Its words are the month's verdict (monthly.mjs)
// Refuses to report before everything planned is collected, so nobody can stop at a lucky moment.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { METHOD } from '../../core/evaluation/method.mjs';
import { isOwn } from '../../core/evaluation/plan.mjs';
import { clock } from '../../core/evaluation/time.mjs';
import { evaluate } from '../../core/evaluation/verdict.mjs';
import { jobs } from './collect.mjs';
import { epsOf, fetchEps, grew } from './earnings.mjs';
import { FEED_LATE, ownOf } from './finds.mjs';
import { openMarket } from './market.mjs';
import { dayResult, features, openStock, result } from './measure.mjs';
import { rulerCheck, rulerOf, sample } from './ruler.mjs';
import { openStore, safe } from './store.mjs';

const ok = (o) => o?.status === 'ok', keyOf = (f) => `${f.entry.session}|${f.entry.minute}|${f.discovered}`;
export function shopping(matched) {      // stock → every moment it has to be measured at, as find or control
  const out = new Map(); for (const f of matched) for (const t of [f.symbol, ...f.match.controls.map((c) => c.symbol), ...(f.other?.controls || []).map((c) => c.symbol)]) { if (!out.has(t)) out.set(t, new Map()); out.get(t).set(keyOf(f), f); } return out;
}
// the company behind a name at an entry: from the newest record known the day before, or else from the list of that day
export function companies(store, market) {
  const numbers = new Map(); return (t, i) => { const d = market.sessions[i - 1], s = market.share(t, i); if (!numbers.has(d)) numbers.set(d, new Map(store.read(`lists/${d}`).stocks.map((x) => [x[0], x[3]]))); return market.company(s, d)?.cik || numbers.get(d).get(s.name(i - 1)); };
}
// eps: session → the filed earnings of the company behind the name then, or null
export function measure(t, moments, { store, market, eps = null }) {
  const out = {}, at = [...moments].map(([k, f]) => ({ k, f, i: market.index.get(f.entry.session) }));
  for (const l of Map.groupBy(at, (x) => market.share(t, x.i)).values()) {       // nearly always one share; two when the name went to another
    const all = l.map((x) => x.i), s = openStock(store, market, t, Math.min(...all), Math.max(...all));
    for (const { k, f, i } of l) { const seen = clock(f.discovered - 60 * FEED_LATE), { dollarVol } = market.measures(t, market.sessions[i - 1], i), e = eps?.(i); out[k] = { listed: s.listed, ...result(s, market, f.entry, { dollarVol }), intraday: dayResult(s, market, f.entry, { dollarVol }), features: features(s, market, seen, e ? grew(e, seen.day) : null) }; }
  }
  return out;
}
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o?.[k] ?? null])), KEYS = [...Object.keys(METHOD.controls.calipers), 'sector'];
// what the engine wants: one row per find and holding time. Holds that cannot have ended yet are left out, by date alone
// swing and intraday are asked, corrected and shown apart
// A stock that is not on a US exchange is not judged at all: it is no find, no zero and nothing missing. `outside` names those finds
// by: 'match' = the main comparison. 'other' = the separate one with stocks of other industries, only for finds the main one could not compare
// own: the screeners you built yourself, all there ever were. That they picked the find and not the similar stocks is what is known about them (plan.mjs)
export function rowsFor(matched, of, market, track = 'swing', by = 'match', own = []) {
  const at = (m) => (track === 'swing' ? m.horizons : m.intraday), groups = [], facts = (f, m, picked) => (isOwn(f.screener) ? { ...m.features, picked } : m.features); for (const p of [...METHOD.plan[track], ...own.map((screener) => ({ screener }))]) for (const h of METHOD.tracks[track].horizons) groups.push({ screener: p.screener, rules: null, track, horizon: h, outside: matched.filter((f) => f.screener === p.screener && !of(f.symbol)[keyOf(f)].listed).map((f) => `${f.symbol}|${f.entry.session}`), rows: matched.filter((f) => f.screener === p.screener && (by === 'match' || f.other?.status === 'ok')).flatMap((f) => {
    const k = keyOf(f), own_ = of(f.symbol)[k], r = at(own_)[h]; if (!own_.listed || !r.due) return []; const i = market.index.get(f.entry.session), who = (t) => market.share(t, i).id, snapshot = pick(f[by].snapshot, ['id', 'asOf']);
    return [{ account: f.account, rules: null, symbol: f.symbol, stock: who(f.symbol), session: f.entry.session, sessionIndex: i, entry: pick(f.entry, ['session', 'minute']), late: own_.entry?.late ?? null, snapshot, same: f.match.available, others: f.other?.matched ?? 0, measures: pick(f[by].background, KEYS), features: facts(f, own_, 1), outcome: r.outcome, past: r.past ?? null, regime: r.regime ?? null, holds: r.holds || {},
      controls: f[by].controls.map((c) => { const m = of(c.symbol)[k]; return { symbol: c.symbol, stock: who(c.symbol), late: m.entry?.late ?? null, entry: pick(f.entry, ['session', 'minute']), snapshot, measures: c.measures, features: facts(f, m, 0), outcome: at(m)[h].outcome, past: at(m)[h].past ?? null, regime: at(m)[h].regime ?? null, hold: at(m)[h].holds?.long }; }) }];
  }) }); return groups;
}
// every hold without an end, by name, so what became of it can be looked up and entered in events.json with its source
export const unresolvedIn = (groups) => { const out = new Map(); for (const g of groups) for (const r of g.rows) for (const [role, symbol, t] of [['find', r.symbol, r.holds.long], ...r.controls.map((c) => ['control', c.symbol, c.hold])]) if (t?.status === 'unresolved') { const k = `${symbol}|${t.lastDay}`, x = out.get(k) || { symbol, lastDay: t.lastDay, find: 0, control: 0 }; x[role]++; out.set(k, x); } return [...out.values()]; };
// The reader's four words for the engine's answer; the engine's own answer always stands beside it.
// Coverage comes first: with more than a tenth of the finds without a result, the rest may not speak for them.
// Nothing is promising if the holds without an end could take its profit away, or if U was not shown to be a fair
// ruler for that holding time (ruler.mjs). Both can only take the word away, never give it.
export function label({ finds, missing, key, money: m = null, fair = true }) {
  if (finds && missing > 1 - METHOD.gate.coverage) return 'Not testable with current coverage';
  if (['preliminary', 'good'].includes(key) && m?.unresolved && !(m.lost?.average > 0)) return 'Insufficient data';
  if (['preliminary', 'good'].includes(key) && !fair) return 'Insufficient data';
  return { preliminary: 'Promising', good: 'Promising', none: 'No demonstrated advantage', unfavorable: 'No demonstrated advantage' }[key] || 'Insufficient data';
}
// Held to the end, after costs: 0.02 = 2% of what was put in. Every find is one equal bet. Drawdown: each day's
// finds together are one equal bet, in the order of their entry days; it is the deepest fall from a high, added up
// and not compounded. Overlapping holds make it a rough figure.
// Holds without an end stay in: every figure, risk included, is given three times. `completed` leaves
// them out, `atLastPrice` ends them at the last traded price, `lost` as a total loss. A case that
// cannot be known (a short has no largest loss) is null, never left out in silence.
const NOTHING = { holds: 0, winRate: null, average: null, worst: null, drawdown: null };
function figures(l) {       // l: [{ day, net }]
  if (!l.length) return { ...NOTHING }; let sum = 0, top = 0, deep = 0;
  for (const [, d] of [...Map.groupBy(l, (x) => x.day)].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { sum += mean(d.map((x) => x.net)); top = Math.max(top, sum); deep = Math.max(deep, top - sum); }
  return { holds: l.length, winRate: l.filter((x) => x.net > 0).length / l.length, average: mean(l.map((x) => x.net)), worst: l.reduce((a, x) => Math.min(a, x.net), Infinity), drawdown: deep };
}
export function money(holds) {       // holds: [{ day, t }], t = what measure.mjs says about one hold
  const done = holds.filter((x) => ok(x.t)).map((x) => ({ day: x.day, net: x.t.net })), open = holds.filter((x) => x.t?.status === 'unresolved'), as = (k) => (open.every((x) => x.t[k] != null) ? figures([...done, ...open.map((x) => ({ day: x.day, net: x.t[k] }))]) : null);
  return { unresolved: open.length, proceeds: holds.filter((x) => x.t?.exit === 'proceeds').length, completed: figures(done), atLastPrice: as('atLast'), lost: as('worst') };
}
export const moneyOf = (rows, side) => money(rows.map((r) => ({ t: r.holds[side], day: r.session })));
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export function summary(groups, evaluated, ruler = null) {
  return groups.map((g) => { const fair = !ruler || !!ruler[`${g.track}|${g.horizon}`]?.ok, a = evaluated.answers.filter((x) => x.screener === g.screener && x.horizon === g.horizon), at = (s) => a.find((x) => x.side === s), why = {}; for (const r of g.rows) if (!ok(r.outcome)) why[r.outcome.status] = (why[r.outcome.status] || 0) + 1;
    const pairs = g.rows.map((r) => ({ f: r.holds.long, c: r.controls.map((c) => c.hold).filter(ok) })).filter((x) => ok(x.f) && x.c.length >= METHOD.controls.fewest), E = at('long').evidence.all;
    // the finds and controls that traded in the very minute, on their own: a description beside the answer, never another question
    const band = (o, b) => (o.closing.band === b ? 1 : 0), sharp = g.rows.filter((r) => ok(r.outcome) && r.late === 0).map((r) => ({ r, c: r.controls.filter((c) => ok(c.outcome) && c.late === 0) })).filter((x) => x.c.length >= METHOD.controls.fewest), all = g.rows.flatMap((r) => r.controls), lost = {}; for (const c of all) if (!ok(c.outcome)) lost[c.outcome.status] = (lost[c.outcome.status] || 0) + 1;
    return { screener: g.screener, horizon: g.horizon, exactOnly: { finds: sharp.length, up: mean(sharp.map((x) => band(x.r.outcome, 'up'))), controlUp: mean(sharp.map((x) => mean(x.c.map((c) => band(c.outcome, 'up'))))), down: mean(sharp.map((x) => band(x.r.outcome, 'down'))), controlDown: mean(sharp.map((x) => mean(x.c.map((c) => band(c.outcome, 'down'))))) }, controls: { used: all.length, missing: lost, exactMinute: all.filter((c) => c.late === 0).length, fewMinutesLate: all.filter((c) => c.late > 0).length }, finds: g.rows.length, outside: g.outside?.length || 0, stocks: new Set(g.rows.map((r) => r.stock ?? r.symbol)).size, days: E.days, periods: E.blocks, missing: g.rows.length ? 1 - E.coverage : null, why, exactMinute: g.rows.filter((r) => r.late === 0).length, fewMinutesLate: g.rows.filter((r) => r.late > 0).length, matched: E.match.matched, match: E.match,
      long: at('long') && { key: at('long').key, why: at('long').why, q: at('long').q, both: at('long').both, up: E.matchedRate, controlUp: E.controlRate, lift: E.lift }, short: { key: at('short').key, why: at('short').why, both: at('short').both, down: at('short').evidence.all.matchedRate, controlDown: at('short').evidence.all.controlRate, lift: at('short').evidence.all.lift },
      // number 4: the share of the way that lies above the entry; the difference is counted towards buying
      space: E.lean,
      label: Object.fromEntries(['long', 'short'].map((side) => [side, label({ fair, finds: g.rows.length, missing: 1 - E.coverage, key: at(side).key, money: moneyOf(g.rows, side) })])), money: { finds: moneyOf(g.rows, 'long'), short: moneyOf(g.rows, 'short'), controls: money(g.rows.flatMap((r) => r.controls.map((c) => ({ t: c.hold, day: r.session })))) },
      afterCosts: { pairs: pairs.length, finds: mean(pairs.map((x) => x.f.net)), controls: mean(pairs.map((x) => mean(x.c.map((c) => c.net)))), costPct: mean(pairs.map((x) => x.f.costPct)) } }; });
}

// What can be known about the data before any result is seen: how many finds have prices, a U and similar stocks, and why the others have not
export const checks = (rows) => rows.map((r) => ({ screener: r.screener, horizon: r.horizon, finds: r.finds, outside: r.outside, answered: r.finds - Object.values(r.why).reduce((a, b) => a + b, 0), why: r.why, exactMinute: r.exactMinute, fewMinutesLate: r.fewMinutesLate, compared: r.matched, similar: r.controls, days: r.days, periods: r.periods, bought: r.money.finds.proceeds, unresolved: r.money.finds.unresolved }));

// a function, not awaited here: view.mjs imports this file, which must have finished loading by then
async function main() {
  const [folder, step, part = '0/1'] = process.argv.slice(2), store = openStore(folder), want = store.read('want'), left = jobs(want, store, want.days.at(-1)).length; if (left) throw new Error(`${left} things are not collected yet`);
  const market = openMarket(store, want.days), matched = store.read('matched'), growth = matched.filter((f) => f.screener === 'growth-pullback'), need = shopping(growth), cikOf = companies(store, market), entries = (t) => [...need.get(t).values()].map((f) => market.index.get(f.entry.session));
  if (step === 'earnings') { let n = 0; const none = new Set(); for (const t of need.keys()) for (const i of entries(t)) { const c = cikOf(t, i); if (!c) none.add(t); if (!c || store.has(`eps/${c}`)) continue; store.write(`eps/${c}`, await fetchEps(c)); n++; await new Promise((r) => setTimeout(r, 300)); } console.log(`${n} companies fetched, ${none.size} without a company number`); }
  else if (step === 'measure') { const [i, n] = part.split('/').map(Number), all = [...shopping(matched)].filter((_, k) => k % n === i), filed = epsOf(store); for (const [t, m] of all) { if (store.has(`measured/${safe(t)}`)) continue; const eps = (at) => { const c = cikOf(t, at); return c ? filed(c) : null; }; store.write(`measured/${safe(t)}`, measure(t, m, { store, market, eps: need.has(t) ? eps : null })); } console.log(`${all.length} stocks measured`); }
  else if (step === 'ruler') { const wanted = shopping(matched), first = (t) => Math.min(...[...wanted.get(t).values()].map((f) => market.index.get(f.entry.session))), once = new Map(); for (const t of [...wanted.keys()].sort()) { const { id } = market.share(t, first(t)); if (!once.has(id)) once.set(id, t); }      // a share with two names is asked once
    const names = sample(once.values()), done = names.filter((t) => store.has(`ruler/${safe(t)}`)); if (process.argv[4]) { const [i, n] = part.split('/').map(Number), mine = names.filter((_, k) => k % n === i); for (const t of mine) if (!store.has(`ruler/${safe(t)}`)) store.write(`ruler/${safe(t)}`, rulerOf(openStock(store, market, t, first(t)), market, want.lists[0])); console.log(`${mine.length} stocks`); return; }
    if (done.length < names.length) throw new Error(`${names.length - done.length} stocks are not checked yet: ruler 0/1`); const r = rulerCheck(names.map((t) => store.read(`ruler/${safe(t)}`))); store.write('ruler', r); for (const [k, x] of Object.entries(r)) for (const a of x.at) console.log(k.padEnd(15), `minute ${a.minute}`, `${a.moves} moves of ${a.stocks} stocks, ${a.noU} without U`, a.strong == null ? '' : `strong ${(100 * a.strong).toFixed(1)}% = up ${(100 * a.up).toFixed(1)} + down ${(100 * a.down).toFixed(1)}; beyond 2 U ${(100 * a.far).toFixed(1)}%`, a.why || 'fair'); }
  else if (step === 'report' || step === 'checks') { if (!store.has('ruler')) throw new Error('first check U: results.mjs <folder> ruler'); const own = ownOf(store), mine = own.map((s) => s.key), ruler = store.read('ruler'), cache = new Map(), of = (t) => { if (!cache.has(t)) cache.set(t, store.read(`measured/${safe(t)}`)); return cache.get(t); }, groups = [...rowsFor(matched, of, market, 'swing', 'match', mine), ...rowsFor(matched, of, market, 'intraday', 'match', mine)], e = evaluate(groups), used = new Set((want.minutes || []).map(([t]) => t)), out = { unresolved: unresolvedIn(groups), doubtful: market.doubtful.filter(([t]) => used.has(t)), until: want.days.at(-1), finds: matched.length, method: e.method, status: e.status, questions: e.questions, verdicts: e.verdicts, ruler, rows: summary(groups, e, ruler) };
    if (step === 'checks') { for (const r of checks(out.rows)) console.log(JSON.stringify(r)); console.log(JSON.stringify({ unresolved: out.unresolved, doubtful: out.doubtful })); return; }
    store.write('report', out);
    const { viewOf } = await import('./view.mjs'), { pageOf } = await import('./page.mjs'), { partsOf, verdictOf } = await import('./monthly.mjs'), { listScreeners } = await import('../../core/screeners.mjs'), until = want.days.at(-1), view = verdictOf(store, viewOf(groups, e, { names: Object.fromEntries([...listScreeners(), ...own].map((s) => [s.key, s.name])), gone: own.filter((s) => s.gone).map((s) => s.key), planned: matched, ruler, other: [...rowsFor(matched, of, market, 'swing', 'other', mine), ...rowsFor(matched, of, market, 'intraday', 'other', mine)] }), want.days); writeFileSync(join(store.root, 'report.html'), pageOf(view), { mode: 0o600 });
    const taken = new Set(store.list('page').map((f) => f.replace(/_(summary|[a-z0-9]+_\d+)$/, ''))); let version = until; for (let n = 2; taken.has(version); n++) version = `${until}-${n}`; const { summary: first, parts } = partsOf(view); for (const [n, x] of Object.entries(parts)) store.write(`page/${version}_${n}`, x); store.write(`page/${version}_summary`, first); store.write('current', { version, until, method: e.method, made: new Date().toISOString() });
    console.log(JSON.stringify(out.rows.map((r) => [r.screener, r.horizon, r.finds, r.long.key]))); }
  else throw new Error('earnings, measure, ruler, checks or report?');
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
