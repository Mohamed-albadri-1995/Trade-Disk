// Trade-Disk — one find on its candles, for the History tab: where it was found, the first
// price after that, what became of it, and the shapes of its small chart. Plain JS, so that
// it is tested under Node. A candle is [seconds, open, high, low, close, volume], with a 1
// at the end when it stands for the whole day.

export const FOLLOW = [[0, 'End of day'], [1, '1 day'], [5, '5 days'], [10, '10 days'], [20, '20 days']];
export const EVERY = { 5: '5 minutes', 15: '15 minutes', 30: '30 minutes', 60: '1 hour', 120: '2 hours' };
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

// row: a stock of /register-day; chart: its candles of /register-charts; left: market days
// still to come. Returns f, the candle it was found in (the first one when it was found
// before the open, or when only the day is known); b, the candle of the first price after
// that (base); and now / up / dn, the result, the highest and the lowest point in % of that
// price.
export function read(row, day, follow, chart, left = 0) {
  const bars = chart?.bars || [], here = bars.map((x) => newYork(x[0])), found = row.firstSeenMin == null ? null : row.firstSeenMin + 570;
  const holds = (m) => here.findIndex((x, i) => x.day > day || (x.day === day && m < x.min + (bars[i][6] ? 390 : chart.every)));
  let { e = null, m = null } = row;
  // not worked out yet (tonight's job does it): the same rule on the same 5-minute candles
  if (!(e > 0) && chart?.every === 5 && row.at) {
    const i = bars.findIndex((x, n) => x[0] >= row.at && here[n].day === day && here[n].min >= 575 && x[5] > 0);
    if (i >= 0) { e = bars[i][1]; m = here[i].min; }
  }
  const f = !bars.length ? -1 : found == null ? 0 : holds(found), b = m == null ? -1 : holds(m), base = e > 0 ? e : null, saved = row.r?.[follow];
  let now = null, up = null, dn = null;
  if (saved && saved[0] != null) [now, up, dn] = saved;
  else if (base && b >= 0) {
    const after = bars.slice(b), of = (p) => 100 * (p / base - 1);
    now = of(after.at(-1)[4]); up = of(Math.max(...after.map((x) => x[2]))); dn = of(Math.min(...after.map((x) => x[3])));
  }
  return { here, found, e, m, f, b, base, now, up, dn, soFar: now != null && !saved && left > 0 };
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
export function shapes(bars, { here, f, base }, w, h, pad = { r: 52, t: 18, b: 18 }) {
  const n = bars.length, bw = (w - pad.r) / n, r = (v) => Math.round(v * 10) / 10, x = (i) => r(bw * (i + 0.5));
  let lo = Math.min(...bars.map((q) => q[3]), base ?? Infinity), hi = Math.max(...bars.map((q) => q[2]), base ?? -Infinity);
  const room = Math.max((hi - lo) * 0.05, (hi * 0.02 - (hi - lo)) / 2); lo -= room; hi += room;     // never closer than 2%: a stock that hardly moved must look like it
  const y = (p) => r(pad.t + ((hi - p) / (hi - lo)) * (h - pad.t - pad.b)), half = Math.max(0.5, bw * 0.32), from = f < 0 ? n : f;
  const part = (a, z) => {
    const out = { up: ['', ''], down: ['', ''] };
    for (let i = a; i < z; i++) {
      const [, o, top, low, c] = bars[i], p = out[c >= o ? 'up' : 'down'], y0 = y(Math.max(o, c)), y1 = Math.max(y(Math.min(o, c)), y0 + 1);
      p[0] += `M${x(i)} ${y(top)}V${y(low)}`; p[1] += `M${r(x(i) - half)} ${y0}H${r(x(i) + half)}V${y1}H${r(x(i) - half)}Z`;
    }
    return out;
  };
  // under the chart: the hours of one day, or the days
  const days = here.reduce((a, q, i) => (i && here[i - 1].day === q.day ? a : [...a, i]), []);
  let ticks;
  if (days.length > 1) { const every = Math.ceil(46 / ((w - pad.r) / days.length)); ticks = days.filter((_, k) => k % every === 0).map((i) => ({ x: r(bw * i), text: shortDay(here[i].day) })); }
  else ticks = [600, 660, 720, 780, 840, 900].filter((m) => here.at(-1)?.min < 800 || m % 120 === 0).map((m) => [m, here.findIndex((q) => q.min >= m)]).filter(([, i]) => i > 0).map(([m, i]) => ({ x: r(bw * i), text: clock(m) }));
  return { before: part(0, from), after: part(from, n), x, y, r, bw, end: w - pad.r, days: days.slice(1).map((i) => r(bw * i)), ticks };
}

// The order of the list; a stock without a result comes last.
export function sorted(rows, order, follow) {
  if (order === 'time') return rows;
  const v = (r) => r.r?.[follow]?.[0], way = order === 'best' ? -1 : 1;
  return [...rows].sort((a, b) => (v(a) == null) - (v(b) == null) || (v(a) == null ? 0 : way * (v(a) - v(b))));
}
