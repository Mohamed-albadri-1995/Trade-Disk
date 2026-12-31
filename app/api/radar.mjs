// Trade-Disk — Radar's data API, on Supabase. Per-account data (shortlist, custom
// screeners + schedules) runs through the signed-in user's client (RLS-scoped);
// shared reads (the demo universe, the market snapshot, the feed config) come from
// the global tables any authenticated user may read. The live screener scans
// TradingView directly (no DB). Every function takes a per-request client `sb`.

import * as tv from '../providers/tradingview.mjs';
import * as yahoo from '../providers/yahoo.mjs';
import { COLUMNS, SCREENERS, listScreeners, getScreener, toCard, delayOf } from '../core/screeners.mjs';
import { conditionsToFilters, CLASSIFICATION } from '../core/screenerTranslate.mjs';
import { background, cachedNews, warmNews } from '../core/newsFlags.mjs';
import { allRows } from '../lib/pages.mjs';
import { runScreener, readRegister, rulesOf, tickerStamps } from '../core/register.mjs';
import { minuteIn, minutesOf, sessionIsToday, zoneOf } from '../core/calendar.mjs';
import { collect, collectionStatus } from '../core/collect.mjs';
import { computeLabels } from '../core/labels.mjs';
import { activeFor, getMode } from '../core/sources.mjs';
import { getMarket } from '../core/market.mjs';
import { getGroups } from '../core/oneilGroups.mjs';
import { buildAnalysis } from '../core/analysis.mjs';

const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
// A result limit from the page: 1..100, default 50 (a negative or junk value is the default).
const clampLimit = (v, dflt = 50) => { const n = Math.floor(+v); return Number.isFinite(n) && n >= 1 ? Math.min(100, n) : dflt; };

// A compact market read for the screener/register response, so running any scan
// carries the current broad-market regime to the UI (and the cards' market context).
function marketSummary(snap) {
  if (!snap) return null;
  return { regime: snap.regime?.output || null, bias: snap.regime?.bias || null, asOf: snap.asOf || null, live: !!snap.live };
}

function mapStock(r) {
  return {
    t: r.t, n: r.n, p: r.p, c: r.c, abs: r.abs, s: r.s, r: r.r, adr: r.adr, pm: r.pm,
    pmHigh: r.pm_high, pmLow: r.pm_low, pmRange: r.pm_range, pmPct: r.pm_pct,
    cap: r.cap, capBand: r.cap_band, sec: r.sec, mark: r.mark, color: r.color,
    tags: Array.isArray(r.tags) ? r.tags : [], ema: !!r.ema, stacked: !!r.stacked, news: !!r.news, cs: !!r.cs,
    changeLine: Array.isArray(r.change_line) ? r.change_line : [],
  };
}

export async function stocks(sb) {
  return chk(await sb.from('radar_stock').select('*').order('sort')).map(mapStock);
}
export async function shortlist(sb) {
  return chk(await sb.from('radar_shortlist').select('ticker').order('added_at')).map((r) => r.ticker);
}
export async function toggleShortlist(sb, uid, ticker) {
  const existing = chk(await sb.from('radar_shortlist').select('ticker').eq('ticker', ticker).limit(1));
  if (existing[0]) { chk(await sb.from('radar_shortlist').delete().eq('ticker', ticker)); return { ticker, saved: false }; }
  chk(await sb.from('radar_shortlist').insert({ owner_id: uid, ticker }));
  return { ticker, saved: true };
}

// The shortlist as full cards, quoted fresh from the scanner by ticker — so a starred
// stock shows on the Shortlist tab whichever screener it came from, not only when it is
// in the scan currently on screen. `missing` lists tickers the scanner no longer has.
export async function shortlistCards(sb) {
  const tickers = await shortlist(sb);
  if (!tickers.length) return { stocks: [], missing: [] };
  if (await getMode(sb) !== 'personal') return { stocks: [], missing: tickers, error: 'Live quotes run in Personal mode.' };
  try {
    const { rows } = await tv.scan({ filters: [{ left: 'name', operation: 'in_range', right: tickers }], columns: COLUMNS,
      sort: { sortBy: 'name', sortOrder: 'asc' }, range: [0, Math.min(500, tickers.length * 4)] });
    const by = {};   // one row per ticker; a listed exchange wins over an OTC line of the same name
    for (const r of rows) { const cur = by[r.ticker]; if (!cur || (cur._sym.startsWith('OTC:') && !r._sym.startsWith('OTC:'))) by[r.ticker] = r; }
    const stocks = tickers.filter((t) => by[t]).map((t, i) => ({ ...toCard(by[t], i), news: cachedNews(t) === true }));
    return { stocks, missing: tickers.filter((t) => !by[t]), delayMin: delayOf(rows) };
  } catch (e) { return { stocks: [], missing: tickers, error: String(e.message || e) }; }
}

// The exact sector / industry / exchange / country names the scanner uses, for the
// builder's pick-lists.
export const classification = () => CLASSIFICATION;

// The feed the Price group is on, so the view shows a live/demo badge honestly.
async function feedInfo(sb) {
  const first = (await activeFor(sb, 'price'))[0] || { id: 'demo' };
  const live = first.id !== 'demo' && first.usable && !(first.needsKey && !first.hasKey);
  const at = chk(await sb.from('app_setting').select('value').eq('key', 'radar_refreshed_at').limit(1))[0]?.value || null;
  return { mode: await getMode(sb), provider: first.id, live, at };
}

export async function bundle(sb) {
  const [s, sl, fe, cfg] = await Promise.all([stocks(sb), shortlist(sb), feedInfo(sb), screenerConfigs(sb)]);
  // The preset list is the built-ins PLUS the user's saved custom screeners, so a
  // custom screener is selectable and runs (into its own daily register) like any other.
  const custom = cfg.custom.map((c) => ({ key: c.id, name: c.name, note: c.description || 'Custom screener', conditions: c.conditions, custom: true }));
  return { stocks: s, shortlist: sl, feed: fe, screeners: [...listScreeners(), ...custom] };
}

export const screeners = () => listScreeners();

// What a screener the user built asks for. Its rules are fingerprinted from exactly this (core/register.mjs, rulesOf).
// One with a built-in's rules (the same rules at other times) also takes its order, so it is the same in every way.
export function customSpec(cfg) {
  const { filters, anyOf = null, unsupported } = conditionsToFilters(cfg.conditions || []), rules = JSON.stringify(filters);
  const same = SCREENERS.find((s) => JSON.stringify(s.filters) === rules);
  return { filters, anyOf: anyOf || null, sort: same?.sort || { sortBy: 'relative_volume_10d_calc', sortOrder: 'desc' }, unsupported };
}

// One of the user's own screeners looks at its own times only: "until 30 minutes after the open" must not get finds
// from the afternoon because the page was opened then. Outside its times the page gets today's finds
// with fresh prices and this note; nothing is added. The built-in ones still look whenever the page asks.
const resting = (r, now) => {
  const at = minuteIn(r.timezone, now), list = r.windows || [];
  if (!list.length || !sessionIsToday(now) || list.some((w) => at >= minutesOf(w.start) && at <= minutesOf(w.end))) return null;
  return `Looks only at ${list.map((w) => `${w.start}–${w.end}`).join(', ')} (${zoneOf(r.timezone).split('/').pop().replace(/_/g, ' ')} time). At other times it adds nothing; today’s finds get fresh prices.`;
};

// Run one screener (built-in OR saved custom) against the active engine and merge the
// results into today's register (the sticky list). Personal mode uses TradingView.
// Running any scan also force-refreshes the market snapshot, so the Market tab and the
// cards' market context update on every scan.
// `page`: asked by the open page, not by the schedule (see `resting`).
export async function scan(sb, uid, key, limit = 50, { page = false, now = new Date() } = {}) {
  limit = clampLimit(limit);
  if (await getMode(sb) !== 'personal') {
    return { key, error: 'The live screener runs in Personal mode (TradingView, personal-use). A licensed commercial screener is not wired yet.' };
  }
  const def = getScreener(key);
  let filters, anyOf = null, sort, name, unsupported = [], note = null;
  if (def) { filters = def.filters; sort = def.sort; name = def.name; }
  else {
    const cfg = await savedRow(sb, uid, key, 'custom');
    if (!cfg) return { key, error: `unknown screener "${key}"` };
    const t = customSpec(cfg);
    unsupported = t.unsupported;
    if (!t.filters.length && !t.anyOf) return { key, screener: cfg.name, error: 'This screener has no runnable conditions yet.', unsupported };
    filters = t.filters; anyOf = t.anyOf; sort = t.sort; name = cfg.name; note = page ? resting(cfg, now) : null;
  }
  let reg;
  try { reg = await runScreener(sb, uid, { key, filters, anyOf, sort, limit, rest: !!note }); }
  catch (e) {
    // Live scan failed (market closed, provider hiccup/rate-limit). Don't wipe the
    // day's sticky list — fall back to today's saved register so the stocks that
    // already appeared (now "not live") stay on screen instead of the view going blank.
    const saved = await readRegister(sb, key, uid).catch(() => null);
    if (saved && saved.count) return { key, screener: name, provider: 'tradingview', ...saved, stale: true, scanError: String(e.message || e) };
    return { key, screener: name, error: String(e.message || e) };
  }
  if (background.enabled) warmNews(sb, uid, key, reg.day, reg.stocks).catch(() => {});   // news flags, off the request path
  const market = await getMarket(sb, { force: true }).catch(() => null);
  return { screener: name, key, provider: 'tradingview', ...reg, market: marketSummary(market), unsupported, ...(note ? { note } : {}) };   // reg carries delayMin
}

// Builder "Run": preview the current (possibly unsaved) conditions live, without
// touching the register — a quick test of what the rules return right now.
export async function previewConditions(sb, body) {
  if (await getMode(sb) !== 'personal') return { error: 'The live screener runs in Personal mode (TradingView, personal-use).' };
  const t = conditionsToFilters(body?.conditions || []);
  if (!t.filters.length && !t.anyOf) return { error: 'No runnable conditions — add at least one the live scanner supports.', unsupported: t.unsupported };
  const sort = body?.sort || { sortBy: 'relative_volume_10d_calc', sortOrder: 'desc' };
  const { totalCount, rows } = await tv.scan({ filters: t.filters, anyOf: t.anyOf, columns: COLUMNS, sort, range: [0, clampLimit(body?.limit)] });
  return { provider: 'tradingview', totalCount, count: rows.length, stocks: rows.map(toCard), unsupported: t.unsupported, delayMin: delayOf(rows) };
}

// Today's register for a screener without running a new scan (page revisit / tab switch).
export async function register(sb, key, uid = null) { return readRegister(sb, key, uid); }

// Daily bars for one symbol (index/ETF/stock) — for the Market tab's quick chart popup.
export async function bars(sb, ticker) {
  const t = String(ticker || '').toUpperCase();
  if (!t) return { error: 'no symbol' };
  try {
    const { meta, bars } = await yahoo.chart(t, { range: '2y', interval: '1d' });
    return { symbol: t, name: meta?.shortName || meta?.longName || t, bars: (bars || []).map((b) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })) };
  } catch (e) { return { symbol: t, error: String(e.message || e) }; }
}

// ── data collection (the feature store for model-building) ──
// Collect a snapshot now for one screener (manual run of what the scheduler does).
export async function collectNow(sb, uid, key) { return collect(sb, uid, key, { page: true }); }
// What has been collected today (counts + the times snapshots were taken).
export async function collectStatus(sb) { return collectionStatus(sb); }
// Compute today's outcome labels now (normally the scheduler does this after the close).
// `day` (YYYY-MM-DD, optional) back-fills a past day — Yahoo keeps 5-minute bars for about a month.
export async function labelsNow(sb, uid, day) { return /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? computeLabels(sb, uid, day) : computeLabels(sb, uid); }
// Export a day's collected data (owner-scoped) as JSON, for model-building offline.
export async function exportData(sb, day) {
  const d = day || new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const [snapshots, market, facts, labels] = await Promise.all([
    // paged: a day is several thousand snapshot rows and the API caps a request at 1000
    allRows(() => sb.from('radar_snapshot').select('*').eq('day', d).order('taken_at').order('screener').order('ticker'), 500),
    allRows(() => sb.from('radar_snapshot_market').select('*').eq('day', d).order('taken_at'), 200),
    allRows(() => sb.from('radar_snapshot_facts').select('*').eq('day', d).order('ticker'), 100),
    allRows(() => sb.from('radar_snapshot_label').select('*').eq('day', d).order('ticker'), 100),
  ]);
  return { day: d, snapshots, market, facts, labels };
}

// The per-stock analysis workspace, live from Yahoo + SEC EDGAR. `scan` carries the
// card context (name/sector/cap) from the result the user opened, for fields Yahoo
// doesn't provide. The live market snapshot feeds the market-direction factor.
export async function analysis(sb, ticker, scan = null, uid = null) {
  const [market, stamps] = await Promise.all([
    getMarket(sb).catch(() => null),
    tickerStamps(sb, String(ticker || '').toUpperCase(), uid).catch(() => null),  // first-seen / last-live today, for the hero
  ]);
  try {
    const a = await buildAnalysis(ticker, { scan, market });
    return { ...a, stamps };
  } catch (e) {
    return { ticker, live: false, error: String((e && e.message) || e) };
  }
}

// Industry Group Leadership (O'Neil "L") — live S&P 500 group RS ranking, background-
// built and cached daily (core/oneilGroups.mjs). Returns {computing:true} while it builds.
export async function groups(sb) {
  return getGroups(sb);
}

// The market snapshot read model — live from Yahoo, lazily refreshed (core/market.mjs).
export async function market(sb) {
  return getMarket(sb);
}

// ── screener configs + scan schedules (per account) ──
export async function screenerConfigs(sb) {
  const rows = chk(await sb.from('radar_screener').select('*').order('sort').order('updated_at'));
  const custom = rows.filter((r) => r.kind === 'custom').map((r) => ({
    id: r.id, name: r.name, description: r.description || '', conditions: r.conditions || [],
    filters: (r.conditions || []).map((c) => c.metric), windows: r.windows || [], timezone: r.timezone,
  }));
  const schedules = {};
  for (const r of rows) if (r.kind === 'builtin') schedules[r.id] = { windows: r.windows || [], timezone: r.timezone };
  return { custom, schedules };
}

// An edit makes a new screener. Its rules and its times decide what a screener finds, so the finds
// of old and new ones in one list would mislead. Changed rules or times are saved as a new screener
// that starts without finds; the old one stays exactly as it was. Saved in place: a new name or
// description, and any edit of a screener that has not found anything yet, where nothing can mix.
const timesOf = (r) => JSON.stringify([zoneOf(r.timezone), (r.windows || []).map((w) => [w.start, w.end, Math.max(1, +w.every || 5)]).sort()]);
const savedRow = async (sb, uid, id, kind) => chk(await sb.from('radar_screener').select('*').eq('owner_id', uid).eq('id', id).eq('kind', kind).limit(1))[0];
const hasFinds = async (sb, uid, id) => chk(await sb.from('radar_register').select('day').eq('owner_id', uid).eq('screener', id).limit(1)).length > 0;
const writeRow = async (sb, uid, id, kind, r) => chk(await sb.from('radar_screener').upsert({
  owner_id: uid, id, kind, name: r.name, description: r.description || '', conditions: r.conditions || [],
  windows: r.windows || [], timezone: r.timezone || 'device', sort: r.sort || 0, updated_at: new Date().toISOString(),
}, { onConflict: 'owner_id,id' }));

// → { custom, schedules, made: { id, name, from } }: `made` tells the page that the edit became a new screener.
async function asNew(sb, uid, r, from) {
  const rows = chk(await sb.from('radar_screener').select('id, name').eq('owner_id', uid)), ids = new Set(rows.map((x) => x.id));
  const taken = new Set([...listScreeners(), ...rows].map((x) => x.name)), plain = r.name.replace(/ \(\d+\)$/, '');
  let t = Date.now(), name = r.name; while (ids.has(`scr-${t}`)) t++;
  for (let n = 2; taken.has(name); n++) name = `${plain} (${n})`;
  await writeRow(sb, uid, `scr-${t}`, 'custom', { ...r, name });
  return { ...(await screenerConfigs(sb)), made: { id: `scr-${t}`, name, from } };
}

export async function saveScreenerConfig(sb, uid, cfg) {
  if (!cfg || !String(cfg.name || '').trim()) throw new Error('a screener name is required');
  const id = cfg.id || ('scr-' + Date.now()), next = { ...cfg, name: String(cfg.name).trim() };
  // A custom screener may not take a built-in's key: it would overwrite that built-in's
  // saved schedule and could never run (the built-in definition always wins a scan).
  if (getScreener(id)) throw new Error(`"${id}" is a built-in screener — save your copy under a new name`);
  const old = cfg.id ? await savedRow(sb, uid, id, 'custom') : null;
  const edited = old && (timesOf(old) !== timesOf(next) || rulesOf(customSpec(old)) !== rulesOf(customSpec(next)));
  if (edited && await hasFinds(sb, uid, id)) return asNew(sb, uid, next, old.name);
  await writeRow(sb, uid, id, 'custom', next);
  return screenerConfigs(sb);
}

export async function deleteScreenerConfig(sb, uid, id) {
  chk(await sb.from('radar_screener').delete().eq('id', id).eq('kind', 'custom'));
  return screenerConfigs(sb);
}

// When a built-in looks. Its first times are its own; other times later make a screener of the
// user's with exactly its rules, and the built-in goes on as before.
export async function saveSchedule(sb, uid, key, body) {
  const def = getScreener(key);
  if (!def) throw new Error('unknown screener ' + key);
  const next = { name: def.name, windows: body?.windows || [], timezone: body?.timezone }, old = await savedRow(sb, uid, key, 'builtin');
  if (old?.windows?.length && next.windows.length && timesOf(old) !== timesOf(next) && await hasFinds(sb, uid, key)) return asNew(sb, uid, { ...next, description: `The rules of ${def.name}, at other times.`, conditions: def.conditions }, def.name);
  await writeRow(sb, uid, key, 'builtin', next);
  return screenerConfigs(sb);
}
