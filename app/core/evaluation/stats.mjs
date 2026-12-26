// Screener Evaluation — how sure can we be? Finds on one day move together, so do finds of one
// stock, and one quiet stock may be the control for fifty finds. None of these are separate proof.
//   • the error adds up every pair of rows that shares a stretch of time or a stock, and a stock
//     counts as the same stock whether it was the find or the control (cluster-robust variance
//     for several overlapping groupings: Cameron, Gelbach & Miller 2011; Aronow, Samii & Assenova 2015);
//   • a hold of h sessions shares days with the holds that start just before and after it, so a
//     stretch is as long as the hold, and the time part of the error is raised for what still leaks
//     between two neighbouring stretches (overlapShare);
//   • the range uses Student's t with the smallest of: separate stretches, find stocks, control
//     stocks, each counted by how evenly it is used. Few or lopsided → a wide range.
// No random draws: same numbers in, same numbers out. tools/evaluation-null-check.mjs measures it.
import { METHOD } from './method.mjs';

export function random(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Student's t: the chance of a value above t, and the value with chance q below it
export function tTail(t, df) {
  if (t < 0) return 1 - tTail(-t, df);
  const lg = (z) => { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = z, s = 1.000000000190015; for (const k of c) s += k / ++y; const u = z + 5.5; return -(u - (z + 0.5) * Math.log(u)) + Math.log(2.5066282746310005 * s / z); };
  const beta = (x, a, b) => {                                     // incomplete beta, continued fraction
    if (x <= 0) return 0; if (x >= 1) return 1; if (x > (a + 1) / (a + b + 2)) return 1 - beta(1 - x, b, a);
    const f = (v) => (Math.abs(v) < 1e-300 ? 1e-300 : v); let c = 1, d = 1 / f(1 - (a + b) * x / (a + 1)), h = d;
    for (let m = 1; m < 300; m++) { let q = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)); d = 1 / f(1 + q * d); c = f(1 + q / c); h *= d * c; q = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1)); d = 1 / f(1 + q * d); c = f(1 + q / c); h *= d * c; if (Math.abs(d * c - 1) < 1e-14) break; }
    return h * Math.exp(lg(a + b) - lg(a) - lg(b) + a * Math.log(x) + b * Math.log(1 - x)) / a;
  };
  return beta(df / (df + t * t), df / 2, 0.5) / 2;
}
export function tQuantile(q, df) { let a = 0, b = 1e4; for (let i = 0; i < 200; i++) { const m = (a + b) / 2; if (1 - tTail(m, df) < q) a = m; else b = m; } return (a + b) / 2; }

// How many sessions one hold covers, and the stretch of time a find belongs to.
export const spanOf = (track, horizon) => (track === 'swing' ? horizon + 1 : 1);        // the entry day counts
export const blockOf = (sessionIndex, span) => Math.floor(sessionIndex / span);
// The share of the true variance that stretches of `span` sessions catch when holds of `span`
// sessions overlap: 1 with no overlap, about two thirds for long holds.
export const overlapShare = (span) => { let s = 1; for (let j = 1; j < span; j++) s += 2 * (1 - j / span) ** 2; return s / span; };
// "At least 5 points" is about the number itself. A sum of fractions can miss it by a hair, and that must not decide.
// The same for every other limit that is compared with a sum: 10 separate stretches of time, 70% of the pairs.
export const reaches = (x, least) => x >= least - 1e-12;
const evenly = (counts) => { const a = [...counts], t = a.reduce((x, y) => x + y, 0); return t ** 2 / a.reduce((x, y) => x + y * y, 0); };

// rows: [{ x, block, find, control?, id?, w? }] → the average of x, its range, and what it is worth.
// One find with k controls is k rows with the same id and w = 1/k: together one vote.
export function clustered(rows, { level } = METHOD.stats, { span = 1 } = {}) {
  const events = new Map(), T = new Map(), F = new Map(), C = new Map(), add = (m, k, v) => m.set(k, (m.get(k) || 0) + v); let W = 0, A = 0;
  rows.forEach((r, i) => { const w = r.w ?? 1, k = r.id ?? i, e = events.get(k) || [0, 0]; e[0] += w * r.x; e[1] += w; events.set(k, e); W += w; A += w * r.x; add(T, r.block, w); add(F, r.find, w); if (r.control != null) add(C, r.control, w); });
  if (!rows.length) return { n: 0, mean: null, low: null, high: null, p: null, effective: 0, blocks: 0, finds: 0, controls: 0, worth: 0 };
  const mean = A / W, worth = Math.min(evenly(T.values()), evenly(F.values()), C.size ? evenly(C.values()) : Infinity), out = { n: events.size, mean, blocks: T.size, finds: F.size, controls: C.size, worth };
  if (!reaches(worth, 2)) return { ...out, low: null, high: null, p: null, effective: worth };
  // sums of the leftover (x − mean) per stretch, per stock, and per pair of stocks (to take out what two shared stocks count twice)
  const t = new Map(), s = new Map(), pair = new Map(), ts = new Map(), tp = new Map(), squares = (m) => { let a = 0; for (const v of m.values()) a += v * v; return a; };
  for (const r of rows) { const u = (r.w ?? 1) * (r.x - mean) / W, own = r.control != null && r.control !== r.find; add(t, r.block, u); for (const k of own ? [r.find, r.control] : [r.find]) { add(s, k, u); add(ts, `${r.block}|${k}`, u); } if (own) { const k = r.find < r.control ? `${r.find}|${r.control}` : `${r.control}|${r.find}`; add(pair, k, u); add(tp, `${r.block}|${k}`, u); } }
  const few = (n) => (n > 1 ? n / (n - 1) : 1), time = squares(t) * few(T.size) / overlapShare(span), stock = Math.max(0, squares(s) - squares(pair)) * few(s.size), both = Math.max(0, squares(ts) - squares(tp));
  let alone = 0; for (const [a, w] of events.values()) alone += ((a - mean * w) / W) ** 2;                 // as if every find were separate
  const v = Math.max(time + stock - both, time, stock, alone), df = worth - 1, se = Math.sqrt(v), wide = tQuantile((1 + level) / 2, df) * se;   // sharing may only widen it
  return { ...out, se, low: mean - wide, high: mean + wide, p: se > 0 ? 2 * tTail(Math.abs(mean) / se, df) : mean === 0 ? 1 : null, effective: v > 0 ? events.size * alone / v : worth };
}

// Benjamini–Hochberg: with many questions asked at once, how many of the "finds" are luck?
// Returns, in the order given, the smallest false-discovery rate at which each would still count.
// A question that could not be answered yet (null) was still asked, so it still counts.
export function falseDiscovery(ps) {
  const live = ps.map((p, i) => [p, i]).filter(([p]) => p != null).sort((a, b) => b[0] - a[0]), out = ps.map(() => null); let low = 1;
  live.forEach(([p, i], k) => { low = Math.min(low, p * ps.length / (live.length - k)); out[i] = low; });
  return out;
}
