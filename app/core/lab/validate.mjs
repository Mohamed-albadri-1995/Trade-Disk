// Trade-Disk — checks a strategy before it is saved or run, and says where each problem is.
// { ok, errors: [text], problems: [{ path, message, level }] } — path points into the document
// ('entry.rules.0.left.params.length'), so a screen can show it beside the right field.
import { resolve, SOURCES } from './library.mjs';
import { FILLS, collectPrimitives } from './evaluate.mjs';

export const SOLO = new Set(['rising', 'falling']);
export const OPERATORS = ['gt', 'lt', 'ge', 'le', 'eq', 'neq', 'gt_pct', 'lt_pct', 'cross_above', 'cross_below', 'rising', 'falling', 'bounce_up', 'bounce_down'];
export const GROUPS = ['AND', 'OR', 'ATLEAST', 'THEN'];
const TRADE_FIELDS = ['entry', 'bars_held', 'pnl_pct'];
const isNum = (v) => v !== '' && v != null && typeof v !== 'boolean' && Number.isFinite(+v), whole = (v) => isNum(v) && Number.isInteger(+v);

export function checkStrategy(doc, { draft = false } = {}) {
  const problems = [];
  const err = (path, message) => problems.push({ path, message, level: 'error' }), warn = (path, message) => problems.push({ path, message, level: 'warning' });
  if (!doc || typeof doc !== 'object') { err('', 'not an object'); return done(problems); }
  if (!['long', 'short'].includes(doc.side)) err('side', 'side must be long or short');
  if (doc.fill && !FILLS.includes(doc.fill)) err('fill', `unknown fill model: ${doc.fill}`);

  const indicator = (p, path) => {
    const r = resolve(p.name || p.anchor); if (!r) { err(path, `unknown primitive: ${p.name || p.anchor}`); return; }
    if (r.def.group === 'futures' && doc.market !== 'futures') err(path, `${r.key} exists only on futures`);
    for (const [k, v] of Object.entries(p.params || {})) {
      const d = r.def.params.find((x) => x.name === k), at = `${path}.params.${k}`;
      if (!d) err(at, `${r.key} has no setting called ${k}`);
      else if (d.kind === 'int' || d.kind === 'float') {
        if (!isNum(v) || (d.kind === 'int' && !whole(v))) err(at, `${r.key} ${k} must be a ${d.kind === 'int' ? 'whole ' : ''}number`);
        else if ((d.min != null && +v < d.min) || (d.max != null && +v > d.max)) err(at, `${r.key} ${k} must be ${d.min != null ? `at least ${d.min}` : ''}${d.min != null && d.max != null ? ' and ' : ''}${d.max != null ? `at most ${d.max}` : ''}`);
      }
    }
    if (p.sub && !(r.def.lines || []).includes(p.sub)) err(`${path}.sub`, `${r.key} has no line called ${p.sub}`);
    if (p.source && !SOURCES.includes(p.source)) err(`${path}.source`, `unknown price: ${p.source}`);
  };
  const operand = (op, path, where) => {
    if (!op || typeof op !== 'object') { err(path, 'pick what to compare'); return; }
    if (op.offset != null && (!whole(op.offset) || +op.offset < 0)) err(`${path}.offset`, 'candles back must be 0 or a positive whole number');
    if (op.kind === 'primitive') indicator(op, path);
    else if (op.kind === 'price') { if (!SOURCES.includes(op.source)) err(`${path}.source`, `unknown price: ${op.source}`); }
    else if (op.kind === 'const') { if (!isNum(op.value)) err(`${path}.value`, 'enter a number'); }
    else if (op.kind === 'expr') { if (!['add', 'sub', 'mul', 'div'].includes(op.operator)) err(`${path}.operator`, `unknown maths: ${op.operator}`); operand(op.left, `${path}.left`, where); operand(op.right, `${path}.right`, where); }
    else if (op.kind === 'trade') { if (where === 'entry') err(path, 'a trade operand cannot be used in the entry group'); if (!TRADE_FIELDS.includes(op.field)) err(`${path}.field`, `unknown trade value: ${op.field}`); }
    else err(path, `unknown kind of value: ${op.kind}`);
  };
  const group = (g, path, where) => {
    const rules = Array.isArray(g.rules) ? g.rules : [], logic = g.logic || 'AND';
    if (!GROUPS.includes(logic)) err(`${path}.logic`, `unknown group: ${logic}`);
    if (logic === 'ATLEAST') { if (!whole(g.k) || +g.k < 1) err(`${path}.k`, '“at least” needs a whole number of 1 or more'); else if (rules.length && +g.k > rules.length) err(`${path}.k`, `at least ${g.k} of ${rules.length} can never be true`); }
    if (logic === 'THEN') { if (g.window != null && (!whole(g.window) || +g.window < 1)) err(`${path}.window`, '“then” needs a window of 1 candle or more'); if (rules.length === 1) warn(path, '“then” needs at least two steps to mean anything'); }
    rules.forEach((r, i) => {
      const at = `${path}.rules.${i}`;
      if (r?.logic) { if (!r.rules?.length) err(at, 'this group is empty'); group(r, at, where); return; }
      if (!OPERATORS.includes(r?.op)) { err(`${at}.op`, `unknown comparison: ${r?.op}`); return; }
      operand(r.left, `${at}.left`, where); if (!SOLO.has(r.op)) operand(r.right, `${at}.right`, where);
      for (const k of ['pct', 'tol_pct', 'min_pct']) if (r[k] != null && (!isNum(r[k]) || +r[k] < 0)) err(`${at}.${k}`, 'the percentage must be 0 or more');
      if (r.consistency != null && (!isNum(r.consistency) || +r.consistency < 0 || +r.consistency > 1)) err(`${at}.consistency`, 'consistency must be between 0 and 1');
      for (const k of ['lookback', 'for_bars', 'within_bars']) if (r[k] != null && (!whole(r[k]) || +r[k] < (k === 'lookback' ? 1 : 0))) err(`${at}.${k}`, 'candles must be a positive whole number');
      if (r.offset != null && (!whole(r.offset) || +r.offset < 0)) err(`${at}.offset`, 'candles back must be 0 or a positive whole number');
    });
  };
  if (!doc.entry) err('entry', 'an entry group is required');
  else { group(doc.entry, 'entry', 'entry'); if (!doc.entry.rules?.length) (draft ? warn : err)('entry', 'add at least one entry condition'); }
  if (doc.exit) group(doc.exit, 'exit', 'exit');

  const risk = doc.risk || {}, level = (s, path, types) => { if (!types.includes(s.type)) err(`${path}.type`, `unknown type: ${s.type}`); else if (s.type === 'prim') indicator({ ...s, name: s.anchor }, path); else if (!isNum(s.value) || +s.value <= 0) err(`${path}.value`, 'must be more than 0'); };
  if (risk.sl) level(risk.sl, 'risk.sl', ['pct', 'atr', 'points', 'prim']);
  if (risk.tp) level(risk.tp, 'risk.tp', ['pct', 'atr', 'points']);
  if (Array.isArray(risk.targets)) {
    risk.targets.forEach((t, i) => {
      const at = `risk.targets.${i}`;
      if (!isNum(t.fraction) || +t.fraction <= 0 || +t.fraction > 1) err(`${at}.fraction`, 'the part sold must be more than 0 and at most 1');
      if (t.r_multiple != null) { if (!risk.sl) err(at, 'an R-multiple target needs a stop'); if (!isNum(t.r_multiple) || +t.r_multiple <= 0) err(`${at}.r_multiple`, 'the target must be more than 0 R'); }
      else if (t.tp) level(t.tp, `${at}.tp`, ['pct', 'atr', 'points']); else err(at, 'this target has no price');
    });
    const total = risk.targets.reduce((a, t) => a + (+t.fraction || 0), 0);
    if (total > 1 + 1e-9) err('risk.targets', `target fractions sum to ${total.toFixed(2)} (over 1)`);
  }
  if (risk.entry_mode && !['edge', 'status'].includes(risk.entry_mode)) err('risk.entry_mode', `unknown entry setting: ${risk.entry_mode}`);
  for (const k of ['cooldown_bars', 'min_hold_bars', 'max_entries_per_day']) if (risk[k] != null && (!whole(risk[k]) || +risk[k] < 0)) err(`risk.${k}`, 'must be 0 or a positive whole number');
  for (const k of ['max_stop_pct', 'min_stop_pct']) if (risk[k] != null && (!isNum(risk[k]) || +risk[k] < 0)) err(`risk.${k}`, 'must be 0 or more');
  if (isNum(risk.max_stop_pct) && isNum(risk.min_stop_pct) && +risk.min_stop_pct > +risk.max_stop_pct) err('risk.min_stop_pct', 'the smallest stop is larger than the largest');
  if (!doc.exit?.rules?.length && !risk.sl && !risk.tp && !risk.targets?.length) warn('exit', 'nothing ever sells: no exit condition, stop or target');
  else if (!risk.sl) warn('risk.sl', 'no stop: one trade can lose a lot, and account sizing skips trades without one');
  return done(problems);
}
const done = (problems) => { const errors = problems.filter((p) => p.level === 'error').map((p) => p.message); return { ok: !errors.length, errors, problems }; };

// How many candles the longest indicator needs before it has a value.
export const warmupOf = (doc) => Math.max(0, ...collectPrimitives({ entry: doc?.entry, exit: doc?.exit, risk: doc?.risk }).filter((p) => p.name !== 'atr').map((p) => { const d = resolve(p.name)?.def; return d ? d.params.filter((x) => x.kind === 'int').reduce((a, x) => a + (+(p.params?.[x.name] ?? x.default) || 0), 0) : 0; }));
// A minute test starts fresh every morning, so a long indicator may never get a value.
const PER_DAY = { 1: 390, 5: 78, 15: 26 };
export function timeframeNotes(doc, tf) {
  const per = PER_DAY[tf], need = warmupOf(doc); if (!per || need < per / 4) return [];
  if (need >= per) return [{ path: 'entry', level: 'warning', message: `the longest indicator needs ${need} candles, but a day has only ${per} candles of ${tf} minutes: it can never signal inside one day` }];
  const m = 570 + need * tf; return [{ path: 'entry', level: 'warning', message: `the longest indicator needs ${need} candles of ${tf} minutes, so nothing can happen before about ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} New York time` }];
}

// What changed between two saved versions: [{ path, from, to }]
export function diffDocs(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => diffDocs(a[k], b[k], path ? `${path}.${k}` : k));
  return [{ path, from: a ?? null, to: b ?? null }];
}
