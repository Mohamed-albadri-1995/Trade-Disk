// Trade-Disk — testing a strategy on futures. Pure: candles in, simulated trades out, by the same engine as for stocks.
// What is different from stocks, and decided here:
//  - one contract replaces the next. The free history jumps at every change; here it is moved onto the price of the
//    contract that is traded now, so a change is never counted as a gain or a loss.
//  - a futures day runs from 18:00 to 17:00 New York time; most people trade only its day session.
//  - prices move in steps, a step is worth dollars, and each contract costs a fee.
import { LEVELS, compute } from './library.mjs';
import { collectPrimitives, primKey, simulate } from './evaluate.mjs';
import { warmupOf } from './validate.mjs';
import { dayOf, newYork } from '../futuresDay.mjs';

const median = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// how many decimals a step has: 0.25 → 2, 1/64 → 6
const decimals = (tick) => { let d = 0; while (d < 9 && Math.abs(tick * 10 ** d - Math.round(tick * 10 ** d)) > 1e-7) d++; return d; };
const isNum = (x) => typeof x === 'number' && Number.isFinite(x), snap = (x, tick) => +(Math.round(x / tick) * tick).toPrecision(12);

// own: the candles of the contract that is traded now. front: the continuous history of the market, always on a busy contract,
// with a jump wherever it changes. Many contracts are traded well for months before their turn: then their own candles are all
// that is needed. The others (indexes, bonds, currencies) have gaps before their turn. There the history fills them, moved onto
// the price of the contract: where both have a candle their difference is flat, and it steps only at a change.
// → { bars, changes: [{ t, gap }], off: how far the filled part lies from the contract at most, 9 times out of 10, in %,
//     patchy: these prices are not good enough for a test (no own candles, or a history that steps again and again) }
export function joinContracts(front, own, tick, { look = 24, enough = 0.9 } = {}) {
  if (!own.length) return { bars: front, changes: [], off: null, patchy: true }; if (own.length >= enough * front.length) return { bars: own, changes: [], off: 0, patchy: false };
  const at = new Map(own.map((b) => [b.t, b])), pts = []; front.forEach((b, i) => { const o = at.get(b.t); if (o) pts.push([i, o.c - b.c]); }); if (pts.length < 2 * look) return { bars: front, changes: [], off: null, patchy: true };
  const d = pts.map((p) => p[1]), price = Math.abs(front.at(-1).c), least = Math.max(4.5 * tick, price * 0.0004), mid = (a, z) => median(d.slice(Math.max(0, a), z)); let cuts = [];
  for (let k = look; k + look <= d.length; k++) {
    if (Math.abs(mid(k - look, k) - mid(k, k + look)) <= least) continue;
    let z = k; while (z + 1 + look <= d.length && Math.abs(mid(z + 1 - look, z + 1) - mid(z + 1, z + 1 + look)) > least) z++;
    // the candle that separates the two levels best
    const L = mid(k - look, k), R = mid(z, z + look), from = Math.max(1, k - look), to = Math.min(d.length - 1, z + look); let best = k, low = Infinity, cost = 0; for (let j = from; j < to; j++) cost += Math.abs(d[j] - R);
    for (let j = from; j <= to; j++) { if (cost < low - 1e-12) { low = cost; best = j; } if (j < to) cost += Math.abs(d[j] - L) - Math.abs(d[j] - R); }
    cuts.push({ at: best, step: Math.abs(L - R) }); k = z + 1;
  }
  // a contract that is hardly traded yet wobbles a little: that is no change
  const most = Math.max(0, ...cuts.map((c) => c.step)); cuts = [...new Set(cuts.filter((c) => c.step > least && c.step >= most / 4).map((c) => c.at))].sort((a, b) => b - a);
  const bars = front.map((b) => ({ ...b })), changes = []; let end = front.length, hi = d.length;
  for (const cut of [...cuts, 0]) {
    const shift = snap(median(d.slice(Math.max(cut, hi - 100), hi)), tick), start = cut ? pts[cut][0] : 0;
    if (shift) for (let i = start; i < end; i++) for (const k of ['o', 'h', 'l', 'c']) bars[i][k] = snap(bars[i][k] + shift, tick);
    if (cut) changes.unshift({ t: front[start].t, gap: snap(mid(cut - look, cut) - mid(cut, cut + look), tick) }); end = start; hi = cut;
  }
  // the candle in which the change happened can hold prices of both contracts: there the contract's own candle is used
  for (const c of changes) { const i = front.findIndex((b) => b.t === c.t); for (let j = Math.max(0, i - 2); j <= Math.min(front.length - 1, i + 1); j++) { const o = at.get(front[j].t); if (o && (Math.abs(o.h - bars[j].h) > Math.abs(c.gap) / 3 || Math.abs(o.l - bars[j].l) > Math.abs(c.gap) / 3)) bars[j] = { ...o, v: bars[j].v }; } }
  const far = bars.filter((b) => at.has(b.t)).map((b) => Math.abs(b.c - at.get(b.t).c)).sort((x, y) => x - y);
  // in two months a contract changes once; a history with more steps than that is a patchwork
  return { bars, changes, off: (far[Math.floor(far.length * 0.9)] / price) * 100, patchy: changes.length > 1 };
}

// 5-minute candles put together to longer ones
export function longer(bars, minutes) {
  if (minutes <= 5) return bars; const out = [], s = minutes * 60;
  for (const b of bars) { const t = Math.floor(b.t / s) * s, l = out.at(-1); if (l?.t === t) { l.h = Math.max(l.h, b.h); l.l = Math.min(l.l, b.l); l.c = b.c; l.v += b.v; } else out.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }); }
  return out;
}

// minutes since midnight of the futures day itself: the evening before is negative
const clockOf = (t) => { const day = dayOf(t), x = newYork(t); return { day, min: x.day === day ? x.min : x.min - 1440 }; };

// The price levels futures traders use, known at the end of every 5-minute candle and never before.
export function levelSeries(bars, [from]) {
  const n = bars.length, out = {}, line = (k) => (out[k] ||= new Array(n).fill(NaN)), at = bars.map((b) => clockOf(b.t)), ranges = {}; let day = null, last = null, now = null, sum = [0, 0], night = null;
  const grow = (p, b) => (p ? [Math.max(p[0], b.h), Math.min(p[1], b.l)] : [b.h, b.l]);
  for (let i = 0; i < n; i++) {
    const b = bars[i], { day: d, min } = at[i]; if (d !== day) { last = now && { h: now[0], l: now[1], c: bars[i - 1].c }; day = d; now = null; night = null; sum = [0, 0]; for (const k of Object.keys(ranges)) delete ranges[k]; }
    now = grow(now, b); sum = [sum[0] + ((b.h + b.l + b.c) / 3) * (b.v || 0), sum[1] + (b.v || 0)]; if (sum[1] > 0) line('vwap')[i] = sum[0] / sum[1];
    if (last) { line('yesterday.high')[i] = last.h; line('yesterday.low')[i] = last.l; line('yesterday.close')[i] = last.c; }
    if (min < from) night = grow(night, b); if (night && min + 5 >= from) { line('night_range.high')[i] = night[0]; line('night_range.low')[i] = night[1]; }
    for (const m of LEVELS.minutes) { if (min >= from && min < from + m) ranges[m] = grow(ranges[m], b); if (ranges[m] && min + 5 >= from + m) { line(`first_range.high.${m}`)[i] = ranges[m][0]; line(`first_range.low.${m}`)[i] = ranges[m][1]; } }
  }
  return out;
}
// the values of these levels at the end of each longer candle
function atEnd(series, base, bars, minutes) { let j = -1; return bars.map((b) => { while (j + 1 < base.length && base[j + 1].t + 300 <= b.t + minutes * 60) j++; return j >= 0 && series ? series[j] : NaN; }); }

// The same strategy turned around: bought becomes sold short, highs become lows, above becomes below. Sizes (volume, ATR)
// stay as they are. null: it cannot be turned around (a fixed price, for example).
const FLIP = { gt: 'lt', lt: 'gt', ge: 'le', le: 'ge', gt_pct: 'lt_pct', lt_pct: 'gt_pct', cross_above: 'cross_below', cross_below: 'cross_above', rising: 'falling', falling: 'rising', bounce_up: 'bounce_down', bounce_down: 'bounce_up', eq: 'eq', neq: 'neq' };
const SWAP = { high: 'low', low: 'high', upper: 'lower', lower: 'upper', R1: 'S1', R2: 'S2', R3: 'S3', S1: 'R1', S2: 'R2', S3: 'R3' }, OTHER = { window_high: 'window_low', window_low: 'window_high', highest: 'lowest', lowest: 'highest', prev_high: 'prev_low', prev_low: 'prev_high', pivot_high: 'pivot_low', pivot_low: 'pivot_high', upper_wick: 'lower_wick', lower_wick: 'upper_wick' };
const SIZES = new Set(['atr', 'true_range', 'stdev', 'body', 'bar_range', 'avg_volume', 'rel_volume', 'upper_wick', 'lower_wick']);
function turn(op) {
  const keep = (kind, o) => ({ kind, op: o }); if (!op) return null;
  if (op.kind === 'const') return keep('const', op);
  if (op.kind === 'trade') return keep(op.field === 'entry' ? 'price' : 'size', op);
  if (op.kind === 'price') return op.source === 'volume' ? keep('size', op) : keep('price', { ...op, source: SWAP[op.source] || op.source });
  if (op.kind === 'primitive') {
    const o = { ...op, name: OTHER[op.name] || op.name, ...(op.sub ? { sub: SWAP[op.sub] || op.sub } : {}), ...(op.source ? { source: SWAP[op.source] || op.source } : {}) };
    return keep(SIZES.has(op.name) || op.source === 'volume' ? 'size' : op.name === 'rsi' ? 'rsi' : op.name === 'slope' ? 'slope' : 'price', o);
  }
  if (op.kind === 'expr') {
    const a = turn(op.left), b = turn(op.right); if (!a || !b) return null; const x = (kind, o) => keep(kind, { ...op, ...o }), small = (k) => k === 'size' || k === 'const';
    if (small(a.kind) && small(b.kind)) return x('size', { left: a.op, right: b.op });
    if (a.kind === 'price' && b.kind === 'price') return op.operator === 'sub' ? x('size', { left: b.op, right: a.op }) : op.operator === 'add' ? x('two', { left: a.op, right: b.op }) : null;
    if (a.kind === 'price' && small(b.kind) && ['add', 'sub'].includes(op.operator)) return x('price', { operator: op.operator === 'add' ? 'sub' : 'add', left: a.op, right: b.op });
    if (a.kind === 'two' && ((op.operator === 'div' && +op.right.value === 2) || (op.operator === 'mul' && +op.right.value === 0.5))) return x('price', { left: a.op, right: op.right });
  }
  return null;
}
function turnRule(r) {
  if (r.logic) { const rules = (r.rules || []).map(turnRule); return rules.includes(null) ? null : { ...r, rules }; }
  const a = turn(r.left), b = r.right ? turn(r.right) : null; if (!a || (r.right && !b)) return null; const small = (k) => k === 'size' || k === 'const';
  if (!r.right || ['rising', 'falling'].includes(r.op)) return { ...r, left: a.op, op: small(a.kind) ? r.op : FLIP[r.op] };
  if (small(a.kind) && small(b.kind)) return { ...r, left: a.op, right: b.op };
  if (a.kind === b.kind && !small(a.kind)) return { ...r, left: a.op, right: b.op, op: FLIP[r.op] };
  const around = { rsi: 100, slope: 0 }, fixed = (k, o) => (k in around && o.kind === 'const' ? { ...o, value: +(around[k] - o.value).toFixed(6) } : null);
  const right = b.kind === 'const' ? fixed(a.kind, r.right) : null, left = a.kind === 'const' ? fixed(b.kind, r.left) : null;
  return right ? { ...r, left: a.op, right, op: FLIP[r.op] } : left ? { ...r, left, right: b.op, op: FLIP[r.op] } : null;
}
export function turnAround(doc) {
  const entry = turnRule(doc.entry), exit = doc.exit ? turnRule(doc.exit) : undefined; if (!entry || exit === null) return null; let sl = doc.risk?.sl;
  if (sl?.type === 'prim') { const o = turn({ kind: 'primitive', name: sl.anchor, source: sl.source, params: sl.params, sub: sl.sub }); if (o?.kind !== 'price') return null; sl = { ...sl, anchor: o.op.name, ...(o.op.sub ? { sub: o.op.sub } : {}), ...(o.op.source ? { source: o.op.source } : {}) }; }
  return { ...doc, side: doc.side === 'short' ? 'long' : 'short', entry, ...(exit ? { exit } : {}), ...(doc.risk ? { risk: { ...doc.risk, ...(sl ? { sl } : {}) } } : {}) };
}

// The stretches in which a position may be open: each day session, each futures day, or everything (nights and pauses included)
function stretches(at, hours, [from, to]) {
  if (hours === 'hold') return [[0, at.length - 1]]; const out = [];
  at.forEach((x, i) => { if (hours === 'day' && (x.min < from || x.min >= to)) return; const l = out.at(-1); if (l && at[l[1]].day === x.day) l[1] = i; else out.push([i, i]); });
  return out;
}

// One market. base: its 5-minute candles on the price of one contract. o: { minutes, hours: 'day'|'full'|'hold', window: [from, to] in
// minutes of New York, fill, fee (one contract, one way), slip (steps, one way), point (dollars a point), both, until (no day after this one) }
export function testMarket(market, base, strategy, o) {
  const { minutes = 5, hours = 'day', fill = 'next_open', fee = 0, slip = 1, tick, until = null } = o, point = o.point ?? market.point, bars = longer(base, minutes); if (bars.length < 50) return { trades: [], days: 0, alreadyTrue: 0, bars, prims: new Map() };
  const at = bars.map((b) => clockOf(b.t)), docs = [strategy, ...(o.both ? [turnAround(strategy)] : [])].filter(Boolean), digits = Math.min(10, Math.max(4, decimals(tick) + 2)), levels = levelSeries(base, market.day), prims = new Map();
  for (const doc of docs) for (const p of collectPrimitives(doc)) { const k = primKey(p), name = p.name === 'vwap' ? 'vwap' : LEVELS.names.includes(p.name) ? `${p.name}.${p.sub || 'high'}${p.name === 'first_range' ? `.${p.params?.minutes ?? 30}` : ''}` : null; if (!prims.has(k)) prims.set(k, name ? atEnd(levels[name], base, bars, minutes) : compute(bars, p)); }
  const warm = Math.min(600, Math.max(...docs.map(warmupOf), 0) + 60), cost = (2 * fee) / point + 2 * slip * tick, trades = []; let days = 0, alreadyTrue = 0;
  const allowed = (i) => !o.window || (at[i].min >= o.window[0] && at[i].min < o.window[1]);
  for (const [a, z] of stretches(at, hours, market.day)) {
    if (until && hours !== 'hold' && at[z].day > until) continue; days++; const s = Math.max(0, a - warm), part = bars.slice(s, z + 1), cut = new Map([...prims].map(([k, v]) => [k, v.slice(s, z + 1)])), busy = docs.map(() => []);
    const one = (doc, k) => { const r = simulate(part, doc, { fill, tick, digits, through: tick, prims: cut, dayOf, costBps: (e) => (cost / 2 / (fill === 'close' ? part[e].c : part[e].o)) * 1e4, canEnter: (e, i) => e >= a - s && allowed(e + s) && (hours === 'hold' || at[e + s].day === at[i + s]?.day) && !busy[k].some(([x, y]) => e >= x && e <= y) }); return r; };
    // both ways: one position at a time. Of two that overlap, the one that came first stays
    let runs = docs.map(one); for (let n = 0; n < 500; n++) { const all = runs.flatMap((r, k) => r.trades.map((t) => ({ t, k }))).sort((x, y) => x.t.entryBar - y.t.entryBar || x.k - y.k), i = all.findIndex((x, j) => j > 0 && x.t.entryBar <= all[j - 1].t.exitBar); if (i < 1) break; busy[all[i].k].push([all[i - 1].t.entryBar, all[i - 1].t.exitBar]); runs = docs.map(one); }
    runs.forEach((r, k) => { alreadyTrue += r.alreadyTrue; for (const t of r.trades) trades.push(rowOf(market, docs[k], t, { at, s, cost, point, hours, minutes, last: z === bars.length - 1 })); });
  }
  return { trades: trades.sort((x, y) => x.entry_ts - y.entry_ts), days, alreadyTrue, bars, prims, at };
}
const two = (x) => String(x).padStart(2, '0'), clock = (min) => { const m = ((min % 1440) + 1440) % 1440; return `${two(Math.floor(m / 60))}:${two(m % 60)}`; }, r2 = (x) => Math.round(x * 100) / 100;
// one trade with one contract, in points and dollars, after costs
function rowOf(market, doc, t, { at, s, cost, point, hours, minutes, last }) {
  const dir = doc.side === 'short' ? -1 : 1, points = (t.exit - t.entry) * dir - cost, risk = t.stop != null ? Math.abs(t.entry - t.stop) : null, far = (p) => r2((p / 100) * t.entry * point), e = at[s + t.entryBar], x = at[s + t.exitBar];
  return {
    symbol: market.key, side: doc.side || 'long', day: e.day, entryEt: clock(e.min), exitEt: clock(x.min + (t.reason === 'open' || t.reason === 'exit' ? minutes : 0)), entry_ts: t.entry_ts, exit_ts: t.exit_ts, signal_ts: t.signal_ts, entry: t.entry, exit: t.exit, stop: t.stop, targets: t.targets,
    points: +points.toPrecision(8), ret: r2(points * point), cost: r2(cost * point), r: risk ? Math.round((points / risk) * 1000) / 1000 : null, risk: risk ? r2(risk * point) : null, mfe: far(t.mfe), mae: far(t.mae), reason: t.reason === 'open' && !(hours === 'hold' && last) ? 'end' : t.reason, bars_held: t.bars_held,
  };
}
