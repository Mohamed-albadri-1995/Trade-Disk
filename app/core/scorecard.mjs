// Trade-Disk — the screener scorecard: does buying what a screener finds make money?
//
// For every stock a screener surfaced: buy at the open of the first 5-minute bar AFTER
// it was first seen (never earlier — no look-ahead), and never before 09:35 ET or outside
// market hours: a stock seen before then is bought at 09:35. Sell at that day's close, subtract
// a round-trip cost, and subtract what SPY did over the same minutes. What is left is
// what the screener itself added.
//
// Stocks found on the same day move together, so 500 picks in one day are one day's
// evidence, not 500. Every test here is on the DAILY average, and the bar for calling
// something an edge is raised because several screeners are tested at once: with five,
// one will look good by luck about one time in five at the usual |t| > 2.
//
// Pure: the API hands in the picks; nothing here touches a database or a feed.

export const COST_PCT = 0.2;       // round trip, spread + slippage, in %
export const MIN_DAYS = 20, MIN_PICKS = 30;
// How large t must be, for n observations. Few observations need a larger one. "Strong" is
// p < 0.002: five screeners × five holding times are 25 questions, and at the usual 0.05 one
// or two would look good by luck. The other is the usual p < 0.05.
const STRONG = [[5, 7.17], [6, 5.89], [8, 4.79], [11, 4.14], [16, 3.73], [21, 3.55], [31, 3.39], [41, 3.31], [61, 3.23], [121, 3.16]], USUAL = [[5, 2.78], [6, 2.57], [8, 2.36], [11, 2.23], [16, 2.13], [21, 2.09], [31, 2.04], [61, 2]];
export const needT = (n, strong = false) => { const t = strong ? STRONG : USUAL; return (t.findLast(([k]) => n >= k) || [0, Infinity])[1]; };

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
export function tStat(a) {
  if (a.length < 2) return null;
  const m = mean(a), sd = Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
  return sd > 0 ? m / (sd / Math.sqrt(a.length)) : null;
}

const VERDICTS = {
  little: ['Not enough data yet', `Needs at least ${MIN_DAYS} days and ${MIN_PICKS} stocks before the numbers mean anything.`],
  edge: ['Evidence of an edge', 'Beat the market after costs, in both halves of the period and on days after the rules were fixed, by more than luck explains. Paper-trade it before risking money.'],
  hint: ['Promising, not proven', 'Ahead of the market so far, but not by enough to rule out luck. Keep collecting; do not size up on it.'],
  avoid: ['Loses money this way', 'Buying these when they appear and holding to the close lost to the market by more than luck explains.'],
  none: ['No edge shown', 'The result is about what you would get by chance.'],
};

// picks: [{ day, screener, entry, close, hi, lo, adr, spyEntry, spyClose }]
export function scorecard(picks, { cost = COST_PCT, names = {}, freshFrom = null } = {}) {
  const by = new Map();
  let noBenchmark = 0;
  for (const p of picks) {
    if (!(p.entry > 0) || !(p.close > 0)) continue;
    // a pick with no SPY bars that day cannot be compared, so it is counted, not guessed
    if (!(p.spyEntry > 0) || !(p.spyClose > 0)) { noBenchmark++; continue; }
    const net = 100 * (p.close / p.entry - 1) - (p.cost ?? cost), spy = 100 * (p.spyClose / p.spyEntry - 1);
    if (!by.has(p.screener)) by.set(p.screener, []);
    by.get(p.screener).push({ day: p.day, net, spy, excess: net - spy,
      up: p.adr > 0 ? 100 * (p.hi / p.entry - 1) / p.adr : null, down: p.adr > 0 ? 100 * (1 - p.lo / p.entry) / p.adr : null });
  }
  const rows = [...by.entries()].map(([key, ps]) => {
    const days = new Map();
    for (const p of ps) { if (!days.has(p.day)) days.set(p.day, []); days.get(p.day).push(p.excess); }
    const daily = [...days.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, xs]) => ({ day, excess: mean(xs), n: xs.length }));
    const xs = daily.map((d) => d.excess), half = xs.length >> 1;
    const first = mean(xs.slice(0, half)), second = mean(xs.slice(half)), t = tStat(xs), avg = mean(xs), med = median(ps.map((p) => p.excess));
    const best = xs.length > 1 ? mean([...xs].sort((a, b) => a - b).slice(0, -1)) : null;   // without its single best day
    const fresh = freshFrom ? daily.filter((d) => d.day >= freshFrom).map((d) => d.excess) : xs;   // days nobody had seen when the rules were written
    const verdict = xs.length < MIN_DAYS || ps.length < MIN_PICKS ? 'little'
      : t >= needT(xs.length, true) && first > 0 && second > 0 && med > 0 && best > 0 && fresh.length >= MIN_DAYS && mean(fresh) > 0 ? 'edge'
        : t >= needT(xs.length) && best > 0 ? 'hint' : t <= -needT(xs.length) ? 'avoid' : 'none';
    return {
      key, name: names[key] || key, verdict, label: VERDICTS[verdict][0], why: VERDICTS[verdict][1],
      picks: ps.length, days: xs.length, avgDayPct: r2(avg), medianPickPct: r2(med), t: r2(t),
      winPct: Math.round(100 * ps.filter((p) => p.net > 0).length / ps.length),
      beatPct: Math.round(100 * ps.filter((p) => p.excess > 0).length / ps.length),
      goodDaysPct: Math.round(100 * xs.filter((x) => x > 0).length / xs.length),
      freshDays: fresh.length, freshPct: r2(mean(fresh)), firstHalfPct: r2(first), secondHalfPct: r2(second), withoutBestDayPct: r2(best),
      netPct: r2(mean(ps.map((p) => p.net))), spyPct: r2(mean(ps.map((p) => p.spy))),
      upAdr: r2(median(ps.map((p) => p.up).filter((v) => v != null))), downAdr: r2(median(ps.map((p) => p.down).filter((v) => v != null))),
      daily: daily.map((d) => ({ day: d.day, excess: r2(d.excess), n: d.n })),
    };
  }).sort((a, b) => (b.t ?? -99) - (a.t ?? -99));
  const all = picks.map((p) => p.day).sort();
  return { rows, cost, noBenchmark, from: all[0] || null, to: all.at(-1) || null };
}
