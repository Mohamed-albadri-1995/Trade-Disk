// Screener Evaluation — how big is a move for THIS stock, over THIS length, from THIS time of day?
// U = 1.4826 × the median distance of its past returns from their median. It is a ruler for
// size. It is not a probability, a target or proof of anything; the stock's own past
// percentiles always go beside it. Pure: give it prices, it returns numbers.
import { METHOD } from './method.mjs';

export const median = (a) => { if (!a.length) return null; const s = Float64Array.from(a).sort(), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function quantile(a, q) { if (!a.length) return null; const s = Float64Array.from(a).sort(), x = (s.length - 1) * q, i = Math.floor(x); return s[i] + (x - i) * ((s[i + 1] ?? s[i]) - s[i]); }
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const spread = (returns) => { const m = median(returns); return m == null ? null : { median: m, mad: median(returns.map((r) => Math.abs(r - m))) }; };

// past: [{ start, end, r }] = when each past window began and ended (sortable), and its log return.
// before: the find's entry. A window that had not ended by then would be a look into the future.
export function baseline(past, { track, before, method = METHOD }) {
  const t = method.tracks[track], use = past.filter((w) => Number.isFinite(w.r)).sort((a, b) => (a.end < b.end ? -1 : 1));
  if (use.some((w) => !(w.end < before))) throw new Error('a past window ends after the find: that would be looking ahead');
  const w = use.slice(-t.lookback), r = w.map((x) => x.r), s = spread(r), abs = r.map(Math.abs);
  const out = { method: method.version, n: r.length, wanted: t.lookback, from: w[0]?.start ?? null, to: w.at(-1)?.end ?? null, median: s?.median ?? null, mad: s?.mad ?? null, U: null, p50: quantile(abs, 0.5), p75: quantile(abs, 0.75), p90: quantile(abs, 0.9), recent: null, regime: null, returns: r };
  if (r.length < t.minHistory) return { ...out, status: 'baseline-insufficient' };
  if (!(s.mad > 0)) return { ...out, status: 'baseline-no-movement' };         // never zero volatility
  out.U = 1.4826 * s.mad;
  const last = r.slice(-t.recent), rs = last.length >= method.regime.minRecent ? spread(last) : null;
  if (rs) { out.recent = 1.4826 * rs.mad; const k = out.recent / out.U; out.regime = k > method.regime.high ? 'more-volatile' : k < method.regime.low ? 'calmer' : 'same'; }
  return { ...out, status: r.length < t.lookback * 0.9 ? 'short-history' : 'ok' };
}

// Past windows for Swing. sessions: [{ day, close }], oldest first and with no session missing;
// entryPrice(day) → the price at the SAME minute as the find's entry on that day, or null.
// Prices must be on one split-adjusted scale. A window counts only if it closed before the entry day.
export function swingWindows(sessions, h, entryDay, entryPrice, { lookback } = METHOD.tracks.swing) {
  const end = sessions.findIndex((s) => s.day >= entryDay), done = end < 0 ? sessions : sessions.slice(0, end), out = [];
  for (let i = Math.max(0, done.length - lookback - h); i + h < done.length; i++) { const p = entryPrice(done[i].day), c = done[i + h].close; if (p > 0 && c > 0) out.push({ start: done[i].day, end: done[i + h].day, r: Math.log(c / p) }); }
  return out;
}
// Past windows for Intraday. days: [{ day, bars, close }] before the find (close = closing minute);
// minute = the find's entry minute. Begins at the first trade within `bucket` minutes of it.
export function intradayWindows(days, h, minute, minuteOf, { bucket } = METHOD.tracks.intraday) {
  const out = [];
  for (const d of days) {
    const end = h === 'close' ? d.close : minute + h; if (end > d.close) continue;
    const i = d.bars.findIndex((b) => { const m = minuteOf(b.t); return m >= minute && m <= minute + bucket && b.v > 0; }); if (i < 0) continue;
    const stop = h === 'close' ? d.close : minuteOf(d.bars[i].t) + h; if (stop > d.close) continue;
    const last = d.bars.findLast((b) => minuteOf(b.t) < stop); if (last && d.bars[i].o > 0) out.push({ start: d.day, end: d.day, r: Math.log(last.c / d.bars[i].o) });
  }
  return out;
}

// Where a return stands in the stock's own past: 0 = below all of it, 1 = above all of it.
export const rank = (past, r) => (past.length ? (past.filter((x) => x < r).length + past.filter((x) => x === r).length / 2) / past.length : null);

// What happened after the entry. steps: the path from the entry on, oldest first:
//   [{ o, h, l, c, at }]  one-minute bars, then daily bars for later sessions; at = time or count.
// complete = false → unfinished or with holes, and never a zero return.
export function outcome({ entry, steps, complete, missing = null, base, bands = METHOD.bands }) {
  if (!complete || !steps?.length || !(entry > 0)) return { status: missing || (steps?.length ? 'horizon-incomplete' : 'no-prices') };
  const end = steps.at(-1).c, r = Math.log(end / entry), hi = Math.max(...steps.map((s) => s.h)), lo = Math.min(...steps.map((s) => s.l)), U = base?.U ?? null;
  const out = { status: 'ok', entry, end, ret: end / entry - 1, log: r, longMfe: hi / entry - 1, longMae: lo / entry - 1, shortMfe: (entry - lo) / entry, shortMae: (entry - hi) / entry };
  if (!(U > 0)) return { ...out, status: base?.status || 'baseline-insufficient' };
  const first = (test) => { const s = steps.find(test); return s ? s.at : null; }, up = entry * Math.exp(bands.strong * U), down = entry * Math.exp(-bands.strong * U), z = r / U;
  return { ...out, U, z, percentile: rank(base.returns, r), sizePercentile: rank(base.returns.map(Math.abs), Math.abs(r)),
    band: z >= bands.strong ? 'up' : z <= -bands.strong ? 'down' : 'inside', exceptional: z >= bands.exceptional ? 'up' : z <= -bands.exceptional ? 'down' : null, meaningful: Math.abs(z) >= bands.meaningful,
    touchedUp: first((s) => s.h >= up), touchedDown: first((s) => s.l <= down) };
}
export const average = mean;
