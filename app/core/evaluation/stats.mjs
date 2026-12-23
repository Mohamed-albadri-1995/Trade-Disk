// Screener Evaluation — how sure can we be? Finds on one day move together, and so do finds of
// one stock, so rows are never treated as separate proof. The bootstrap redraws whole blocks of
// time AND whole stocks to find the error; the range and the odds then use Student's t with the
// number of separate blocks or stocks, whichever is fewer, so few days give a wide range. Holds of h sessions that start on neighbouring days are nearly the same
// bet, so a block is h sessions long. Same numbers in, same numbers out: the draw is seeded.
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

// rows: [{ x, block, symbol }] → the mean of x, its range, and how many separate facts it is worth
export function clustered(rows, { resamples, level, seed } = METHOD.stats) {
  const n = rows.length; if (!n) return { n: 0, mean: null, low: null, high: null, p: null, effective: 0, blocks: 0, symbols: 0 };
  const ids = (k) => { const m = new Map(); return [Int32Array.from(rows, (r) => { if (!m.has(r[k])) m.set(r[k], m.size); return m.get(r[k]); }), m.size]; };
  const [bi, B] = ids('block'), [si, S] = ids('symbol'), x = Float64Array.from(rows, (r) => r.x), mean = x.reduce((a, b) => a + b, 0) / n;
  const out = { n, mean, blocks: B, symbols: S };
  if (B < 2 || S < 2) return { ...out, low: null, high: null, p: null, effective: Math.min(B, S) };
  const rand = random(seed), wb = new Float64Array(B), ws = new Float64Array(S), draws = [];
  for (let k = 0; k < resamples; k++) {
    wb.fill(0); ws.fill(0); for (let i = 0; i < B; i++) wb[(rand() * B) | 0]++; for (let i = 0; i < S; i++) ws[(rand() * S) | 0]++;
    let a = 0, w = 0; for (let i = 0; i < n; i++) { const q = wb[bi[i]] * ws[si[i]]; a += q * x[i]; w += q; } if (w) draws.push(a / w);
  }
  const m = draws.reduce((a, b) => a + b, 0) / draws.length, v = draws.reduce((a, b) => a + (b - m) ** 2, 0) / (draws.length - 1), s2 = x.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1);
  const df = Math.min(B, S) - 1, se = Math.sqrt(v), wide = tQuantile((1 + level) / 2, df) * se;
  return { ...out, se, low: mean - wide, high: mean + wide, p: se > 0 ? 2 * tTail(Math.abs(mean) / se, df) : mean === 0 ? 1 : null, effective: v > 0 ? Math.min(n, s2 / v) : Math.min(B, S) };
}

// Benjamini–Hochberg: with many questions asked at once, how many of the "finds" are luck?
// Returns, in the order given, the smallest false-discovery rate at which each would still count.
export function falseDiscovery(ps) {
  const live = ps.map((p, i) => [p, i]).filter(([p]) => p != null).sort((a, b) => b[0] - a[0]), out = ps.map(() => null); let low = 1;
  live.forEach(([p, i], k) => { low = Math.min(low, p * live.length / (live.length - k)); out[i] = low; });
  return out;
}
