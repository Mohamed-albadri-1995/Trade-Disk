// Trade-Disk — the Data tab's API: the account's own records, in plain words. Read-only
// and owner-scoped: every read runs through the signed-in user's client, so row security
// returns only their rows, and only the tables in SPEC can be read.
//
// The list shows a few readable columns (values inside JSON columns are lifted out by the
// database, so a page stays small); opening a line fetches that one record in full.

import { listScreeners } from '../core/screeners.mjs';
import { oldScreen, HIDDEN } from '../core/screenNames.mjs';
import { parts } from '../core/calendar.mjs';
import { stockSections, dayOutcome } from '../core/stockDay.mjs';
import { allRows } from '../lib/pages.mjs';

// cols: 'key|Label|kind|json path'. The first column is the line's title, the second its
// subtitle. key = what identifies one record. find = the column the search box looks in.
const SPEC = {
  radar_register: { stock: true, group: 'What your screeners found', label: 'Stocks found', about: 'Every stock each screener found, one line per day.', key: ['day', 'screener', 'ticker'], find: 'ticker', by: 'screener', day: 'day', order: [['day', false], ['first_seen', false]],
    cols: ['ticker|Stock', 'name|Company|text|card->>n', 'screener|Screener|screener', 'day|Day|day', 'first_seen|First seen|time', 'price|Price|money|card->p', 'change|Change|pct|card->c', 'rvol|Relative volume|times|card->r', 'cap|Market cap|text|card->>cap', 'sector|Industry|text|card->>sec'] },
  radar_snapshot: { stock: true, group: 'What your screeners found', label: 'Every scan', about: 'What each scan returned, every 5 minutes while the market is open.', key: ['day', 'screener', 'taken_at', 'ticker'], find: 'ticker', by: 'screener', day: 'day', order: [['taken_at', false], ['ticker', true]],
    cols: ['ticker|Stock', 'name|Company|text|card->>n', 'screener|Screener|screener', 'taken_at|Scanned|datetime', 'price|Price|money|card->p', 'change|Change|pct|card->c', 'rvol|Relative volume|times|card->r', 'score|Activity|num|card->s'] },
  radar_snapshot_facts: { stock: true, group: 'What your screeners found', label: 'Stock analysis', about: 'The full analysis saved for each stock, once a day.', key: ['day', 'ticker'], find: 'ticker', day: 'day', order: [['day', false], ['ticker', true]], max: 1500,
    cols: ['ticker|Stock', 'name|Company|text|analysis->>name', 'day|Day|day', 'price|Price|money|analysis->technical->price', 'rsi|RSI|num|analysis->technical->rsi14', 'from_high|From 52-week high|pct|analysis->technical->distFromHighPct', 'taken_at|Saved|datetime'] },
  radar_shortlist: { group: 'What your screeners found', label: 'Shortlist', about: 'The stocks you starred.', key: ['ticker'], find: 'ticker', order: [['added_at', false]], cols: ['ticker|Stock', 'added_at|Starred|datetime'] },
  radar_screener: { group: 'What your screeners found', label: 'Screener settings', about: 'Your own screeners and the times each one runs.', key: ['id'], find: 'name', order: [['updated_at', false]], cols: ['name|Screener', 'description|Description', 'timezone|Time zone', 'updated_at|Last changed|datetime'] },
  radar_snapshot_label: { stock: true, group: 'What happened next', label: 'Day results', about: 'How each stock traded on the day it was found. SPY is there for comparison.', key: ['day', 'ticker'], find: 'ticker', day: 'day', order: [['day', false], ['ticker', true]], max: 20000,
    cols: ['ticker|Stock', 'day|Day|day', 'open|Open|money', 'high|High|money', 'low|Low|money', 'close|Close|money'] },
  radar_snapshot_market: { group: 'What happened next', label: 'Market state', about: 'What the whole market was doing at each scan.', key: ['taken_at'], day: 'day', order: [['taken_at', false]], max: 5000,
    cols: ['taken_at|Time|datetime', 'regime|Market|text|snapshot->regime->>output', 'bias|Bias|text|snapshot->regime->>bias', 'spy|SPY|text|snapshot->indexes->0->>price', 'vix|Volatility|text|snapshot->breadth->>volatility'] },
  trade: { group: 'Your trades', label: 'Trades', about: 'Every trade in your Journal.', key: ['id'], find: 'symbol', day: 'date', order: [['date', false], ['id', false]],
    cols: ['symbol|Stock', 'setup|Setup', 'side|Side', 'status|Status', 'date|Date|day', 'qty|Quantity|num', 'entry|Entry|money', 'exit|Exit|money', 'net|Profit or loss|signed', 'r|R|num'] },
  day_note: { group: 'Your trades', label: 'Day notes', about: 'The notes you wrote for each day.', key: ['day'], find: 'note', day: 'day', order: [['day', false]], cols: ['day|Day|day', 'note|Note', 'updated_at|Last changed|datetime'] },
  review_note: { group: 'Your trades', label: 'Reviews', about: 'Your longer reviews and lessons.', key: ['id'], find: 'title', order: [['created_at', false]], cols: ['title|Title', 'body|Review', 'created_at|Written|datetime'] },
  journal_account: { group: 'Your trades', label: 'Accounts', about: 'The trading accounts in your Journal.', key: ['id'], find: 'name', order: [['sort', true]], cols: ['name|Account', 'kind|Type', 'status|Status', 'note|Note'] },
  setup: { group: 'Your trades', label: 'Setups', about: 'The setup names you can give a trade.', key: ['id'], find: 'name', order: [['name', true]], cols: ['name|Setup', 'description|Description'] },
  lab_strategy: { group: 'Strategies and backtests', label: 'Strategies', about: 'The strategies you saved in the Lab.', key: ['id'], find: 'name', order: [['updated_at', false]], cols: ['name|Strategy', 'side|Side', 'version|Version|num', 'updated_at|Last changed|datetime'] },
  lab_strategy_version: { group: 'Strategies and backtests', label: 'Older versions', about: 'Every version of each strategy you saved.', key: ['strategy_id', 'version'], find: 'name', order: [['created_at', false]], cols: ['name|Strategy', 'version|Version|num', 'created_at|Saved|datetime'] },
  lab_backtest: { group: 'Strategies and backtests', label: 'Backtests', about: 'Every backtest you ran, with its trades.', key: ['id'], find: 'name', order: [['created_at', false]], max: 500, cols: ['name|Backtest', 'status|Status', 'created_at|Run|datetime'] },
  radar_history: { group: 'Old desk (before 20 October)', label: 'Stocks found', about: 'What the old desk’s screeners found.', key: ['screen', 'day', 'ticker'], find: 'ticker', by: 'screen', day: 'day', order: [['day', false], ['ticker', true]],
    cols: ['ticker|Stock', 'screen|Screener|screener', 'day|Day|day', 'first_seen|First seen|time'] },
  radar_history_outcome: { group: 'Old desk (before 20 October)', label: 'Day results', about: 'How far each of those stocks moved, measured in normal daily ranges.', key: ['src', 'day', 'ticker', 'variant'], find: 'ticker', day: 'day', order: [['day', false], ['ticker', true]],
    cols: ['ticker|Stock', 'day|Day|day', 'entry_price|Entry|money', 'up_r|Best move up|times', 'down_r|Worst move down|times', 'hh|Highest|money', 'll|Lowest|money'] },
  radar_screen_catalog: { group: 'Old desk (before 20 October)', label: 'Screener list', about: 'The screeners the old desk ran.', key: ['screen'], find: 'name', order: [['members', false]], cols: ['screen|Screener|screener', 'first_day|First day|day', 'last_day|Last day|day', 'days|Days|num'] },
};

const MAX_EXPORT = 50000;
const int = (n, d, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+n || d)));
const parsed = (spec) => spec.cols.map((c) => { const [key, label, kind = 'text', path] = c.split('|'); return { key, label, kind, path }; });
const specOf = (table) => { const s = Object.hasOwn(SPEC, table) ? SPEC[table] : null; if (!s) throw new Error('unknown table'); return s; };
// a value lifted by the database arrives under its key; otherwise walk the JSON path here
const valueOf = (r, c) => (r[c.key] !== undefined || !c.path ? r[c.key] : c.path.split(/->>?/).reduce((v, k) => v?.[k], r)) ?? null;
const lightSelect = (spec, cols) => [...new Set([...spec.key, ...cols.map((c) => (c.path ? `${c.key}:${c.path}` : c.key))])].join(',');

function narrow(q, spec, { q: text, day, screener }) {
  const t = String(text || '').trim().replace(/[%_\\]/g, '');
  if (t && spec.find) q = q.ilike(spec.find, spec.find === 'ticker' || spec.find === 'symbol' ? `${t}%` : `%${t}%`);
  if (spec.day && /^\d{4}-\d{2}-\d{2}$/.test(day || '')) q = q.eq(spec.day, day);
  if (spec.by && screener) q = q.eq(spec.by, screener);
  for (const [c, asc] of spec.order) q = q.order(c, { ascending: asc });
  return q;
}

async function screenerNames(sb) {
  const { data } = await sb.from('radar_screener').select('id,name,kind').eq('kind', 'custom');
  return { ...Object.fromEntries((data || []).map((r) => [r.id, r.name])), ...Object.fromEntries(listScreeners().map((s) => [s.key, s.name])) };
}
const named = (table, names) => (v) => (table.startsWith('radar_history') || table === 'radar_screen_catalog' ? oldScreen(v).name : names[v] || v);

// The screeners a list can be narrowed to.
async function choices(sb, spec, names) {
  if (!spec.by) return null;
  if (spec.by === 'screener') return Object.entries(names).map(([key, name]) => ({ key, name }));
  const { data } = await sb.from('radar_screen_catalog').select('screen,name').order('members', { ascending: false });
  return (data || []).filter((r) => !HIDDEN.has(r.screen)).map((r) => ({ key: r.screen, name: oldScreen(r.screen, r.name).name }));
}

// The list of records, grouped, each with a sentence saying what it is and how many lines.
export async function tables(sb) {
  const entries = Object.entries(SPEC);
  const counts = await Promise.all(entries.map(async ([t]) => { try { return (await sb.from(t).select('*', { count: 'exact', head: true })).count || 0; } catch { return 0; } }));
  return { tables: entries.map(([t, s], i) => ({ table: t, label: s.label, group: s.group, about: s.about, count: counts[i] })) };
}

// One page of readable lines. Each carries `_key`, which opens the full record.
export async function rows(sb, table, { page = 1, size = 50, q = '', day = '', screener = '' } = {}) {
  const spec = specOf(table), cols = parsed(spec);
  page = int(page, 1, 1, 1e6); size = int(size, 50, 1, 200);
  const from = (page - 1) * size;
  const [res, names] = await Promise.all([
    narrow(sb.from(table).select(lightSelect(spec, cols), { count: 'exact' }), spec, { q, day, screener }).range(from, from + size - 1),
    cols.some((c) => c.kind === 'screener') ? screenerNames(sb) : {}]);
  if (res.error) throw new Error(res.error.message);
  const nm = named(table, names);
  return {
    table, label: spec.label, group: spec.group, about: spec.about, canFind: !!spec.find, findIn: parsed(spec).find((c) => c.key === spec.find)?.label || '', hasDay: !!spec.day, stock: !!spec.stock, screeners: await choices(sb, spec, names),
    columns: cols.map(({ key, label, kind }) => ({ key, label, kind })),
    rows: (res.data || []).map((r) => ({ _key: Object.fromEntries(spec.key.map((k) => [k, r[k]])), ...Object.fromEntries(cols.map((c) => { const v = valueOf(r, c); return [c.key, c.kind === 'screener' && v ? nm(v) : v]; })) })),
    page, size, total: res.count || 0,
  };
}

// One record with everything in it.
export async function record(sb, table, keyJson) {
  const spec = specOf(table);
  let key; try { key = JSON.parse(keyJson); } catch { throw new Error('which record?'); }
  let q = sb.from(table).select('*');
  for (const k of spec.key) { if (key?.[k] == null) throw new Error('which record?'); q = q.eq(k, key[k]); }
  const { data, error } = await q.limit(1);
  if (error) throw new Error(error.message);
  if (!data?.[0]) throw new Error('This record no longer exists.');
  const { owner_id, ...row } = data[0];
  for (const k of ['screener', 'screen']) if (row[k]) row[k] = named(table, await screenerNames(sb))(row[k]);
  return { table, label: spec.label, record: row };
}

// Everything saved about one stock on one day, joined: the card, when each screener found
// it, every scan, the analysis, the day's prices and how it ended.
const minuteOf = (sec) => { const p = parts('America/New_York', new Date(sec * 1000)); return p.hh * 60 + p.mm; };
const clock = (iso) => { if (!iso) return '—'; const m = minuteOf(Date.parse(iso) / 1000); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export async function stock(sb, { ticker, day, screener = '', at = '' } = {}) {
  ticker = String(ticker || '').trim().toUpperCase();
  if (!ticker || !/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new Error('which stock and day?');
  const get = async (q) => { const { data, error } = await q; if (error) throw new Error(error.message); return data || []; };
  const on = (t, cols = '*', tk = ticker) => sb.from(t).select(cols).eq('ticker', tk).eq('day', day);
  const [regs, facts, labels, spys, names, scans] = await Promise.all([
    get(on('radar_register').order('first_seen')), get(on('radar_snapshot_facts').limit(1)), get(on('radar_snapshot_label').limit(1)), get(on('radar_snapshot_label', 'close,bars', 'SPY').limit(1)), screenerNames(sb),
    allRows(() => on('radar_snapshot', 'taken_at,screener,card').order('taken_at').order('screener'))]);
  if (!regs.length && !facts.length && !labels.length && !scans.length) throw new Error(`Nothing is saved for ${ticker} on that day.`);
  const opened = at ? scans.find((s) => s.screener === screener && Date.parse(s.taken_at) === Date.parse(at)) : null;
  const reg = regs.find((r) => r.screener === screener) || regs[0], card = opened?.card || reg?.card || scans.at(-1)?.card || null;
  const first = (regs.find((r) => r.screener === screener) || regs[0])?.first_seen || scans[0]?.taken_at || null;
  const analysis = facts[0]?.analysis || null, result = labels[0] || null;
  if (analysis) delete analysis.bars;
  const out = {
    ticker, day, name: card?.n || analysis?.name || null, card, cardAt: opened?.taken_at || reg?.updated_at || null, analysis,
    firstSeen: first ? clock(first) : null, firstSeenMin: first ? minuteOf(Date.parse(first) / 1000) - 570 : null,
    found: regs.map((r) => ({ name: names[r.screener] || r.screener, first: clock(r.first_seen), last: clock(r.last_live) })),
    scans: scans.map((s) => ({ at: s.taken_at, screener: names[s.screener] || s.screener, price: s.card?.p, change: s.card?.c, rvol: s.card?.r, score: s.card?.s })),
    result: result && { open: result.open, high: result.high, low: result.low, close: result.close, bars: result.bars },
    outcome: result && first ? dayOutcome(result.bars, Date.parse(first) / 1000, result.close, spys[0], minuteOf) : null,
  };
  const { analysis: _a, scans: _s, ...light } = out;
  return { ...light, ...stockSections(out) };
}

const csvCell = (v) => { if (v == null) return ''; const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

// Download what is on screen (same search and day). CSV: the readable columns, for a
// spreadsheet. JSON: every field of every record. `cut` says when the limit was reached.
export async function exportTable(sb, table, format = 'csv', filter = {}) {
  const spec = specOf(table), cols = parsed(spec), csv = format !== 'json';
  const max = csv ? MAX_EXPORT : Math.min(spec.max || MAX_EXPORT, MAX_EXPORT), step = csv || !spec.max ? 1000 : 100;
  const all = [];
  while (all.length < max) {
    const n = Math.min(step, max - all.length);
    const { data, error } = await narrow(sb.from(table).select(csv ? lightSelect(spec, cols) : '*'), spec, filter).range(all.length, all.length + n - 1);
    if (error) throw new Error(error.message);
    all.push(...(data || []));
    if (!data || data.length < n) break;
  }
  const name = `${spec.label} ${filter.day || new Date().toISOString().slice(0, 10)}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const base = { rows: all.length, cut: all.length >= max };
  if (!csv) return { ...base, filename: `${name}.json`, mime: 'application/json', content: JSON.stringify(all) };
  const nm = named(table, cols.some((c) => c.kind === 'screener') ? await screenerNames(sb) : {});
  const lines = [cols.map((c) => csvCell(c.label)).join(','), ...all.map((r) => cols.map((c) => { const v = valueOf(r, c); return csvCell(c.kind === 'screener' && v ? nm(v) : v); }).join(','))];
  return { ...base, filename: `${name}.csv`, mime: 'text/csv', content: '\uFEFF' + lines.join('\n') };
}
