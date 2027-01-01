// Price research — the update that runs by itself after every trading day. The plan grows by that day, and nothing in it is ever chosen again:
//   open      market days, lists, splits and payouts up to the last finished session
//   names     who changed its name, from public records (names.mjs)
//   details   company facts for stocks that could be similar to a new find; old facts are asked again
//   match     the similar stocks of the new finds, picked once and never again
//   records   for stocks the plan did not have yet: did they have another name before?
//   minutes   prices by the minute. A hold is asked for on the day it ends: after 0, 1, 5, 10 and 20 sessions
//   earnings  what the companies had filed by then (SEC)
// Between the steps the collector runs (collect.mjs). Then every number is worked out anew from the prices as recorded, old finds included, so a
// split or a name that becomes known later puts right what it touches. A step that was interrupted is simply done again.
//   node tools/prices/nightly.mjs <folder> <step>
import { pathToFileURL } from 'node:url';
import { lastFinished, sessionsBetween } from './collect.mjs';
import { epsOf, fetchEps } from './earnings.mjs';
import { readFinds } from './finds.mjs';
import { ask } from './industries.mjs';
import { eventsOf, openMarket } from './market.mjs';
import { companyAtSec, findNames, fromRecord, prices } from './names.mjs';
import { match, named, wantDetails, wantMinutes, wantPayouts } from './plan.mjs';
import { companies, shopping } from './results.mjs';
import { openStore, safe } from './store.mjs';

export const FACTS = [30, 90, 100], FIRST = '2026-12-23';       // how old a company's facts may be, see wantDetails; the first report, whose facts were looked up by hand, went up to FIRST
const KINDS = ['names', 'shells', 'reused', 'notSplits', 'drop', 'told'], none = () => Object.fromEntries(KINDS.map((k) => [k, []])), kindOf = (store, dir, day) => { let n = day; for (let i = 2; store.has(`${dir}/${n}`); i++) n = `${day}_${i}`; return `${dir}/${n}`; };

// every sighting ever handed over, each line once: finds/<day of the update>
export const findsOf = (store) => readFinds([...new Set(store.list('finds').flatMap((f) => store.read(`finds/${f}`).csv.trim().split('\n').filter(Boolean)))].join('\n'));
// screeners: [{ key, name }], the ones you built yourself, as they are now. day: the New York day of the hand-over. It is kept even without a new sighting, because it says up to when the finds are complete
export function addFinds(store, csv, day, screeners = []) { const known = new Set(store.list('finds').flatMap((f) => store.read(`finds/${f}`).csv.trim().split('\n'))), l = csv.trim().split('\n').filter((x) => x && !known.has(x)); readFinds(l.join('\n')); store.write(kindOf(store, 'finds', day), { exported: day, csv: l.join('\n'), ...(screeners.length ? { screeners } : {}) }); return l.length; }

export function open(store, last) {
  const want = store.read('want'), days = sessionsBetween(want.days[0], last); if (last < want.days.at(-1)) throw new Error(`the plan already goes to ${want.days.at(-1)}`);
  store.write('want', { ...want, days, lists: sessionsBetween(want.lists[0], last), splits: { from: want.splits.from, to: last }, payouts: wantPayouts(days) }); return { last, days: days.length };
}
// The finds of a session are matched together, once: `until` is the last session done. A sighting that comes later is told, not used
export function look(store) {
  const want = store.read('want'), last = want.days.at(-1), handed = store.list('finds').at(-1)?.slice(0, 10) ?? ''; if (!(handed > last)) throw new Error(`the finds of ${last} were not handed over yet (last time: ${handed || 'never'})`);
  const matched = store.has('matched') ? store.read('matched') : [], until = matched.reduce((a, f) => (f.entry.session > a ? f.entry.session : a), ''), market = openMarket(store, want.days), all = findsOf(store).filter((f) => f.entry.session <= last), key = (f) => `${f.screener}|${f.symbol}|${f.entry.session}`, done = new Set(matched.map(key));
  return { want, last, matched, until, market, fresh: named(all.filter((f) => f.entry.session > until), market), late: named(all.filter((f) => f.entry.session <= until), market).filter((f) => !done.has(key(f))).map(key) };
}

// New lines are tried on the prices together with all the old ones. One that does not fit is taken back, an old one too, and told
export function settle(store, sessions, found) {
  const add = { ...none(), ...found }, open_ = () => openMarket(store, sessions, eventsOf(store, undefined, [add]));
  for (let n = 0; ; n++) {
    try { open_(); break; } catch (e) { if (!e.line || n > 100) throw e; const [kind, t, d] = e.line, k = (add[kind] || []).findIndex((x) => x[0] === t && x[1] === d); if (k >= 0) add[kind] = add[kind].filter((_, j) => j !== k); else add.drop = [...add.drop, [kind, t, d, e.why]]; add.told = [...add.told, [t, d, '', e.why]]; }
  }
  const before = new Set(store.list('changes').flatMap((f) => store.read(`changes/${f}`).told.map(String))); add.told = add.told.filter((x) => !before.has(String(x)));
  if (KINDS.some((k) => add[k].length)) store.write(kindOf(store, 'changes', sessions.at(-1)), { day: sessions.at(-1), ...add }); return Object.fromEntries(KINDS.map((k) => [k, add[k].length]));
}
const codesOf = (store) => { const by = new Map(); for (const f of store.list('details')) { const x = store.read(`details/${f}`); if (x.sic) by.set(x.t, [...(by.get(x.t) || []), x.sic]); } return (t) => by.get(t) || []; };
export async function names(store, { askSec = companyAtSec, pause } = {}) {
  const { days, lists } = store.read('want'), last = days.at(-1), r = await findNames({ store, sessions: days, lists, splits: store.read(`splits/${last}`), have: eventsOf(store), codes: codesOf(store), ask: askSec, ...(pause ? { pause } : {}) }); return settle(store, days, r);
}
export function details(store) {
  const { want, market, fresh, late } = look(store), k = new Set((want.details || []).map(String)), add = wantDetails(fresh, market, FACTS).filter((x) => !k.has(String(x))); store.write('want', { ...want, details: [...(want.details || []), ...add] }); return { finds: fresh.length, late, details: add.length };
}
export async function industries(store, options = {}) { return { asked: (await ask(store, { day: store.read('want').days.at(-1), ...options })).length }; }
const missing = ({ want, market }) => want.details.filter(([t, d]) => !market.details(t).some((k) => k.d === d)).length;
export function pick(store) {
  const x = look(store), { matched, market, fresh } = x, n = missing(x); if (n) throw new Error(`${n} company facts are not collected yet`); if (!fresh.length) return { finds: 0 };
  const m = match(fresh, market).map((f) => ({ ...f, known: x.last }));      // the night of the choice: what is reported later (a split can come two months late) corrects prices, not the choice
  store.write('matched', [...matched, ...m]); return { finds: m.length, compared: m.filter((f) => f.match.status === 'ok').length, others: m.filter((f) => f.other?.status === 'ok').length };
}
// stocks the plan did not have yet
const unseen = (store, l) => l.filter(([t]) => !store.has(`minutes/${safe(t)}`));
export function records(store) { const { want, matched, market } = look(store), add = unseen(store, wantMinutes(matched, market)).map(([t]) => t).filter((t) => !(want.records || []).includes(t)); store.write('want', { ...want, records: [...(want.records || []), ...add] }); return { records: add.length }; }
export function minutes(store) {
  const { want, matched, market } = look(store), o = { sessions: want.days, at: prices(store, want.days), splits: store.read(`splits/${want.days.at(-1)}`) }, found = none(), have = eventsOf(store), known = (kind, x) => have[kind].some((y) => y[0] === x[0] && y[1] === x[1]);
  for (const [t, from] of unseen(store, wantMinutes(matched, market))) { if (!store.has(`names/${safe(t)}`)) continue; const r = fromRecord(t, store.read(`names/${safe(t)}`).events, want.days.indexOf(from), o); for (const k of ['names', 'reused']) found[k].push(...r[k].filter((x) => !known(k, x) && !(k === 'names' && known('shells', x)))); found.told.push(...r.told); }
  const told = settle(store, want.days, found), m = wantMinutes(matched, openMarket(store, want.days)); store.write('want', { ...want, minutes: m }); return { stocks: m.length, ...told };
}
// Growth Pullback looks at the earnings a company had filed: asked anew for the stocks of every new find
export async function earnings(store, { fetch = fetchEps, pause = 200 } = {}) {
  const { want, matched, market } = look(store), growth = matched.filter((f) => f.screener === 'growth-pullback'), cikOf = companies(store, market), known = epsOf(store), asked = store.list('eps').filter((f) => f.includes('-')).at(-1)?.slice(0, 10) ?? FIRST, need = new Set(), facts = {}, last = want.days.at(-1);
  for (const [t, l] of shopping(growth)) for (const f of l.values()) { const c = cikOf(t, market.index.get(f.entry.session)); if (c && (f.entry.session > asked || !known(c))) need.add(c); }
  for (const c of need) { const x = await fetch(c), old = known(c); if (!old || JSON.stringify(old) !== JSON.stringify(x)) facts[c] = x; if (pause) await new Promise((r) => setTimeout(r, pause)); }
  if (need.size) store.write(kindOf(store, 'eps', last), { asked: last, facts }); return { asked: need.size, changed: Object.keys(facts).length };
}
export const STEPS = { open: (store) => open(store, lastFinished()), names, details, industries, match: pick, records, minutes, earnings };

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.umask(0o077); const [folder, step] = process.argv.slice(2); if (!STEPS[step]) throw new Error(`${Object.keys(STEPS).join(', ')}?`);
  console.log(step, JSON.stringify(await STEPS[step](openStore(folder))));
}
