// The builder's parity cases: every operator, group, operand, stop, target, entry setting and
// timing the engine understands, plus every template. golden.json holds the trades the engine
// made from them on 23 December 2026. A redesign must load, save and trade each one the same.
//   node test/fixtures/strategies.mjs > test/fixtures/golden.json     (only for a change you mean)
import { createHash } from 'node:crypto';
import { simulate, FILLS } from '../../core/lab/evaluate.mjs';
import { LIB } from '../../core/lab/library.mjs';
import { TEMPLATES } from '../../core/lab/templates.mjs';

const price = (source = 'close') => ({ kind: 'price', source }), num = (value) => ({ kind: 'const', value }), prim = (name, params = {}, o = {}) => ({ kind: 'primitive', name, params, ...o });
const rule = (left, op, right, o = {}) => ({ left, op, ...(right ? { right } : {}), ...o }), group = (logic, rules, o = {}) => ({ logic, rules, ...o });
const sma = (length, o) => prim('sma', { length }, o), cross = rule(price(), 'cross_above', sma(10)), out = rule(price(), 'cross_below', sma(10));
const base = (name, o = {}) => ({ name, side: 'long', fill: 'desk', entry: group('AND', [cross]), exit: group('OR', [out]), risk: { sl: { type: 'pct', value: 5 } }, ...o });
export const OPS = ['gt', 'lt', 'ge', 'le', 'eq', 'neq', 'gt_pct', 'lt_pct', 'cross_above', 'cross_below', 'rising', 'falling', 'bounce_up', 'bounce_down'];
export const SOURCES = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4', 'volume'];

export const CASES = [
  ...TEMPLATES.map((t) => ({ ...t.doc, name: `template ${t.id}` })),
  ...OPS.map((op) => base(`operator ${op}`, { entry: group('AND', [rule(price(), op, ['rising', 'falling'].includes(op) ? null : sma(10), op.endsWith('_pct') ? { pct: 1 } : { lookback: 4, tol_pct: 1 })]) })),
  ...SOURCES.map((s) => base(`source ${s}`, { entry: group('AND', [rule(price(s), 'cross_above', sma(10, { source: s }))]) })),
  ...FILLS.map((fill) => base(`fill ${fill}`, { fill, risk: { sl: { type: 'atr', value: 1.5 }, targets: [{ fraction: 1, r_multiple: 1 }] } })),
  base('short', { side: 'short', entry: group('AND', [out]), exit: group('OR', [cross]) }),
  base('or', { entry: group('OR', [cross, rule(prim('rsi', { length: 5 }), 'lt', num(25))]) }),
  base('at least 2 of 3', { entry: group('ATLEAST', [rule(price(), 'gt', sma(10)), rule(price(), 'gt', sma(30)), rule(prim('rsi', { length: 14 }), 'gt', num(55))], { k: 2 }) }),
  base('then', { entry: group('THEN', [rule(prim('rsi', { length: 5 }), 'lt', num(35)), cross], { window: 6 }) }),
  base('nested groups', { entry: group('OR', [group('AND', [cross, rule(price('volume'), 'gt', sma(20, { source: 'volume' }))]), group('AND', [rule(prim('rsi', { length: 5 }), 'lt', num(25)), group('ATLEAST', [rule(price(), 'gt', sma(30)), rule(price(), 'gt', num(90))], { k: 1 })])]) }),
  base('offset, hold and maths', { entry: group('AND', [rule({ kind: 'expr', operator: 'mul', left: price('high'), right: num(1) }, 'gt', prim('window_high', { length: 10 }, { offset: 1, hold: true }))]) }),
  base('timing on a rule', { entry: group('AND', [rule(price(), 'gt', sma(10), { for_bars: 3 }), rule(prim('rsi', { length: 5 }), 'lt', num(45), { within_bars: 8, offset: 1 })]) }),
  base('indicator line', { entry: group('AND', [rule(price(), 'cross_above', prim('bb', { length: 20, mult: 2 }, { sub: 'middle' }))]) }),
  base('trade values in the exit', { exit: group('OR', [rule(price(), 'gt', { kind: 'trade', field: 'entry' }, { for_bars: 4 }), rule(num(3), 'le', { kind: 'trade', field: 'pnl_pct' }), rule(num(12), 'le', { kind: 'trade', field: 'bars_held' })]) }),
  base('no stop', { risk: {} }),
  base('stop in points', { risk: { sl: { type: 'points', value: 2 }, tp: { type: 'points', value: 4 } } }),
  base('trailing indicator stop', { exit: group('OR', []), risk: { sl: { type: 'prim', anchor: 'sma', params: { length: 10 } } } }),
  base('fixed indicator stop', { risk: { sl: { type: 'prim', anchor: 'window_low', params: { length: 10 }, freeze: true } } }),
  base('three targets and a runner', { risk: { sl: { type: 'atr', value: 1 }, targets: [{ fraction: 0.3, r_multiple: 1 }, { fraction: 0.3, r_multiple: 2 }, { fraction: 0.2, tp: { type: 'pct', value: 8 } }] } }),
  base('status, cooldown, minimum hold', { entry: group('AND', [rule(price(), 'gt', sma(10))]), risk: { sl: { type: 'pct', value: 3 }, entry_mode: 'status', cooldown_bars: 4, min_hold_bars: 3 } }),
  base('stop limits and entries a day', { risk: { sl: { type: 'atr', value: 2 }, max_stop_pct: 6, min_stop_pct: 1, max_entries_per_day: 1, stop_first: false } }),
  ...Object.keys(LIB).filter((name) => LIB[name].group !== 'futures').map((name) => base(`indicator ${name}`, { entry: group('AND', [rule(price(), 'gt', prim(name), { for_bars: 2 })]) })),
];

// 400 made-up daily bars: a fixed walk with trends, gaps and volume
export const BARS = (() => { let s = 7, p = 100; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; return Array.from({ length: 400 }, (_, i) => { const o = p * (1 + (rnd() - 0.5) * 0.02), c = o * (1 + (rnd() - 0.49) * 0.05 + Math.sin(i / 25) * 0.006), r = (n) => +n.toFixed(4); p = c; return { t: 1735828200 + i * 86400, o: r(o), h: r(Math.max(o, c) * (1 + rnd() * 0.015)), l: r(Math.min(o, c) * (1 - rnd() * 0.015)), c: r(c), v: Math.round(1e6 * (0.5 + rnd())) }; }); })();
// (fields that only describe a trade are left out: they may be added to)
export const traded = (doc) => { const { trades, entrySig } = simulate(BARS, doc, { costBps: 5 }); return { trades: trades.length, signals: entrySig.filter(Boolean).length, hash: createHash('sha256').update(JSON.stringify([trades.map(({ signal_ts, levelRef, targets, mfe, mae, ...t }) => t), entrySig])).digest('hex').slice(0, 16) }; };
if (process.argv[1] === new URL(import.meta.url).pathname) console.log(JSON.stringify(Object.fromEntries(CASES.map((d) => [d.name, traded(d)])), null, 1));
