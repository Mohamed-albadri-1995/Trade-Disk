// Trade-Disk — the intraday screener backtest API (the one the user actually asked
// for): take a SAVED strategy and run it, on real 1-minute bars, over the stocks a
// screener really surfaced on real days. It answers "if I had traded my strategy on
// what THIS screen showed me, that day, what would it have done?" — honouring the
// point-in-time rule (a stock is tradeable only from the minute it first appeared).
//
// Minute bars come from Polygon (free tier ≈ 5 requests/min). So a run is cache-first:
// it uses every bar already stored, fetches up to FETCH_BUDGET new stock-days, and
// reports how many still need bars. Re-run (after ~a minute) to fill the rest; once a
// stock-day is cached, later runs are instant. The run itself (over whatever is cached)
// is always complete and honest — coverage says exactly what it saw.
//
// Per-account data (history, strategies, the saved run, the bar cache) rides the
// signed-in user's RLS-scoped client `sb`. The engine (core/intradayBacktest.mjs) is
// pure; this layer only moves data in and out of it.

import { bars as fetchBars, hasKey } from '../providers/polygon.mjs';
import { run as runEngine } from '../core/intradayBacktest.mjs';
import { sideBps, dollarVolBefore } from '../core/costs.mjs';
import { finished } from '../core/outcomes.mjs';
import * as yahoo from '../providers/yahoo.mjs';
import { spread, takePart } from '../core/sample.mjs';
import { checkStrategy } from '../core/lab/validate.mjs';
import { policyOf } from '../core/lab/eligibility.mjs';
import { shownFill, strategyRef, runRecord } from '../core/lab/run.mjs';
import { findsOf, nameOfScreen } from '../core/finds.mjs';
import { screens as recorded } from './registers.mjs';
import { etDay } from '../core/register.mjs';
import { joinBars } from '../core/lab/prices.mjs';
import { summaryOf } from '../core/lab/summary.mjs';
import { allRows } from '../lib/pages.mjs';
import { getPolygonKey, polygonKeyStatus, savePolygonKey } from '../core/polygonKey.mjs';

const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const FETCH_BUDGET = 5;   // new stock-days fetched per run (Polygon free tier ≈ 5/min)
const MAX_PAIRS = 300;    // stock-days per part; a bigger screen is run part by part (core/sample.mjs)
const pairKey = (p) => `${p.day}|${p.ticker}`;

// ── the shared Polygon API key (server-only storage — core/polygonKey.mjs) ──
const getKey = (sb) => getPolygonKey(sb);
export const keyStatus = (sb) => polygonKeyStatus(sb);
export const saveKey = (sb, key) => savePolygonKey(sb, key);

// ── every screener with recorded finds: built-in, your own, then the old desk's ──
export async function screens(sb) {
  return (await recorded(sb)).map((s) => ({ screen: s.screen, name: s.name, group: s.group, first_day: s.first_day, last_day: s.last_day, days: s.days, members: s.members }));
}

// Radar already saves the day's 5-minute prices of every stock its screeners find, so a
// 5-minute test (and a 15-minute one, three candles joined) needs no other source.
export { joinBars };
async function radarBars(sb, pairs, cache, interval) {
  const need = pairs.filter((p) => !cache.get(pairKey(p))?.length); if (!need.length || interval === '1') return 0;
  const want = new Set(need.map(pairKey)), days = [...new Set(need.map((p) => p.day))], ticks = [...new Set(need.map((p) => p.ticker))]; let n = 0;
  for (let i = 0; i < ticks.length; i += 40) for (const r of await allRows(() => sb.from('radar_snapshot_label').select('day,ticker,bars').in('ticker', ticks.slice(i, i + 40)).in('day', days).order('day').order('ticker'), 200)) if (want.has(pairKey(r)) && r.bars?.length) { cache.set(pairKey(r), joinBars(r.bars.filter((b) => b.v > 0 || b.h > b.l), +interval / 5)); n++; }
  return n;
}

// Load whatever bars are already cached for these pairs (a cached row — even empty —
// counts as "known", so we never re-spend budget on a day that genuinely has no data).
async function loadCache(sb, pairs, interval) {
  const map = new Map();
  if (!pairs.length) return map;
  const want = new Set(pairs.map((p) => `${p.day}|${p.ticker}`));
  const days = [...new Set(pairs.map((p) => p.day))];
  const ticks = [...new Set(pairs.map((p) => p.ticker))];
  for (let i = 0; i < ticks.length; i += 100) {       // chunk tickers (keep the URL small)
    const batch = ticks.slice(i, i + 100);
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('polygon_bars')
        .select('ticker,day,bars').eq('interval', interval).in('ticker', batch).in('day', days).range(from, from + 999);
      if (error) throw new Error('polygon_bars: ' + error.message);
      for (const r of (data || [])) { const k = `${r.day}|${r.ticker}`; if (want.has(k)) map.set(k, r.bars || []); }
      if (!data || data.length < 1000) break;
    }
  }
  return map;
}

// Fetch up to FETCH_BUDGET missing stock-days from Polygon, cache each, stop on a 429.
async function fillCache(sb, uid, pairs, cache, key, mult, interval) {
  // in mixed order, so a half-filled test covers the whole period and not only its first days
  const need = spread(pairs.filter((p) => !cache.has(pairKey(p))), pairKey);
  let fetched = 0, tried = 0, rateLimited = false;
  for (const p of need) {
    if (tried++ >= FETCH_BUDGET) break;                // a failed request spends the free-tier budget too
    let r;
    try { r = await fetchBars(p.ticker, p.day, key, mult); }
    catch { continue; }                               // bad ticker/day — skip, try the next
    if (r.rateLimited) { rateLimited = true; break; }
    fetched++;
    const got = r.bars || [];
    cache.set(`${p.day}|${p.ticker}`, got);
    chk(await sb.from('polygon_bars').upsert(
      { owner_id: uid, ticker: p.ticker, day: p.day, interval, bars: got, n: got.length, fetched_at: new Date().toISOString() },
      { onConflict: 'owner_id,ticker,day,interval' }));
  }
  return { fetched, rateLimited, needed: need.length };
}

// What trading each stock-day costs, from its daily prices before that day. A stock whose
// daily prices cannot be read gets the middle estimate.
async function stockCosts(pairs) {
  const daily = {}, list = [...new Set(pairs.map((p) => p.ticker))];
  for (let i = 0; i < list.length; i += 8) { const { out } = await yahoo.charts(list.slice(i, i + 8), { range: '1y', interval: '1d' }); for (const [t, r] of Object.entries(out)) daily[t] = finished(r.bars, new Date()); }
  return (p) => { const d = daily[p.ticker], i = d ? d.findIndex((b) => b.day === p.day) : -1; return i > 0 ? sideBps({ price: d[i].o, dollarVol: dollarVolBefore(d, i) }) : sideBps({}); };
}

// Run one intraday backtest, persist it (kind 'intraday' in lab_backtest), return it.
export async function runIntraday(sb, uid, spec = {}) {
  const key = await getKey(sb);
  const strategy = spec.strategy;
  const v = checkStrategy(strategy);
  if (!v.ok) throw new Error('invalid strategy: ' + v.errors.join('; '));
  const screen = String(spec.screen || '').trim();
  if (!screen) throw new Error('pick a screener');

  const found = await findsOf(sb, screen, spec), today = etDay(), done = found.filter((f) => f.day < today);   // today's prices are not final yet
  if (!done.length) throw new Error(found.length ? 'this screener’s first stocks were found today. Minute tests start tomorrow, when the day’s prices are complete' : 'this screener has not recorded any stocks in this period yet. Give it a schedule in Radar, and test it the day after its first scan');
  const catName = await nameOfScreen(sb, screen), start = spec.start || done[0].day, end = spec.end || done.at(-1).day;
  const sources = {}; for (const f of done) sources[f.src] = (sources[f.src] || 0) + 1;
  const interval = ['1', '5', '15'].includes(String(spec.interval)) ? String(spec.interval) : '1';
  const mult = +interval;
  const all = done.map((f) => ({ day: f.day, ticker: f.ticker, firstSeenMin: f.min }));
  const pick = takePart(all, pairKey, MAX_PAIRS, spec.part), pairs = pick.items;
  const cache = await loadCache(sb, pairs, interval);
  const own = await radarBars(sb, pairs, cache, interval);
  if (!hasKey(key) && !pairs.some((p) => cache.get(pairKey(p))?.length)) throw new Error('Add your Polygon API key first (the field above): there are no saved prices for this test.');
  const fill = hasKey(key) ? await fillCache(sb, uid, pairs, cache, key, mult, interval) : { fetched: 0, rateLimited: false };

  const eligibility = { ...policyOf({ alreadyTrue: spec.eligibility?.alreadyTrue }), policy: 'same_day' };
  const opts = { interval, alreadyTrue: eligibility.alreadyTrue, fill: shownFill(spec.fill || 'next_open'), costBps: spec.costModel === 'auto' ? await stockCosts(pairs.filter((p) => cache.get(pairKey(p))?.length)) : Math.max(0, +spec.costBps || 0) }, costSaved = spec.costModel === 'auto' ? 'auto' : opts.costBps;
  const { report, trades } = await runEngine(pairs, cache, strategy, opts);

  const cached = pairs.filter((p) => cache.has(`${p.day}|${p.ticker}`)).length;
  const missing = pairs.length - cached;
  report.fetch = {
    universe: all.length, consideredThisRun: pairs.length, cached, missing, interval, fromRadar: own, skippedToday: found.length - done.length,
    part: pick.part, parts: pick.parts, fetchedThisRun: fill.fetched, rateLimited: fill.rateLimited,
    note: fill.rateLimited
      ? `Polygon's free limit (≈5/min) was hit — wait ~1 minute and run again to fetch the remaining ${missing}.`
      : (missing > 0
        ? `${missing} stock-day${missing === 1 ? '' : 's'} still need prices. ${hasKey(key) ? `Run again to fetch up to ${FETCH_BUDGET} more (about 5 a minute on Polygon’s free plan).` : 'Add a Polygon key to fetch them.'}`
        : `All ${pairs.length} stock-days have prices, so this run is complete.`),
    ...(all.length > MAX_PAIRS ? { capped: `This is part ${pick.part} of ${pick.parts}: ${pairs.length} of ${all.length} stock-days, mixed from the whole period. Run every part before you trust the result.` } : {}),
  };

  const tf = interval === '1' ? '1m' : `${interval}m`;
  const id = 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const name = `${catName} · ${tf} · ${start}→${end}${pick.parts > 1 ? ` · part ${pick.part}/${pick.parts}` : ''}`;
  const run = runRecord({ screener: { id: screen, name: catName, versions: [...new Set(done.map((f) => f.rules).filter(Boolean))], finds: done.length, days: new Set(done.map((f) => f.day)).size, sources }, universe: { kind: 'screener', symbols: new Set(all.map((p) => p.ticker)).size, stockDays: all.length }, strategy: await strategyRef(sb, strategy), timeframe: tf, start, end, eligibility,
    provider: [own && 'Radar’s saved 5-minute prices', cached > own && 'Polygon'].filter(Boolean).join(' and '), fill: opts.fill, cost: { model: spec.costModel === 'auto' ? 'auto' : 'fixed', bps: costSaved === 'auto' ? null : costSaved }, accounting: { mode: 'per trade' }, part: pick.part, parts: pick.parts, complete: !missing && pick.parts === 1 });
  report.run = run;
  await addSpy(sb, trades, interval);
  report.summary = summaryOf(trades, { intraday: true });
  chk(await sb.from('lab_backtest').insert({
    owner_id: uid, id, name, status: 'done',
    spec: { kind: 'intraday', ...(spec.batch && pick.parts > 1 ? { batch: String(spec.batch).slice(0, 40) } : {}), part: pick.part, screen, screenName: catName, start, end, interval, fill: opts.fill, costBps: costSaved, eligibility, strategy, run },
    report, trades,
  }));
  return { id, name, report, trades, spec: { kind: 'intraday', screen, start, end, interval, fill: opts.fill, costBps: costSaved } };
}

// What SPY did between the same two candles, from the 5-minute SPY prices Radar saves each day.
async function addSpy(sb, trades, interval) {
  if (interval === '1' || !trades.length) return;
  const days = [...new Set(trades.map((t) => t.day))], by = new Map();
  for (const r of await allRows(() => sb.from('radar_snapshot_label').select('day,bars').eq('ticker', 'SPY').in('day', days).order('day'), 100)) by.set(r.day, joinBars((r.bars || []).filter((b) => b.c != null), +interval / 5));
  for (const t of trades) { const b = by.get(t.day), i = b?.find((x) => x.t === t.entry_ts), o = b?.find((x) => x.t === t.exit_ts); if (i && o) t.spy = r2((o.c - i.o) / i.o * 100); }
}
const r2 = (x) => Math.round(x * 100) / 100;

export async function listIntraday(sb) {
  const rows = chk(await sb.from('lab_backtest').select('id,name,status,created_at,report,spec')
    .eq('spec->>kind', 'intraday').order('created_at', { ascending: false }).limit(50));
  return rows.map((r) => ({ id: r.id, name: r.name, status: r.status, created_at: r.created_at, headline: r.report?.headline || null, screen: r.spec?.screen || null }));
}
