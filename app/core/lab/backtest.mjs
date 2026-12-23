// Trade-Disk — the Lab's backtest runner. A strategy, replayed over a range on a
// universe of symbols, honestly. For each symbol it calls the SAME simulate() the
// chart preview uses (evaluate.mjs), over that symbol's bars up to the range end,
// and keeps only the trades ENTERED inside the range (bars before the start are
// warm-up context, never trades) — so there is no second evaluator and no
// look-ahead. The report (report.mjs) is computed afterwards from the stored
// trades, in unit % or real-money account terms.

import * as yahoo from '../../providers/yahoo.mjs';
import { simulate } from './evaluate.mjs';
import { qpPrims } from './qpprims.mjs';
import { report } from './report.mjs';
import { dailyWindow } from './eligibility.mjs';
import { sideBps, dollarVolBefore } from '../costs.mjs';

// Costs that follow the stock: its price and what it traded over the 20 days before.
export const stockCost = (bars) => (i) => sideBps({ price: bars[i].o, dollarVol: dollarVolBefore(bars, i) });

const toUnix = (d) => Math.floor(new Date(d + 'T00:00:00Z').getTime() / 1000);

// Pick a Yahoo range that reaches back past the start (plus warm-up headroom).
function yahooRange(startUnix) {
  const years = (Date.now() / 1000 - startUnix) / (365 * 86400) + 0.3;
  if (years <= 1) return '1y';
  if (years <= 2) return '2y';
  if (years <= 5) return '5y';
  if (years <= 10) return '10y';
  return 'max';
}

// spec: { strategy, universe:{kind:'symbols'|'shortlist', symbols?}, start, end,
//         fill, costBps, feePerShare, feeMin, accounting:{mode,startEquity,riskPct|riskUsd} }
// deps: { getBars?(symbol,range)->{bars}, onProgress?(done,total,symbol) }
export async function runBacktest(spec, deps = {}) {
  const start = spec.start ? toUnix(spec.start) : 0;
  const end = spec.end ? toUnix(spec.end) + 86400 : Math.floor(Date.now() / 1000);
  const range = yahooRange(start || Date.now() / 1000 - 2 * 365 * 86400);
  const getBars = deps.getBars || ((sym) => yahoo.chart(sym, { range, interval: '1d' }));
  const symbols = (spec.universe?.symbols || []).map((s) => String(s).toUpperCase());
  if (!symbols.length) throw new Error('no symbols in the universe');

  const acct = spec.accounting || { mode: 'unit' };
  const all = [];
  const coverage = { requested: symbols.length, withBars: 0, empty: [], tooShort: [], failed: [], alreadyTrue: 0, perSymbol: {} };
  // when the screener found each stock (old saved runs: only the first time)
  const findsFor = (sym) => spec.universe?.finds?.[sym] || (spec.universe?.foundAt?.[sym] ? [spec.universe.foundAt[sym]] : null);

  let done = 0;
  for (let i = 0; i < symbols.length; i += 8) {                 // small chunks keep Yahoo happy
    await Promise.all(symbols.slice(i, i + 8).map(async (sym) => {
      let bars = [];
      try { ({ bars } = await getBars(sym, range)); } catch { bars = []; }
      done++; deps.onProgress?.(done, symbols.length, sym);
      if (!bars.length) { coverage.empty.push(sym); return; }
      coverage.withBars++;
      const usable = bars.filter((b) => b.t <= end);
      if (usable.length < 60) { coverage.tooShort.push(sym); return; }                            // need warm-up + range
      let trades; const window = dailyWindow(usable, findsFor(sym), spec.eligibility);
      try {
        const prims = await qpPrims(usable, spec.strategy);      // the REAL qp library (Python); null → JS fallback
        const sim = simulate(usable, spec.strategy, { fill: spec.fill, costBps: spec.costModel === 'auto' ? stockCost(usable) : spec.costBps, prims, canEnter: window?.canEnter, alreadyTrue: spec.eligibility?.alreadyTrue });
        trades = sim.trades; coverage.alreadyTrue += sim.alreadyTrue;
      } catch (e) { coverage.failed.push({ symbol: sym, error: String(e.message || e).slice(0, 200) }); return; }
      const inRange = trades.filter((t) => t.entry_ts >= start && t.entry_ts < end).map((t) => { const f = window?.findFor(t.entryBar, spec.fill === 'close' || spec.fill === 'live' ? t.entryBar : t.entryBar - 1); return { ...t, symbol: sym, ...(f ? { foundDay: f.day, foundMin: f.min } : {}) }; });
      coverage.perSymbol[sym] = inRange.length;
      all.push(...inRange);
    }));
  }

  all.sort((a, b) => a.entry_ts - b.entry_ts || a.exit_ts - b.exit_ts);

  // account sizing, walked in time: shares from the stop so every stop-out risks the same
  // budget, sized on the equity REALISED by the entry time (a trade still running elsewhere
  // has not paid out yet), and capped by the cash not already in open positions (no margin:
  // several positions at once share one account). Trades with no usable stop, or that the
  // cash cannot take, are excluded and counted — never silently sized at 1. A position
  // still open at the end ties up its cash and is reported unrealised.
  const accountInfo = { skippedNoStop: 0, skippedNoBuyingPower: 0 };
  if (acct.mode === 'account') {
    let equity = +acct.startEquity || 10000;
    const feePS = +spec.feePerShare || 0, feeMin = +spec.feeMin || 0;
    const open = [];                                  // { t, exit_ts, cost } — positions holding cash
    const realiseUpTo = (ts) => {
      open.sort((a, b) => a.exit_ts - b.exit_ts);
      while (open.length && open[0].exit_ts <= ts && open[0].t.reason !== 'open') {
        const p = open.shift(); equity += p.t.pnl; p.t.equityAfter = Math.round(equity * 100) / 100;
      }
    };
    for (const t of all) {
      realiseUpTo(t.entry_ts);
      const rps = t.stop != null ? Math.abs(t.entry - t.stop) : null;
      if (!rps) { t.skipped = 'no stop'; accountInfo.skippedNoStop++; continue; }
      const budget = acct.riskUsd != null ? +acct.riskUsd : equity * (+acct.riskPct || 1) / 100;
      const cash = equity - open.reduce((a, p) => a + p.cost, 0);
      const shares = Math.min(Math.floor(budget / rps), Math.floor(cash / t.entry));
      if (shares < 1) { t.skipped = 'buying power'; accountInfo.skippedNoBuyingPower++; continue; }
      const fees = Math.max(feeMin, feePS * shares) * 2;         // two orders
      t.shares = shares; t.pnl = Math.round((shares * t.entry * (t.ret / 100) - fees) * 100) / 100;
      open.push({ t, exit_ts: t.exit_ts, cost: shares * t.entry });
    }
    realiseUpTo(Infinity);
  }
  const counted = acct.mode === 'account' ? all.filter((t) => t.skipped == null) : all;

  const rep = report(counted, { mode: acct.mode, startEquity: +acct.startEquity || 10000 });
  rep.coverage = coverage;
  if (acct.mode === 'account') rep.account = accountInfo;
  return { report: rep, trades: counted, spec: { ...spec, builtAt: new Date().toISOString() } };
}
