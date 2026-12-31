// Trade-Disk — one find on its candles, for the History tab: where it was found, the first
// price after that, what became of it, and the shapes of its small chart. Plain JS, so that
// it is tested under Node. A candle is [seconds, open, high, low, close, volume], with a 1
// at the end when it stands for the whole day.

export const FOLLOW = [[0, 'End of day'], [1, '1 day'], [5, '5 days'], [10, '10 days'], [20, '20 days']];
// the candles to choose from for each of them ('D': a day), and the ones it starts with: the
// longer the time, the longer the candle, so that all of it fits on a phone
export const CANDLES = { 0: [1, 5, 15, 30, 60], 1: [1, 5, 15, 30, 60], 5: [15, 30, 60, 'D'], 10: [30, 60, 120, 'D'], 20: [30, 60, 120, 'D'] };
export const USUAL = { 0: 5, 1: 15, 5: 30, 10: 60, 20: 120 };
export const NAME = { 1: '1 min', 5: '5 min', 15: '15 min', 30: '30 min', 60: '1 hour', 120: '2 hours', D: 'Daily' };
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const money = (v) => (v == null ? '—' : `$${v.toLocaleString('en-US', v < 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 4 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const pct = (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`);
export const shortDay = (d) => `${+d.slice(8)} ${MONTH[+d.slice(5, 7) - 1]}`;
export const longDay = (d) => `${WEEK[new Date(d + 'T12:00:00Z').getUTCDay()]} ${shortDay(d)} ${d.slice(0, 4)}`;

// New York's day and minute of a candle. One clock reading per day is enough: US clocks only
// change on a Sunday, and market hours never cross midnight in either zone.
const shift = new Map();
export function newYork(t) {
  const d = Math.floor(t / 86400);
  if (!shift.has(d)) shift.set(d, (Number(new Date(d * 86400e3 + 43200e3).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false })) - 12) * 3600);
  const s = t + shift.get(d);
  return { day: new Date(s * 1000).toISOString().slice(0, 10), min: Math.floor((s % 86400) / 60) };
}

// Longer candles put together from short ones, by the hours of the market (from 09:30 on), each
// at the time it begins. A whole day in one candle has nothing from before the open.
export function join(bars, size) {
  const out = []; let now = null;
  for (const [t, o, h, l, c, v, all] of bars) {
    const n = newYork(t), slot = size === 'D' || all ? 'D' : Math.floor((n.min - 570) / size), key = `${n.day} ${slot}`, x = out.at(-1);
    if (slot === 'D' && n.min < 570) continue;
    if (key === now) { x[2] = Math.max(x[2], h); x[3] = Math.min(x[3], l); x[4] = c; x[5] += v; } else out.push(slot === 'D' ? [t, o, h, l, c, v, 1] : [t - (n.min - 570 - slot * size) * 60 - (t % 60), o, h, l, c, v]);
    now = key;
  }
  return out;
}

// Which of a stock's two sets of candles a chart is drawn from, the ordinary ones or the 1-minute
// ones, and which it still lacks: [chart, 'plain' | 'fine' | null]. Of a day long ago the
// ordinary ones are 1-hour candles, so everything shorter is made of the 1-minute ones.
export function source(plain, fine, size) {
  if (size === 1 || (size !== 'D' && plain && plain.every > size)) return [fine, !fine || fine.wait ? 'fine' : null];
  if (plain?.every === 60 && fine?.bars.length) return [fine, null];
  return [plain, plain ? null : 'plain'];
}

// why there is no chart (yet)
export function noChart(chart, notYet) {
  if (!chart) return 'Loading the chart…';
  if (chart.wait) return 'Waiting for its 1-minute prices. For days this old a few charts a minute are possible; each one is kept, so next time it is there at once. Candles of 1 hour do not need to wait.';
  if (chart.why === 'key') return 'Short candles of days this old need your Polygon key (Lab, Backtest).';
  if (chart.failed) return 'No answer from the price source now. Open it to try again, or choose other candles.';
  if (notYet) return 'No prices yet today. The market opens at 09:30 New York time.';
  return chart.every === 1 ? 'No 1-minute prices for this stock on this day. Choose other candles.' : 'No prices for this day.';
}

// row: a stock of /register-day; chart: its candles of /register-charts; left: market days
// still to come; size: the candles to draw. Returns those candles (bars), of which before the
// open only the last half hour before it was found there (all: every one); f, the candle it was
// found in (the first one when only the day is known, their number when it was found later); b, the candle of the first price after
// that (base); and now / up / dn, the result, the highest and the lowest point in % of that price.
export function read(row, day, follow, chart, left = 0, size = chart?.every, all = false) {
  const short = chart?.bars || [], found = row.firstSeenMin == null ? null : row.firstSeenMin + 570, from = found != null && found < 570 ? found - 30 : 570;
  const bars = join(short, size).filter((x) => { const n = newYork(x[0]); return all || x[6] || n.day !== day || n.min >= 570 || n.min + size > from; }), here = bars.map((x) => newYork(x[0]));
  const holds = (m) => here.findIndex((x, i) => x.day > day || (x.day === day && (bars[i][6] || m < x.min + size)));
  let { e = null, m = null } = row;
  // not worked out yet (tonight's job does it), or found by the old desk: the same rule on 5-minute candles
  if (!(e > 0) && found != null && chart?.every <= 5) {
    const x = join(short, 5).find((q) => { const n = newYork(q[0]); return n.day === day && n.min >= 575 && (row.at ? q[0] >= row.at : n.min > found) && q[5] > 0; });
    if (x) { e = x[1]; m = newYork(x[0]).min; }
  }
  const at = found == null ? 0 : holds(found), f = at < 0 && bars.length ? bars.length : at, b = m == null ? -1 : holds(m), base = e > 0 ? e : null, saved = row.r?.[follow];
  let now = null, up = null, dn = null;
  if (saved && saved[0] != null) [now, up, dn] = saved;
  else if (base && b >= 0) {
    const after = short.filter((x) => { const n = newYork(x[0]); return n.day > day || (n.day === day && (x[6] || n.min + chart.every > m)); }), of = (p) => 100 * (p / base - 1);
    if (after.length) { now = of(after.at(-1)[4]); up = of(Math.max(...after.map((x) => x[2]))); dn = of(Math.min(...after.map((x) => x[3]))); }
  }
  return { bars, here, found, e, m, f, b, base, now, up, dn, soFar: now != null && !saved && left > 0 };
}

// Prices from another source, put on the scale of the day of the find: after a split the
// sources re-write the past. close: what that day ended on in the list's own candles.
export function onScale(bars, day, close) {
  const b = bars.filter((x) => { const n = newYork(x.t); return n.day === day && n.min < 960; }).at(-1), q = b?.c > 0 && close > 0 ? close / b.c : 1;
  return Math.abs(q - 1) > 0.2 ? bars.map((x) => ({ ...x, o: x.o * q, h: x.h * q, l: x.l * q, c: x.c * q })) : bars;
}

export const foundText = (v) => (v.found == null ? 'Found that day, time not recorded' : `Found ${clock(v.found)}${v.found < 570 ? ', before the open' : v.found >= 960 ? ', after the close' : ''}`);

// the mark on every chart: the day and the time it was found
export const foundLabel = (v, day) => `found ${shortDay(day)}${v.found == null ? '' : `, ${clock(v.found)}`}`;

// The small chart as SVG paths. What came before the find is a part of its own (drawn paler).
export function shapes({ bars, here, f, base }, w, h, pad = { r: 52, t: 18, b: 18 }) {
  const n = bars.length, bw = (w - pad.r) / n, r = (v) => Math.round(v * 10) / 10, x = (i) => r(bw * (i + 0.5));
  let lo = Math.min(...bars.map((q) => q[3]), base ?? Infinity), hi = Math.max(...bars.map((q) => q[2]), base ?? -Infinity);
  const room = Math.max((hi - lo) * 0.05, (hi * 0.02 - (hi - lo)) / 2); lo -= room; hi += room;     // never closer than 2%: a stock that hardly moved must look like it
  const y = (p) => r(pad.t + ((hi - p) / (hi - lo)) * (h - pad.t - pad.b)), half = bw < 1.5 ? bw / 2 : bw * 0.32, thin = Math.min(1, Math.max(0.4, bw * 0.8)), from = f < 0 ? n : f, fine = (v) => Math.round(v * 100) / 100;
  const part = (a, z) => {
    const out = { up: ['', ''], down: ['', ''] };
    for (let i = a; i < z; i++) {
      const [, o, top, low, c] = bars[i], p = out[c >= o ? 'up' : 'down'], y0 = y(Math.max(o, c)), y1 = Math.max(y(Math.min(o, c)), y0 + 1), m = bw * (i + 0.5);
      p[0] += `M${fine(m)} ${y(top)}V${y(low)}`; p[1] += `M${fine(m - half)} ${y0}H${fine(m + half)}V${y1}H${fine(m - half)}Z`;
    }
    return out;
  };
  // under the chart: the hours of one day, or the days; a line where the market opens, or a day begins
  const days = here.reduce((a, q, i) => (i && here[i - 1].day === q.day ? a : [...a, i]), []), open = here.findIndex((q) => q.min >= 570), lines = [...(open > 0 && here[open].day === here[0].day ? [open] : []), ...days.slice(1)];
  let ticks;
  if (days.length > 1) { const every = Math.ceil(46 / ((w - pad.r) / days.length)); ticks = days.filter((_, k) => k % every === 0).map((i) => ({ x: r(bw * i), text: shortDay(here[i].day) })); }
  else ticks = [300, 360, 420, 480, 540, 600, 660, 720, 780, 840, 900].filter((m) => here.at(-1)?.min < 800 || m % 120 === 0).map((m) => [m, here.findIndex((q) => q.min >= m)]).filter(([, i]) => i > 0).map(([m, i]) => ({ x: r(bw * i), text: clock(m) })).reduce((a, t) => (a.length && t.x - a.at(-1).x < 36 ? a : [...a, t]), []);
  return { before: part(0, from), after: part(from, n), x, y, r, bw, thin, end: w - pad.r, days: lines.map((i) => r(bw * i)), ticks };
}

// The order of the list; a stock without a result comes last.
export function sorted(rows, order, follow) {
  if (order === 'time') return rows;
  const v = (r) => r.r?.[follow]?.[0], way = order === 'best' ? -1 : 1;
  return [...rows].sort((a, b) => (v(a) == null) - (v(b) == null) || (v(a) == null ? 0 : way * (v(a) - v(b))));
}
