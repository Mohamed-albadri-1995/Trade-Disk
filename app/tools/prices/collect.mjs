// Price research — collects what the evaluation needs, step by step, into the private folder.
//   POLYGON_KEY_FILE=… node tools/prices/collect.mjs <folder> <minutes to run>
// It can be stopped at any moment and carries on where it was. Everything is stored exactly as
// recorded (not adjusted for splits); splits are kept beside it. A price that does not exist is not
// stored, so it stays missing. Reads: <folder>/want.json.gz, written by plan.mjs. No database, no purchases.
import { pathToFileURL } from 'node:url';
import { clock, isSession, nextSession } from '../../core/evaluation/time.mjs';
import { Restricted, client, readKey } from './client.mjs';
import { again, kept, openStore, pack, safe } from './store.mjs';

export const sessionsBetween = (from, to) => { const out = []; for (let d = isSession(from) ? from : nextSession(from); d <= to; d = nextSession(d)) out.push(d); return out; };
// the last session that is certainly finished: the free plan is end-of-day, and late corrections arrive overnight
export const lastFinished = (now = Date.now()) => { const today = clock(now / 1000).day; return sessionsBetween(new Date(Date.parse(today) - 12 * 864e5).toISOString().slice(0, 10), today).filter((d) => d < today).at(-1); };
const PAGE = 50000;

export const beside = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
// want: { days: [session], lists: [session], splits: { from, to }, payouts: [[from, to]], details: [[ticker, date]], records: [ticker], minutes: [[ticker, from, to]] }
// file: where it goes, if there is already a file about that name for another time
export function jobs(want, store, last) {
  const out = [], facts = kept(store, 'details'), bars = kept(store, 'minutes');
  for (const d of want.lists || []) if (d <= last && !store.has(`lists/${d}`)) out.push({ kind: 'list', d });
  for (const d of want.days || []) if (d <= last && !store.has(`days/${d}`)) out.push({ kind: 'day', d });
  if (want.splits && !store.has(`splits/${want.splits.to}`)) out.push({ kind: 'splits', ...want.splits });
  for (const [from, to] of want.payouts || []) if (to <= last && !store.has(`payouts/${to}`)) out.push({ kind: 'payouts', from, to });
  for (const [t, d] of want.details || []) { const l = facts(t); if (!l.some((x) => x.d === d)) out.push({ kind: 'details', t, d, ...(l.length ? { file: again(t, d) } : {}) }); }
  for (const t of want.records || []) if (!store.has(`names/${safe(t)}`)) out.push({ kind: 'record', t });
  for (const [t, from, end] of want.minutes || []) {
    const l = bars(t), to = end < last ? end : last; if (!l.length) { out.push({ kind: 'minutes', t, from, to }); continue; }
    const a = l.reduce((x, y) => (y.from < x ? y.from : x), l[0].from), z = l.reduce((x, y) => (y.to > x ? y.to : x), l[0].to);
    if (from < a) out.push({ kind: 'minutes', t, from, to: beside(a, -1), file: again(t, from) }); if (to > z) out.push({ kind: 'minutes', t, from: beside(z, 1), to, file: again(t, beside(z, 1)) });
  }
  return out;
}

export async function run(job, api, store) {
  const { t, d } = job, enc = encodeURIComponent, file = job.file || (t && safe(t));
  if (job.kind === 'day') {
    const j = await api.get(`/v2/aggs/grouped/locale/us/market/stocks/${d}?adjusted=false&include_otc=false`), r = j?.results || [];
    if (r.length < 5000) throw new Error(`${d}: only ${r.length} stocks in the whole market, something is wrong`);
    return store.write(`days/${d}`, { d, T: r.map((x) => x.T), o: r.map((x) => x.o), h: r.map((x) => x.h), l: r.map((x) => x.l), c: r.map((x) => x.c), v: r.map((x) => x.v) });
  }
  if (job.kind === 'list') {
    const r = await api.all(`/v3/reference/tickers?market=stocks&active=true&date=${d}&limit=1000&sort=ticker`);
    if (r.length < 5000 || new Set(r.map((x) => x.ticker)).size < r.length) throw new Error(`${d}: the market list has ${r.length} rows, or a stock twice`);
    return store.write(`lists/${d}`, { d, stocks: r.map((x) => [x.ticker, x.type || null, x.primary_exchange || null, x.cik || null, x.composite_figi || null]) });
  }
  if (job.kind === 'splits') return store.write(`splits/${job.to}`, (await api.all(`/v3/reference/splits?execution_date.gte=${job.from}&execution_date.lte=${job.to}&limit=1000&sort=execution_date`)).map((x) => [x.ticker, x.execution_date, x.split_from, x.split_to]));
  if (job.kind === 'payouts') {      // cash per share, five cents or more: whether that was much only the price beside it can tell
    const r = await api.all(`/v3/reference/dividends?ex_dividend_date.gte=${job.from}&ex_dividend_date.lte=${job.to}&cash_amount.gte=0.05&limit=1000&sort=ex_dividend_date`); if (!r.length) throw new Error(`${job.from} to ${job.to}: nobody paid anything, something is wrong`);
    return store.write(`payouts/${job.to}`, r.map((x) => [x.ticker, x.ex_dividend_date, x.cash_amount, x.currency || null, x.dividend_type || null, x.frequency ?? null]));
  }
  if (job.kind === 'details') {
    const r = (await api.get(`/v3/reference/tickers/${enc(t)}?date=${d}`))?.results;
    return store.write(`details/${file}`, r ? { t, d, type: r.type || null, sic: r.sic_code || null, shares: r.weighted_shares_outstanding || r.share_class_shares_outstanding || null, cik: r.cik || null, figi: r.composite_figi || null } : { t, d, missing: true });
  }
  if (job.kind === 'record') return store.write(`names/${file}`, { t, events: ((await api.get(`/vX/reference/tickers/${enc(t)}/events?types=ticker_change`))?.results?.events || []).filter((e) => e.ticker_change?.ticker && e.date).map((e) => [e.ticker_change.ticker, e.date]) });       // the names this share had, each with its first day
  // minutes: pages of up to 50,000, each saved at once, joined only when the last one is there
  const parts = store.list(`parts/${file}`), rows = []; let from = job.from;
  for (const p of parts) { const x = store.read(`parts/${file}/${p}`); if (x.next) from = x.next; else return finish(); }
  for (let n = parts.length; ; n++) {
    const j = await api.get(`/v2/aggs/ticker/${enc(t)}/range/1/minute/${from}/${job.to}?adjusted=false&sort=asc&limit=${PAGE}`), r = j?.results || [], more = r.length >= PAGE || !!j?.next_url;
    for (let i = 1; i < r.length; i++) if (!(r[i].t > r[i - 1].t)) throw new Error(`${t}: bars out of order`);
    if (more && !r.length) throw new Error(`${t}: an empty page that says there is more`);
    const next = more ? r.at(-1).t + 60000 : null; store.write(`parts/${file}/${String(n).padStart(3, '0')}`, { next, ...pack(r) }); if (!next) return finish(); from = next;
  }
  function finish() { for (const p of store.list(`parts/${file}`)) rows.push(p); store.write(`minutes/${file}`, { t, from: job.from, to: job.to, parts: rows, ...(job.file ? { file } : {}) }); }
}

// A company fact, an old name or a stock's minutes that could not be had on three different days, while the market's own prices could, is given up:
// written down as missing, with the reason, so that one stock cannot stop every later report. What it leaves out is counted as left out, never as a
// move of 0. A day of the whole market is never given up
export const GIVE_UP = 3; const MARKET = ['list', 'day', 'splits', 'payouts'];
const nothing = (j, why) => (j.kind === 'details' ? [`details/${j.file || safe(j.t)}`, { t: j.t, d: j.d, missing: true, why }] : j.kind === 'record' ? [`names/${safe(j.t)}`, { t: j.t, events: [], why }] : [`minutes/${j.file || safe(j.t)}`, { t: j.t, from: j.from, to: j.to, parts: [], why, ...(j.file ? { file: j.file } : {}) }]);

export async function collect({ store, api, minutes, now = Date.now, log = console.log }) {
  const end = now() + minutes * 60000, last = lastFinished(now()), bad = [], missed = []; if (!store.has('want')) throw new Error('nothing to collect: run plan.mjs first');
  const failed = store.has('state') ? store.read('state').failed || {} : {}, today = clock(now() / 1000).day;       // job → the days on which it failed
  const todo = jobs(store.read('want'), store, last); let done = 0, row = 0;
  const state = (status, extra = {}) => { const s = { status, done, left: todo.length - done - bad.length, bad, calls: api.calls(), at: new Date(now()).toISOString(), ...(Object.keys(failed).length ? { failed } : {}), ...extra }; store.write('state', s); return s; };
  for (const job of todo) {
    if (now() >= end) return state('paused');
    try { await run(job, api, store); done++; row = 0; } catch (e) {
      if (e instanceof Restricted) { log(e.message); return state('restricted', { why: e.message, job }); }
      bad.push([job.kind, job.t || job.d || '', e.message]); missed.push([job, e.message]); log(job.kind, job.t || job.d || '', e.message); if (++row >= 5) return state('stopped', { why: 'five failures in a row' });
    }
    if (done % 50 === 0) { const s = state('running'); log(`${job.kind}: ${s.done} done, ${s.left} left, ${s.calls} requests`); }
  }
  if (!missed.some(([j]) => MARKET.includes(j.kind))) for (const [j, why] of missed) {
    const id = [j.kind, j.t, j.from || j.d || ''].join(' '); failed[id] = [...new Set([...(failed[id] || []), today])]; if (failed[id].length < GIVE_UP) continue;
    store.write(...nothing(j, why)); delete failed[id]; bad.splice(bad.findIndex((x) => x[0] === j.kind && x[1] === j.t), 1); done++; log('given up', id, why);
  }
  return state(bad.length ? 'finished with gaps' : 'finished');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [folder, minutes] = process.argv.slice(2); process.umask(0o077);
  const s = await collect({ store: openStore(folder), api: client({ key: readKey(process.env.POLYGON_KEY_FILE) }), minutes: Number(minutes) || 60 });
  console.log(JSON.stringify({ ...s, bad: s.bad.slice(0, 10) })); process.exitCode = s.status === 'restricted' ? 3 : s.status === 'stopped' ? 1 : 0;
}
