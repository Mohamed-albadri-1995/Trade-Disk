// A strategy in plain words, with brackets where the grouping matters. Shown beside the
// builder so what was built can be read back and checked.
const PRICE = { close: 'close', open: 'open', high: 'high', low: 'low', hl2: '(high+low)/2', hlc3: '(high+low+close)/3', ohlc4: '(open+high+low+close)/4', volume: 'volume' };
const OPS = { gt: 'is above', lt: 'is below', ge: 'is at or above', le: 'is at or below', eq: 'equals', neq: 'is not equal to', cross_above: 'crosses above', cross_below: 'crosses below', bounce_up: 'bounces up off', bounce_down: 'bounces down off' };
const MATH = { add: '+', sub: '−', mul: '×', div: '÷' }, FIELD = { pnl_pct: 'gain so far (%)', bars_held: 'candles held', entry: 'entry price' };
export const NAMES = { sma: 'SMA', ema: 'EMA', wma: 'WMA', rma: 'RMA', vwma: 'VWMA', hma: 'HMA', rsi: 'RSI', vwap: 'VWAP', atr: 'ATR', bb: 'Bollinger band', stdev: 'Standard deviation', true_range: 'True range', prev_close: 'Previous day close', prev_high: 'Previous day high', prev_low: 'Previous day low', prev_open: 'Previous day open', window_high: 'Time-window high', window_low: 'Time-window low', highest: 'Highest', lowest: 'Lowest', avg_volume: 'Average volume', rel_volume: 'Relative volume', floor: 'Floor pivot', pivot_high: 'Pivot high', pivot_low: 'Pivot low', body: 'Candle body', upper_wick: 'Upper wick', lower_wick: 'Lower wick', bar_range: 'Candle range', slope: 'Slope' };
export const nameOf = (n) => NAMES[n] || String(n || '').replace(/_/g, ' ');
const n = (x, w) => `${x} ${w}${+x === 1 ? '' : 's'}`;

const LEVEL = { first_range: (p, s) => `the ${s} of the first ${p?.minutes ?? 30} minutes`, night_range: (p, s) => `the ${s} of the night`, yesterday: (p, s) => (s === 'close' ? 'yesterday’s last price' : `yesterday’s ${s}`) };
export function sayValue(op, meta) {
  if (!op) return 'pick a value'; let s;
  if (op.kind === 'price') s = PRICE[op.source] || op.source;
  else if (op.kind === 'const') s = String(op.value);
  else if (op.kind === 'trade') s = FIELD[op.field] || op.field;
  else if (op.kind === 'expr') s = `(${sayValue(op.left, meta)} ${MATH[op.operator] || '?'} ${sayValue(op.right, meta)})`;
  else if (LEVEL[op.name]) s = LEVEL[op.name](op.params, op.sub || 'high');
  else { const p = meta?.primitives?.find((x) => x.name === op.name || x.key === op.name), v = (p ? p.params.map((x) => op.params?.[x.name] ?? x.default) : Object.values(op.params || {})).filter((x) => x != null && x !== ''); s = `${nameOf(p?.name || op.name)}${v.length ? ` ${v.join(',')}` : ''}${op.sub ? ` ${op.sub}` : ''}${op.source && op.source !== 'close' && p?.inputs === 'source' ? ` of ${PRICE[op.source] || op.source}` : ''}`; }
  if (op.hold) s += ' (last known)'; if (+op.offset) s += `, ${n(op.offset, 'candle')} ago`; return s;
}
export function sayRule(r, meta) {
  const L = sayValue(r.left, meta), R = sayValue(r.right, meta); let s;
  if (r.op === 'rising' || r.op === 'falling') s = `${L} is ${r.op} over ${n(r.lookback ?? 12, 'candle')}${+r.min_pct ? ` by at least ${r.min_pct}%` : ''}`;
  else if (r.op === 'gt_pct' || r.op === 'lt_pct') s = `${L} is ${r.pct ?? 0}% or more ${r.op === 'gt_pct' ? 'above' : 'below'} ${R}`;
  else s = `${L} ${OPS[r.op] || r.op} ${R}`;
  if (+r.for_bars > 1) s += `, for ${n(r.for_bars, 'candle')} in a row`; if (+r.within_bars > 1) s += `, at least once in the last ${n(r.within_bars, 'candle')}`; if (+r.offset) s += `, ${n(r.offset, 'candle')} ago`; return s;
}
export function sayGroup(g, meta, top = true) {
  const l = (g?.rules || []).map((r) => (r.logic ? sayGroup(r, meta, false) : sayRule(r, meta))); if (!l.length) return top ? '' : '(empty group)';
  if (l.length === 1 && g.logic !== 'ATLEAST') return l[0];
  const s = g.logic === 'OR' ? l.join(' OR ') : g.logic === 'ATLEAST' ? `at least ${g.k ?? 1} of: ${l.join('; ')}` : g.logic === 'THEN' ? l.join(`, THEN within ${n(g.window ?? 10, 'candle')} `) : l.join(' AND ');
  return top ? s : `(${s})`;
}
export const sayLevel = (x) => (!x ? '' : x.type === 'pct' ? `${x.value}%` : x.type === 'atr' ? `${x.value} × ATR` : x.type === 'points' ? (x.futures ? `${x.value} points` : `$${x.value}`) : '');
export function sayRisk(r = {}, meta) {
  const out = [], s = r?.sl;
  out.push(!s ? 'No stop.' : s.type === 'prim' ? `Stop at ${sayValue({ kind: 'primitive', name: s.anchor, source: s.source, params: s.params, sub: s.sub }, meta)}${s.freeze ? ', fixed at entry' : ', moving with it'}.` : `Stop ${sayLevel(s)} away.`);
  const t = r?.targets?.length ? r.targets : r?.tp ? [{ fraction: 1, tp: r.tp }] : [];
  for (const x of t) out.push(`Sell ${Math.round(x.fraction * 100)}% at ${x.r_multiple != null ? `${x.r_multiple} R (${x.r_multiple} times the risk)` : `${sayLevel(x.tp)} profit`}.`);
  return out.join(' ');
}
export const sayStrategy = (d, meta) => [['Buys when', sayGroup(d.entry, meta) || 'nothing yet: add a condition'], ['Sells when', sayGroup(d.exit, meta) || 'only at the stop, the targets or the end'], ['Risk', sayRisk(d.risk, meta)]].map(([k, v]) => [d.side === 'short' ? k.replace('Buys', 'Sells short').replace('Sells when', 'Closes when') : k, v]);
export const TF = { daily: 'Daily', '1m': '1 minute', '5m': '5 minutes', '15m': '15 minutes', '30m': '30 minutes', 1: '1 minute', 5: '5 minutes', 15: '15 minutes', 30: '30 minutes' };
