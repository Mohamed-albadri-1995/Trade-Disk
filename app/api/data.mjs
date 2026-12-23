// Trade-Disk — the Data tab's API: the account's database tables as they are, every column,
// readable. Read-only and owner-scoped: every read runs through the signed-in user's client,
// so row security returns only their rows, and only the tables in SPEC can be read.
//
// A JSON column is opened up into one column per value ('card->p'), so nothing hides in a
// blob; a list of records inside a cell is summarised there and shown in full on its row.
// Any column can be sorted or filtered, including those inside JSON.

import { listScreeners } from '../core/screeners.mjs';
import { oldScreen, HIDDEN } from '../core/screenNames.mjs';
import { parts } from '../core/calendar.mjs';
import { stockSections, dayOutcome } from '../core/stockDay.mjs';
import { allRows } from '../lib/pages.mjs';

// cols: 'key|label|kind|json path' — the columns that come first; every other column follows.
// key = what identifies one row. find = the column the search box looks in. lift = the parts
// of a large JSON column to read (the rest of it is on the row's own page).
const SPEC = {
  radar_register: { stock: true, group: 'What your screeners found', label: 'Stocks found', about: 'Every stock each screener found, one line per day.', key: ['day', 'screener', 'ticker'], find: 'ticker', by: 'screener', day: 'day', order: [['day', false], ['first_seen', false]],
    cols: ['ticker|Stock', 'name|Company|text|card->>n', 'screener|Screener|screener', 'day|Day|day', 'first_seen|First seen|time', 'price|Price|money|card->p', 'change|Change|pct|card->c', 'rvol|Relative volume|times|card->r', 'cap|Market cap|text|card->>cap', 'sector|Industry|text|card->>sec'] },
  radar_snapshot: { stock: true, group: 'What your screeners found', label: 'Every scan', about: 'What each scan returned, every 5 minutes while the market is open.', key: ['day', 'screener', 'taken_at', 'ticker'], find: 'ticker', by: 'screener', day: 'day', order: [['taken_at', false], ['ticker', true]],
    cols: ['ticker|Stock', 'name|Company|text|card->>n', 'screener|Screener|screener', 'taken_at|Scanned|datetime', 'price|Price|money|card->p', 'change|Change|pct|card->c', 'rvol|Relative volume|times|card->r', 'score|Activity|num|card->s'] },
  radar_snapshot_facts: { stock: true, lift: { analysis: ['name', 'asOf', 'technical', 'fundamental', 'canslim', 'overview'] }, group: 'What your screeners found', label: 'Stock analysis', about: 'The full analysis saved for each stock, once a day.', key: ['day', 'ticker'], find: 'ticker', day: 'day', order: [['day', false], ['ticker', true]], max: 1500,
    cols: ['ticker|Stock', 'name|Company|text|analysis->>name', 'day|Day|day', 'price|Price|money|analysis->technical->price', 'rsi|RSI|num|analysis->technical->rsi14', 'from_high|From 52-week high|pct|analysis->technical->distFromHighPct', 'taken_at|Saved|datetime'] },
  radar_shortlist: { group: 'What your screeners found', label: 'Watchlist', about: 'The stocks you starred.', key: ['ticker'], find: 'ticker', order: [['added_at', false]], cols: ['ticker|Stock', 'added_at|Starred|datetime'] },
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
  radar_signal_outcome: { stock: true, group: 'What happened next', label: 'After each find', about: 'What each stock did after it was found: that day, and 1, 5, 10 and 20 sessions later.', key: ['day', 'screener', 'ticker'], find: 'ticker', by: 'screener', day: 'day', order: [['day', false], ['ticker', true]], cols: ['ticker|Stock', 'screener|Screener', 'day|Day|day', 'price|Buy price|money|o->e', 'x|Same day|pct|o->d->r', 'h1|After 1 day|pct|o->h->d1->r', 'h5|After 5 days|pct|o->h->d5->r', 'h10|After 10 days|pct|o->h->d10->r', 'h20|After 20 days|pct|o->h->d20->r', 'cost|Trading cost %|num|o->cost'] },
  radar_capture_failure: { group: 'What happened next', label: 'Missing data', about: 'Stocks whose analysis or day result could not be saved, and why.', key: ['day', 'ticker', 'kind'], find: 'ticker', day: 'day', order: [['failed_at', false]], cols: ['ticker|Stock', 'day|Day|day', 'kind|What is missing', 'reason|Reason', 'detail|Detail', 'failed_at|Last tried|datetime'] },
  polygon_bars: { group: 'What happened next', label: 'Minute prices', about: 'The 1, 5 and 15-minute prices kept for charts you opened.', key: ['ticker', 'day', 'interval'], find: 'ticker', day: 'day', order: [['fetched_at', false]], max: 500, cols: ['ticker|Stock', 'day|Day|day', 'interval|Minutes', 'n|Prices|num', 'fetched_at|Saved|datetime'] },
  radar_screen_catalog: { group: 'Old desk (before 20 October)', label: 'Screener list', about: 'The screeners the old desk ran.', key: ['screen'], find: 'name', order: [['members', false]], cols: ['screen|Screener|screener', 'first_day|First day|day', 'last_day|Last day|day', 'days|Days|num'] },
};

const MAX_EXPORT = 50000;
const int = (n, d, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+n || d)));
const specOf = (table) => { const s = Object.hasOwn(SPEC, table) ? SPEC[table] : null; if (!s) throw new Error('unknown table'); return s; };
const TIMES = new Set(['first_seen', 'last_live', 'taken_at', 'updated_at', 'created_at', 'computed_at', 'added_at', 'fetched_at', 'failed_at']);
const DAYS = new Set(['day', 'date', 'first_day', 'last_day']);
// a column id is a database column, or a path inside a JSON column: 'card->p'
const okId = (id) => typeof id === 'string' && id !== 'owner_id' && /^[a-z][a-z0-9_]*(->[A-Za-z0-9_]+){0,4}$/.test(id);
const asText = (id) => id.replace(/->(?!.*->)/, '->>');            // the last step as text
const firstIds = (spec) => spec.cols.map((c) => { const [key, , , path] = c.split('|'); return path ? path.replace(/->>/g, '->') : key; });

const selectOf = (spec) => (spec.lift ? ['ticker', 'day', 'taken_at', ...Object.entries(spec.lift).flatMap(([c, ks]) => ks.map((k) => `${c}__${k}:${c}->${k}`))].join(',') : '*');
function unlift(spec, r) {
  if (!spec.lift) return r;
  const out = { ...r };
  for (const [c, ks] of Object.entries(spec.lift)) { const o = {}; for (const k of ks) { const v = r[`${c}__${k}`] !== undefined ? r[`${c}__${k}`] : r[c]?.[k]; delete out[`${c}__${k}`]; if (v != null) o[k] = v; } out[c] = o; }
  return out;
}

// One database row → { columnId: value }, JSON opened up.
export function flatten(row) {
  const out = {};
  const walk = (v, id, depth) => {
    if (Array.isArray(v)) {
      if (!v.some((x) => x && typeof x === 'object')) out[id] = v.length ? v.join(', ') : null;
      else if (v.every((x) => x?.sym && x?.price)) out[id] = v.map((x) => `${x.sym} ${x.price}`).join(', ');
      else out[id] = `${v.length} ${v.length === 1 ? 'item' : 'items'}`;
    } else if (v && typeof v === 'object' && depth < 4) { for (const [k, x] of Object.entries(v)) walk(x, `${id}->${k}`, depth + 1); }
    else out[id] = v && typeof v === 'object' ? JSON.stringify(v) : v;
  };
  for (const [k, v] of Object.entries(row)) if (k !== 'owner_id') walk(v, k, 0);
  return out;
}
const typeOf = (id, rows) => { if (TIMES.has(id)) return 'time'; if (DAYS.has(id)) return 'day'; const v = rows.map((r) => r[id]).find((x) => x != null); return typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : 'text'; };

// midnight in New York on a calendar day, as an instant
function nyMidnight(day, plus = 0) {
  const d = new Date(Date.parse(day + 'T00:00:00Z') + plus * 86400e3).toISOString().slice(0, 10);
  for (const h of [4, 5]) { const t = new Date(`${d}T0${h}:00:00Z`), p = parts('America/New_York', t); if (p.hh === 0 && p.date === d) return t.toISOString(); }
  return `${d}T05:00:00Z`;
}
export function parseFilters(json) {
  let list; try { list = json ? JSON.parse(json) : []; } catch { list = null; }
  if (!Array.isArray(list) || list.length > 12) throw new Error('That filter could not be read.');
  return list.map((f) => { if (!okId(f?.c) || !['has', 'is', 'min', 'max', 'yes', 'no', 'empty', 'full'].includes(f.op)) throw new Error('That filter could not be read.'); return { c: f.c, op: f.op, v: String(f.v ?? '').trim() }; });
}
function narrow(q, spec, { q: text, f, sort, dir }) {
  const t = String(text || '').trim().replace(/[%_\\]/g, '');
  if (t && spec.find) q = q.ilike(spec.find, spec.find === 'ticker' || spec.find === 'symbol' ? `${t}%` : `%${t}%`);
  for (const { c, op, v } of parseFilters(f)) {
    const time = TIMES.has(c), date = /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (['has', 'is', 'min', 'max'].includes(op) && !v) continue;
    if ((time && ['min', 'max'].includes(op) && !date) || (['min', 'max'].includes(op) && !time && !DAYS.has(c) && !Number.isFinite(+v))) throw new Error('That filter needs a number or a date.');
    if (op === 'has') q = q.ilike(asText(c), `%${v.replace(/[%_\\]/g, '')}%`);
    else if (op === 'is') q = q.filter(asText(c), 'eq', v);
    else if (op === 'min') q = q.filter(c, 'gte', time ? nyMidnight(v) : v);
    else if (op === 'max') q = time ? q.filter(c, 'lt', nyMidnight(v, 1)) : q.filter(c, 'lte', v);
    else if (op === 'yes' || op === 'no') q = q.filter(c, 'eq', op === 'yes');
    else q = op === 'empty' ? q.filter(asText(c), 'is', null) : q.not(asText(c), 'is', null);
    // a stored JSON null counts as smaller than any number, so blanks are left out by name
    if (op === 'max' && c.includes('->')) q = q.not(asText(c), 'is', null);
  }
  if (sort) { if (!okId(sort)) throw new Error('That column cannot be sorted.'); q = q.order(sort, { ascending: dir !== 'desc', nullsFirst: false }); for (const k of spec.key) if (k !== sort) q = q.order(k, { ascending: false }); }
  else for (const [c, asc] of spec.order) q = q.order(c, { ascending: asc });
  return q;
}

async function screenerNames(sb) {
  const { data } = await sb.from('radar_screener').select('id,name,kind').eq('kind', 'custom');
  return { ...Object.fromEntries((data || []).map((r) => [r.id, r.name])), ...Object.fromEntries(listScreeners().map((s) => [s.key, s.name])) };
}
const named = (table, names) => (v) => (table.startsWith('radar_history') || table === 'radar_screen_catalog' ? oldScreen(v).name : names[v] || v);

async function choices(sb, spec, names) {
  if (!spec.by) return null;
  if (spec.by === 'screener') return Object.entries(names).map(([key, name]) => ({ key, name }));
  const { data } = await sb.from('radar_screen_catalog').select('screen,name').order('members', { ascending: false });
  return (data || []).filter((r) => !HIDDEN.has(r.screen)).map((r) => ({ key: r.screen, name: oldScreen(r.screen, r.name).name }));
}

// The tables, grouped, with what each holds and how many rows it has.
export async function tables(sb) {
  const entries = Object.entries(SPEC);
  const counts = await Promise.all(entries.map(async ([t]) => { try { return (await sb.from(t).select('*', { count: 'exact', head: true })).count || 0; } catch { return 0; } }));
  return { tables: entries.map(([t, s], i) => ({ table: t, label: s.label, group: s.group, about: s.about, count: counts[i] })) };
}

function shape(table, spec, raw, nm) {
  const rows = raw.map((r) => { const x = flatten(unlift(spec, r)); for (const k of ['screener', 'screen']) if (x[k]) x[k] = nm(x[k]); return x; });
  const ids = new Set(firstIds(spec)); for (const r of rows) for (const k of Object.keys(r)) ids.add(k);
  return { rows, columns: [...ids].map((id) => ({ id, type: typeOf(id, rows) })) };
}

// One page of a table: every column, sorted and filtered by any of them.
export async function rows(sb, table, { page = 1, size = 50, ...by } = {}) {
  const spec = specOf(table);
  page = int(page, 1, 1, 1e6); size = int(size, 50, 1, 200);
  const from = (page - 1) * size;
  const [res, names] = await Promise.all([narrow(sb.from(table).select(selectOf(spec), { count: 'exact' }), spec, by).range(from, from + size - 1), screenerNames(sb)]);
  if (res.error) throw new Error(res.error.message);
  const raw = res.data || [], out = shape(table, spec, raw, named(table, names));
  return { table, label: spec.label, group: spec.group, about: spec.about, find: spec.find || null, stock: !!spec.stock, screenerCol: spec.by || null, screeners: await choices(sb, spec, names),
    columns: out.columns, rows: out.rows, keys: raw.map((r) => Object.fromEntries(spec.key.map((k) => [k, r[k]]))), page, size, total: res.count || 0 };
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

// Download the table as filtered: CSV with every column, or JSON with everything nested as
// it is stored. `cut` says when the size limit was reached.
export async function exportTable(sb, table, format = 'csv', by = {}) {
  const spec = specOf(table), max = Math.min(spec.max || MAX_EXPORT, MAX_EXPORT), step = spec.max ? 100 : 1000, all = [];
  while (all.length < max) {
    const n = Math.min(step, max - all.length);
    const { data, error } = await narrow(sb.from(table).select(selectOf(spec)), spec, by).range(all.length, all.length + n - 1);
    if (error) throw new Error(error.message);
    all.push(...(data || []));
    if (!data || data.length < n) break;
  }
  const base = { rows: all.length, cut: all.length >= max }, name = `${table}-${new Date().toISOString().slice(0, 10)}`;
  if (format === 'json') return { ...base, filename: `${name}.json`, mime: 'application/json', content: JSON.stringify(all.map((r) => { const { owner_id, ...x } = unlift(spec, r); return x; })) };
  const { rows: flat, columns } = shape(table, spec, all, named(table, await screenerNames(sb)));
  const lines = [columns.map((c) => csvCell(c.id.replace(/->/g, '.'))).join(','), ...flat.map((r) => columns.map((c) => csvCell(r[c.id])).join(','))];
  return { ...base, filename: `${name}.csv`, mime: 'text/csv', content: '\uFEFF' + lines.join('\n') };
}
