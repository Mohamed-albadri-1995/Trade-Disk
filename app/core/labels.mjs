// Trade-Disk — Radar outcome labels, collected after the close (or any time later —
// it reads from Yahoo, which keeps intraday history for weeks). For every stock seen
// on any screener that day it stores the day's open/high/low/close AND the full
// intraday 5-minute bar path. With the bar path, ANY forward label a model wants —
// the high/low/return from 9:40 (or any snapshot time) to the close, time-to-target,
// max favourable/adverse excursion — is computable offline from stored data. So the
// features (snapshots) and the outcomes (labels) join on (day, ticker).

import * as yahoo from '../providers/yahoo.mjs';
import { etDay } from './register.mjs';
import { failureLog } from './failures.mjs';
import { allRows } from '../lib/pages.mjs';

const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
export const BENCHMARK = 'SPY';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const etDateOf = (tsSec) => new Date(tsSec * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

// Compute and store labels for every ticker an account collected on `day`. `sb` owns
// the writes (admin for the scheduler, the user's client for a manual run).
// `onlyMissing` skips tickers that already have a label for that day (used by the back-fill).
export async function computeLabels(sb, uid, day = etDay(), { onlyMissing = false } = {}) {
  if (!sb) return { ok: false, error: 'data labels need a database client' };
  // every stock on the day's registers (one row per stock per screener). Read in pages:
  // the API caps a request at 1000 rows, and reading the snapshots unpaged labelled only
  // the ~20 tickers that happened to be in the first 1000 of several thousand rows.
  const seen = [
    ...await allRows(() => sb.from('radar_register').select('ticker').eq('owner_id', uid).eq('day', day).order('ticker')),
    ...await allRows(() => sb.from('radar_snapshot').select('ticker').eq('owner_id', uid).eq('day', day).order('taken_at')),
  ];
  let tickers = [...new Set(seen.map((r) => r.ticker))];
  if (!tickers.length) return { ok: true, day, tickers: 0, labeled: 0 };
  const have = onlyMissing
    ? new Set((await allRows(() => sb.from('radar_snapshot_label').select('ticker').eq('owner_id', uid).eq('day', day).order('ticker'))).map((r) => r.ticker))
    : new Set();
  // SPY is labelled alongside every collection day: the scorecard compares each stock with
  // what the market did over the same minutes.
  if (!have.has(BENCHMARK) && !tickers.includes(BENCHMARK)) await labelOne(sb, uid, day, BENCHMARK).catch(() => false);
  tickers = tickers.filter((t) => !have.has(t));

  let labeled = 0;
  const log = await failureLog(sb, uid, day, 'result');
  for (const t of tickers) {
    // a stock whose prices can't be fetched is noted, and tried again by the back-fill
    try { if (await labelOne(sb, uid, day, t)) { labeled++; await log.worked(t); } else await log.failed(t, 'Yahoo has no prices for this day'); }
    catch (e) { await log.failed(t, e); }
    await sleep(200);
  }
  return { ok: true, day, tickers: tickers.length, labeled };
}

// Fetch and store one ticker's day. false when Yahoo has no bars for it.
async function labelOne(sb, uid, day, t) {
  // A month of 5-minute bars covers a recent day; older days need the 60-day range, which
  // is as far back as Yahoo keeps them.
  const age = (Date.now() - Date.parse(day + 'T12:00:00Z')) / 86400e3;
  const { bars } = await yahoo.chart(t, { range: age > 25 ? '60d' : '1mo', interval: '5m' });
  const dayBars = (bars || []).filter((b) => etDateOf(b.t) === day && b.c != null);
  if (!dayBars.length) return false;
  const n4 = (v) => (Number.isFinite(v) ? +v.toFixed(4) : null);
  chk(await sb.from('radar_snapshot_label').upsert({
    owner_id: uid, day, ticker: t,
    open: n4(dayBars[0].o), close: n4(dayBars.at(-1).c),
    high: n4(Math.max(...dayBars.map((b) => b.h))), low: n4(Math.min(...dayBars.map((b) => b.l))),
    bars: dayBars.map((b) => ({ t: b.t, o: n4(b.o), h: n4(b.h), l: n4(b.l), c: n4(b.c), v: b.v })),
    computed_at: new Date().toISOString(),
  }, { onConflict: 'owner_id,day,ticker' }));
  return true;
}

// Label every past collection day of the last `days` days that still has unlabelled
// stocks (Yahoo keeps 5-minute bars for 60 days). Today is left to the after-close
// run. Returns one line per day it worked on.
export async function backfillLabels(sb, uid, { days = 58, today = etDay() } = {}) {
  const since = new Date(Date.parse(today + 'T12:00:00Z') - days * 86400e3).toISOString().slice(0, 10);
  const rows = await allRows(() => sb.from('radar_register').select('day').eq('owner_id', uid).gte('day', since).order('day'));
  const out = [];
  for (const day of [...new Set(rows.map((r) => r.day))].filter((d) => d < today)) {
    const r = await computeLabels(sb, uid, day, { onlyMissing: true });
    if (r.tickers) out.push(r);
  }
  return out;
}
