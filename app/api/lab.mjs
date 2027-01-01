// Trade-Disk — the Lab's API, on Supabase. Per-account data (strategies, their
// versions, backtests) runs through the signed-in user's RLS-scoped client `sb`.
// Market math and the backtest come from core/lab/* — the one engine the chart
// preview and the backtest share, so what you see is what it trades. Bars are
// free Yahoo daily.

import * as yahoo from '../providers/yahoo.mjs';
import { catalogue, compute, LIB } from '../core/lab/library.mjs';
import { simulate, explain, FILLS, primKey } from '../core/lab/evaluate.mjs';
import { qpPrims, provenance } from '../core/lab/qpprims.mjs';
import { runBacktest, stockCost } from '../core/lab/backtest.mjs';
import { screenReplay } from '../core/replay.mjs';
import { allRows } from '../lib/pages.mjs';
import { renameCatalog } from '../core/screenNames.mjs';
import { takePart } from '../core/sample.mjs';
import { TEMPLATES } from '../core/lab/templates.mjs';
import { checkStrategy, diffDocs, timeframeNotes, warmupOf } from '../core/lab/validate.mjs';
import { POLICIES, ALREADY, policyOf, dailyWindow } from '../core/lab/eligibility.mjs';
import { ENTRY_ASSUMPTIONS, shownFill, strategyRef, runRecord } from '../core/lab/run.mjs';
import { findsOf, nameOfScreen } from '../core/finds.mjs';
import { summaryOf } from '../core/lab/summary.mjs';
import { compareRuns } from '../core/lab/compare.mjs';
import { stockDay } from '../core/lab/prices.mjs';
import { finished } from '../core/outcomes.mjs';
import { closeMinute, parts } from '../core/calendar.mjs';
import { STATUSES, CRITERIA } from '../core/lab/playbook.mjs';
import { futuresMeta, futuresTrade, turned } from './labFutures.mjs';

const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const RANGES = { '6mo': '6mo', '1y': '1y', '2y': '2y', '5y': '5y' };

// The grammar + library meta the builder UI needs to offer rules and indicators.
export function meta() {
  return {
    primitives: catalogue(),
    sources: ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4', 'volume'],
    operators: [
      { op: 'gt', label: 'is above (>)' }, { op: 'lt', label: 'is below (<)' },
      { op: 'ge', label: 'at or above (≥)' }, { op: 'le', label: 'at or below (≤)' },
      { op: 'cross_above', label: 'crosses above' }, { op: 'cross_below', label: 'crosses below' },
      { op: 'eq', label: 'equals (=)' }, { op: 'neq', label: 'is not equal to (≠)' },
      { op: 'gt_pct', label: 'is above by ≥ %', pct: true }, { op: 'lt_pct', label: 'is below by ≥ %', pct: true },
      { op: 'rising', label: 'is rising', solo: true }, { op: 'falling', label: 'is falling', solo: true },
      { op: 'bounce_up', label: 'bounces up off' }, { op: 'bounce_down', label: 'bounces down off' },
    ],
    groups: ['AND', 'OR', 'ATLEAST', 'THEN'],
    fills: FILLS, entryAssumptions: ENTRY_ASSUMPTIONS, eligibility: { policies: POLICIES, already: ALREADY }, playbook: { statuses: STATUSES, criteria: CRITERIA },
    tradeFields: [{ id: 'pnl_pct', label: 'gain so far (%)' }, { id: 'bars_held', label: 'candles held' }, { id: 'entry', label: 'entry price' }],
    maths: [{ id: 'add', label: '+' }, { id: 'sub', label: '−' }, { id: 'mul', label: '×' }, { id: 'div', label: '÷' }],
    stopTypes: ['pct', 'atr', 'points', 'prim'],
    templates: TEMPLATES.map((t) => ({ id: t.id, name: t.name, side: t.side, about: t.about, doc: t.doc })), futures: futuresMeta(),
  };
}

// ── chart + preview ──
// Bars for a symbol, with any requested indicator overlays computed by the one
// library (never a second implementation on the client).
export async function chartData(symbol, range = '1y', overlays = []) {
  const { meta: m, bars } = await yahoo.chart(symbol, { range: RANGES[range] || '1y', interval: '1d' });
  const series = {};
  for (const ov of overlays || []) {
    if (!LIB[ov.name] && !ov.name?.includes('.')) continue;
    try { series[ov.key || ov.name] = compute(bars, ov).map((v) => (Number.isFinite(v) ? +v.toFixed(4) : null)); } catch { /* skip bad overlay */ }
  }
  return { symbol: symbol.toUpperCase(), name: m.shortName || m.longName || symbol.toUpperCase(), bars, overlays: series };
}

// Run one strategy over one symbol for the chart drawer: the trades it would have
// taken, the bars where entry is true, and the indicator overlays it references.
// Daily candles, or one day of 5/15/1-minute candles: a minute test works one day at a time, so
// its preview does too, from the same prices.
export async function preview(sb, symbol, strategy, opts = {}, deps = {}) {
  const v = checkStrategy(strategy, { draft: true });   // an unfinished strategy may still be looked at
  if (!v.ok) return { error: v.errors.join('; '), validation: v };
  const chart = deps.chart || yahoo.chart, sym = String(symbol).trim().toUpperCase(), tf = ['1', '5', '15'].includes(String(opts.timeframe)) ? String(opts.timeframe) : 'daily';
  const d = await chart(sym, { range: RANGES[opts.range] || '1y', interval: '1d' }), m = d.meta || {}, name = m.shortName || m.longName || sym;
  if (tf === 'daily') return { symbol: sym, name, timeframe: tf, provider: 'Yahoo daily', ...(await view(d.bars, strategy, opts)) };
  const past = finished(d.bars, new Date()).map((b) => b.day), day = /^\d{4}-\d\d-\d\d$/.test(opts.day || '') ? opts.day : past.at(-1);
  const { bars, provider } = await stockDay(sb, sym, day, tf, { chart });
  return { symbol: sym, name, timeframe: tf, day, provider, notes: timeframeNotes(strategy, tf), ...(await view(bars, strategy, opts, (e) => minute(bars[e].t) >= 0)) };
}
const minute = (t) => { const p = parts('America/New_York', new Date(t * 1000)); return p.hh * 60 + p.mm - 570; };
// Run the strategy over these candles and draw what it saw.
// One source of truth: the REAL qp library (Python) computes the indicators; the engine trades
// those exact series and the chart draws them (JS fallback if qp is down or doesn't cover one).
async function view(bars, strategy, opts, canEnter, extra = {}) {
  const prims = await qpPrims(bars, strategy);
  const { trades, entrySig, alreadyTrue } = simulate(bars, strategy, { fill: opts.fill, costBps: opts.costModel === 'auto' ? stockCost(bars) : +opts.costBps || 0, prims, canEnter, ...extra });
  const overlays = {};
  for (const ov of indicatorsIn(strategy)) {
    try {
      const vals = prims && prims.get(primKey({ name: ov.name, source: ov.source, params: ov.params, sub: ov.sub }));
      overlays[ov.key] = (vals || compute(bars, ov)).map((x) => (Number.isFinite(x) ? +x.toFixed(4) : null));
    } catch { /* skip */ }
  }
  const at = new Map(bars.map((b, i) => [b.t, i]));
  return {
    bars, overlays, alreadyTrue, warmup: warmupOf(strategy), indicators: provenance(strategy, prims),
    trades: trades.map((t) => ({ ...t, conditions: explain(bars, strategy.entry, at.get(t.signal_ts), { prims }) })),
    entryBars: entrySig.map((b, i) => (b ? bars[i].t : null)).filter(Boolean), lastEntryTrue: !!entrySig[bars.length - 1],
  };
}

// One trade of a finished test, on the candles it was tested on, worked out again the same way.
export async function tradeChart(sb, id, index, deps = {}) {
  const run = await getRun(sb, id), t = run?.trades?.[+index]; if (!t) throw new Error('that trade does not exist any more');
  if (run.spec?.kind === 'futures') return futuresTrade(sb, run, t, deps);
  const spec = t._spec || run.spec, strategy = spec.strategy; if (!strategy?.entry) throw new Error('this old test did not keep its strategy');
  const sym = t.symbol || t.ticker, chart = deps.chart || yahoo.chart, intraday = spec.kind === 'intraday', tf = intraday ? String(spec.interval) : 'daily'; let bars, provider, canEnter, found;
  if (intraday) {
    ({ bars, provider } = await stockDay(sb, sym, t.day, tf, { chart })); const seen = t.firstSeen ? +t.firstSeen.slice(0, 2) * 60 + +t.firstSeen.slice(3) - 570 : -1;
    bars = bars.filter((b) => minute(b.t) < closeMinute(t.day) - 570); canEnter = (e) => minute(bars[e].t) >= 0 && minute(bars[e].t) > seen; found = { day: t.day, min: seen < 0 && !t.firstSeen ? null : seen };
  } else {
    const years = (Date.now() / 1000 - (spec.start ? Date.parse(spec.start) / 1000 : 0)) / (365 * 86400) + 0.3;
    bars = (await chart(sym, { range: years <= 1 ? '1y' : years <= 2 ? '2y' : years <= 5 ? '5y' : years <= 10 ? '10y' : 'max', interval: '1d' })).bars; provider = 'Yahoo daily'; if (spec.end) bars = bars.filter((b) => b.t <= Date.parse(spec.end) / 1000 + 86400);
    const finds = spec.universe?.finds?.[sym]; canEnter = dailyWindow(bars, finds, spec.eligibility)?.canEnter; found = t.foundDay ? { day: t.foundDay, min: t.foundMin } : null;
  }
  const v = await view(bars, strategy, { fill: spec.fill, costModel: 'auto' }, canEnter, { alreadyTrue: spec.eligibility?.alreadyTrue });
  const same = v.trades.find((x) => (t.entry_ts ? x.entry_ts === t.entry_ts : minute(x.entry_ts) === (t.entryEt ? +t.entryEt.slice(0, 2) * 60 + +t.entryEt.slice(3) - 570 : -1)));
  return { symbol: sym, timeframe: tf, day: t.day || null, provider, bars: v.bars, overlays: v.overlays, trade: { ...t, _spec: undefined }, found, conditions: same?.conditions || null, targets: t.targets || same?.targets || [], levelRef: same?.levelRef ?? null, signal_ts: t.signal_ts ?? same?.signal_ts ?? null, changed: !same || Math.abs(same.entry - t.entry) > 0.006 };
}

// Pull the distinct primitive operands a strategy names, for charting.
function indicatorsIn(strat) {
  const out = new Map();
  const walk = (g) => { for (const r of g?.rules || []) { if (r.logic) { walk(r); continue; } for (const op of [r.left, r.right]) collect(op, out); } };
  const collect = (op, m) => {
    if (!op) return;
    if (op.kind === 'primitive') { const key = `${op.name}${op.sub ? '.' + op.sub : ''}_${JSON.stringify(op.params || {})}`; m.set(key, { key, name: op.name, sub: op.sub, source: op.source, params: op.params }); }
    if (op.kind === 'expr') { collect(op.left, m); collect(op.right, m); }
  };
  walk(strat.entry); walk(strat.exit);
  if (strat.risk?.sl?.type === 'prim') out.set('sl', { key: 'sl', name: strat.risk.sl.anchor, sub: strat.risk.sl.sub, source: strat.risk.sl.source, params: strat.risk.sl.params });
  return [...out.values()];
}

// ── strategies (per account) ──
export async function listStrategies(sb) {
  const rows = chk(await sb.from('lab_strategy').select('id,name,side,stage,version,created_at,updated_at,market:doc->>market').order('updated_at', { ascending: false }));
  return rows;
}
export async function getStrategy(sb, id) {
  const row = chk(await sb.from('lab_strategy').select('*').eq('id', id).limit(1))[0];
  return row || null;
}
export async function saveStrategy(sb, uid, body) {
  const doc = body?.doc || body;
  const v = checkStrategy(doc);
  if (!v.ok) throw new Error('invalid strategy: ' + v.errors.join('; '));
  const id = body.id || doc.id || ('str-' + Date.now().toString(36));
  const existing = chk(await sb.from('lab_strategy').select('version').eq('id', id).limit(1))[0];
  const version = (existing?.version || 0) + 1;
  const name = String(doc.name || 'Untitled strategy').slice(0, 120);
  const now = new Date().toISOString();
  chk(await sb.from('lab_strategy').upsert({
    owner_id: uid, id, name, side: doc.side || 'long', stage: doc.stage || 'development',
    doc: { ...doc, id, name }, version, updated_at: now,
    ...(existing ? {} : { created_at: now }),
  }, { onConflict: 'owner_id,id' }));
  chk(await sb.from('lab_strategy_version').insert({ owner_id: uid, strategy_id: id, version, name, doc: { ...doc, id, name }, ...(body.note ? { note: String(body.note).slice(0, 300) } : {}) }));
  return { id, version, name };
}
// Every version ever saved stays as it was; opening an old one and saving makes a new version.
export const validate = (doc, tf) => { const v = checkStrategy(doc); return { ...v, problems: [...v.problems, ...(v.ok ? timeframeNotes(doc, tf) : [])], ...(doc?.market === 'futures' ? { turned: v.ok ? turned(doc) : null } : {}) }; };
export async function listVersions(sb, id) {
  const rows = chk(await sb.from('lab_strategy_version').select('version,name,created_at,doc,note').eq('strategy_id', id).order('version', { ascending: false }));
  return rows.map((r, i) => ({ version: r.version, name: r.name, created_at: r.created_at, note: r.note || null, doc: r.doc, changed: rows[i + 1] ? diffDocs(rows[i + 1].doc, r.doc).map((d) => d.path) : [] }));
}
export async function compareVersions(sb, id, a, b) {
  const rows = chk(await sb.from('lab_strategy_version').select('version,doc').eq('strategy_id', id)), doc = (v) => { const r = rows.find((x) => x.version === +v); if (!r) throw new Error(`there is no version ${v}`); return r.doc; };
  return { a: +a, b: +b, changes: diffDocs(doc(a), doc(b)) };
}
// A strategy that a test or a Playbook used is put away, not deleted: its versions are part of
// that record. One nothing used is deleted for good.
export async function deleteStrategy(sb, id) {
  const books = chk(await sb.from('lab_playbook').select('id,name,status,config').eq('config->strategy->>id', id)), live = books.find((b) => b.status !== 'retired');
  if (live) throw new Error(`the Playbook “${live.name}” uses this strategy. Retire it first`);
  const used = books.length || chk(await sb.from('lab_backtest').select('id').eq('spec->run->strategy->>id', id).limit(1)).length;
  if (used) { chk(await sb.from('lab_strategy').update({ stage: 'archived', updated_at: new Date().toISOString() }).eq('id', id)); return { id, archived: true }; }
  chk(await sb.from('lab_strategy').delete().eq('id', id));
  chk(await sb.from('lab_strategy_version').delete().eq('strategy_id', id));
  return { id, deleted: true };
}
export async function unarchiveStrategy(sb, id) { chk(await sb.from('lab_strategy').update({ stage: 'development' }).eq('id', id)); return { id }; }

// ── backtests (per account) ──
const MAX_SYMBOLS = 60;

// → { symbols, finds? }. For a screener, finds says every day it found each stock: the test may
// not trade a stock before that, or it would use future knowledge (core/lab/eligibility.mjs).
async function resolveUniverse(sb, universe) {
  if (universe?.kind === 'shortlist') {
    const rows = chk(await sb.from('radar_shortlist').select('ticker').order('added_at'));
    return { symbols: rows.map((r) => r.ticker) };
  }
  if (universe?.kind === 'screener') {
    const screen = String(universe.screen || '').trim();
    if (!screen) throw new Error('pick a screener');
    const list = await findsOf(sb, screen, universe), finds = {}, versions = new Set(), src = {};
    for (const f of list) { (finds[f.ticker] ||= []).push({ day: f.day, min: f.min }); if (f.rules) versions.add(f.rules); src[f.src] = (src[f.src] || 0) + 1; }
    if (!list.length) throw new Error('this screener has not recorded any stocks in this period yet. Give it a schedule in Radar, and test it after its next scan');
    return { symbols: Object.keys(finds), finds, screener: { id: screen, name: await nameOfScreen(sb, screen), versions: [...versions], finds: list.length, days: new Set(list.map((f) => f.day)).size, sources: src } };
  }
  return { symbols: [...new Set((universe?.symbols || []).map((s) => String(s).trim().toUpperCase()).filter(Boolean))] };
}

export async function runBacktestApi(sb, uid, spec, deps = {}) {
  if (spec.strategy?.market === 'futures') throw new Error('this strategy is for futures: test it on the futures side');
  const uni = await resolveUniverse(sb, spec.universe);
  const pick = takePart(uni.symbols, (s) => s, MAX_SYMBOLS, spec.part), symbols = pick.items;
  if (!symbols.length) throw new Error('the universe is empty — add symbols, or save stocks to your watchlist in Radar first');
  const v = checkStrategy(spec.strategy);
  if (!v.ok) throw new Error('invalid strategy: ' + v.errors.join('; '));
  const id = 'bt-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const finds = uni.finds && Object.fromEntries(symbols.map((s) => [s, uni.finds[s]])), eligibility = uni.finds ? policyOf(spec.eligibility) : null;
  const runSpec = { ...spec, batch: spec.batch && pick.parts > 1 ? String(spec.batch).slice(0, 40) : undefined, fill: shownFill(spec.fill || spec.strategy.fill), eligibility, universe: { kind: spec.universe?.kind || 'symbols', ...(spec.universe?.screen ? { screen: spec.universe.screen } : {}), symbols, ...(finds ? { finds } : {}) } };
  runSpec.run = runRecord({ screener: uni.screener, universe: { kind: runSpec.universe.kind, symbols: pick.total }, strategy: await strategyRef(sb, spec.strategy), timeframe: 'daily', start: spec.start || null, end: spec.end || null, eligibility,
    provider: 'Yahoo daily', fill: runSpec.fill, cost: { model: spec.costModel === 'auto' ? 'auto' : 'fixed', bps: spec.costModel === 'auto' ? null : +spec.costBps || 0, feePerShare: +spec.feePerShare || 0, feeMin: +spec.feeMin || 0 }, accounting: spec.accounting || { mode: 'unit' }, part: pick.part, parts: pick.parts, complete: pick.parts === 1 });
  let out;
  try {
    out = await runBacktest(runSpec, deps);
    Object.assign(out.report.coverage, { found: pick.total, part: pick.part, parts: pick.parts, pointInTime: !!finds });
    out.report.run = runSpec.run;
    if (!deps.getBars) await addSpy(out.trades, runSpec, yahoo.chart).catch(() => {});       // no SPY prices: the comparison is left out
    else if (deps.spy) await addSpy(out.trades, runSpec, deps.spy);
    out.report.summary = summaryOf(out.trades);
  } catch (e) {
    chk(await sb.from('lab_backtest').insert({ owner_id: uid, id, name: spec.name || spec.strategy?.name || 'Backtest', status: 'error', spec: runSpec, error: String(e.message || e) }));
    throw e;
  }
  chk(await sb.from('lab_backtest').insert({
    owner_id: uid, id, name: spec.name || spec.strategy?.name || 'Backtest', status: 'done',
    spec: out.spec, report: out.report, trades: out.trades,
  }));
  return { id, status: 'done', report: out.report, trades: out.trades };
}

// What SPY did over the same candles, so a rising market is not mistaken for skill.
async function addSpy(trades, spec, chart) {
  if (!trades.length) return; const first = trades[0].entry_ts, { bars } = await chart('SPY', { range: Date.now() / 1000 - first > 5 * 365 * 86400 ? 'max' : '5y', interval: '1d' }), etd = (t) => parts('America/New_York', new Date(t * 1000)).date, by = new Map(bars.map((b) => [etd(b.t), b]));
  for (const t of trades) { const i = by.get(etd(t.entry_ts)), o = by.get(etd(t.exit_ts)), at = spec.fill === 'close' ? i?.c : i?.o; if (at && o?.c) t.spy = Math.round((o.c - at) / at * 10000) / 100; }
}

const LITE = 'id,name,status,created_at,error,kind:spec->>kind,batch:spec->>batch,part:spec->part,run:report->run,headline:report->headline,money:report->money,summary:report->summary';
const lite = (r) => { const s = r.summary ?? r.report?.summary ?? null; return { id: r.id, name: r.name, status: r.status, created_at: r.created_at, error: r.error || null, kind: r.kind ?? r.spec?.kind ?? 'daily', batch: r.batch ?? r.spec?.batch ?? null, run: r.run ?? r.report?.run ?? null, headline: r.headline ?? r.report?.headline ?? null, money: r.money ?? r.report?.money ?? '%', summary: s ? { ...s, tables: undefined } : null }; };
export async function listBacktests(sb) {
  const rows = chk(await sb.from('lab_backtest').select(LITE).order('created_at', { ascending: false }).limit(200)).map(lite), out = [], seen = new Map();
  // the parts of one big test are one line, opened together
  for (const r of rows) { if (!r.batch) { out.push(r); continue; } const g = seen.get(r.batch); if (g) { g.tested.push(r.run?.part); continue; } const x = { ...r, id: `all:${r.batch}`, name: r.name.replace(/ · part .*$/, ''), summary: null, headline: null, tested: [r.run?.part], parts: r.run?.parts }; seen.set(r.batch, x); out.push(x); }
  return out;
}
export async function getBacktest(sb, id) { const r = await getRun(sb, id); return r?.combined ? { ...r, trades: r.trades.map(({ _spec, ...t }) => t) } : r; }
// One test, or every part of a big one read together (id 'all:<batch>').
export async function getRun(sb, id) {
  if (!String(id).startsWith('all:')) { const r = chk(await sb.from('lab_backtest').select('*').eq('id', id).limit(1))[0]; return r ? full(r) : null; }
  const parts = (await allRows(() => sb.from('lab_backtest').select('*').eq('spec->>batch', id.slice(4)).eq('status', 'done').order('created_at'), 20)), by = new Map(parts.map((r) => [r.report?.run?.part, r])); if (!by.size) return null;   // a part run twice counts once, the latest
  const rows = [...by.values()], a = rows[0], n = a.report.run.parts, done = rows.length === n && rows.every((r) => r.report?.run?.status === 'completed' || (r.report?.fetch ? !r.report.fetch.missing : true)), run = { ...a.report.run, status: done ? 'completed' : 'partial', part: null, tested: rows.length, parts: n };
  const trades = rows.flatMap((r) => (r.trades || []).map((t) => ({ ...t, _spec: r.spec }))).sort((x, y) => (x.entry_ts ?? 0) - (y.entry_ts ?? 0)), intraday = a.spec.kind === 'intraday';
  return { id, name: a.name.replace(/ · part .*$/, ''), status: 'done', created_at: rows.at(-1).created_at, kind: intraday ? 'intraday' : 'daily', combined: true, run, spec: { ...a.spec, universe: undefined }, strategy: a.spec.strategy, trades, summary: summaryOf(trades, { intraday }), report: { run, coverage: join(rows.map((r) => r.report.coverage || {})), warnings: [] } };
}
const join = (list) => { const o = {}; for (const c of list) for (const [k, v] of Object.entries(c)) { if (typeof v === 'number' && !['part', 'parts', 'found'].includes(k)) o[k] = (o[k] || 0) + v; else if (Array.isArray(v)) o[k] = [...(o[k] || []), ...v]; else if (k === 'indicators') o[k] = { qp: [...new Set([...(o[k]?.qp || []), ...v.qp])], js: [...new Set([...(o[k]?.js || []), ...v.js])] }; else o[k] ??= v; } return o; };
const full = (r) => { const intraday = r.spec?.kind === 'intraday', replay = r.spec?.kind === 'screener-replay'; return { ...r, kind: r.spec?.kind || 'daily', run: r.report?.run || null, strategy: r.spec?.strategy || null, summary: replay ? null : r.report?.summary || summaryOf(r.trades || [], { intraday }) }; };

export async function compare(sb, ids) {
  const list = [...new Set(ids)].slice(0, 6), runs = (await Promise.all(list.map((id) => getRun(sb, id)))).filter(Boolean); if (runs.length < 2) throw new Error('pick at least two tests to compare');
  return { ...compareRuns(runs.map((r) => r.run)), runs: runs.map((r) => ({ id: r.id, name: r.name, kind: r.kind, created_at: r.created_at, run: r.run, summary: r.summary ? { ...r.summary, tables: undefined } : null, coverage: r.report?.coverage || null })) };
}
export async function deleteBacktest(sb, id) {
  const book = chk(await sb.from('lab_playbook').select('id,name,runs')).find((b) => (b.runs || []).includes(id)); if (book) throw new Error(`the Playbook “${book.name}” is based on this test, so it is kept`);
  chk(await (id.startsWith('all:') ? sb.from('lab_backtest').delete().eq('spec->>batch', id.slice(4)) : sb.from('lab_backtest').delete().eq('id', id)));
  return { id, deleted: true };
}

// ── screener replay (historical backtest over the migrated daily record) ──
// The pickable screens, with their window and size, for the replay chooser.
export async function replayScreens(sb) {
  const rows = chk(await sb.from('radar_screen_catalog')
    .select('screen,name,src,maps_to,status,filters,first_day,last_day,days,members')
    .order('members', { ascending: false }));
  return renameCatalog(rows);
}

// Run one replay, persist it (kind 'screener-replay' in lab_backtest), return it.
export async function runReplay(sb, uid, spec) {
  const out = await screenReplay(sb, spec);
  const id = 'rp-' + Date.now().toString(36);
  const name = `${out.report.screenName} replay · ${out.report.window.start}→${out.report.window.end}`;
  chk(await sb.from('lab_backtest').insert({
    owner_id: uid, id, name, status: 'done',
    spec: { kind: 'screener-replay', ...out.spec }, report: out.report, trades: out.trades,
  }));
  return { id, name, report: out.report, trades: out.trades, spec: out.spec };
}

export async function listReplays(sb) {
  const rows = chk(await sb.from('lab_backtest').select('id,name,status,created_at,report,spec')
    .eq('spec->>kind', 'screener-replay').order('created_at', { ascending: false }).limit(50));
  return rows.map((r) => ({ id: r.id, name: r.name, status: r.status, created_at: r.created_at, headline: r.report?.headline || null, screen: r.spec?.screen || null }));
}
