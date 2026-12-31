// Trade-Disk — the nightly job behind the results in the History tab: for every stock a screener found,
// work out what happened next (core/research.mjs) and keep it in radar_signal_outcome. A
// signal is worked out again each session until 20 sessions have passed, then left alone.
import * as yahoo from '../providers/yahoo.mjs';
import * as tv from '../providers/tradingview.mjs';
import { allRows } from '../lib/pages.mjs';
import { closeMinute, marketOpenDay, parts } from './calendar.mjs';
import { signalOutcome, research } from './research.mjs';

// TradingView's sectors → the closest US sector fund. An approximation: TradingView files
// Meta and Alphabet under technology services, and property companies under finance.
export const SECTOR_ETF = { 'Electronic Technology': 'XLK', 'Technology Services': 'XLK', 'Health Technology': 'XLV', 'Health Services': 'XLV', Finance: 'XLF', 'Energy Minerals': 'XLE', 'Industrial Services': 'XLE',
  'Producer Manufacturing': 'XLI', Transportation: 'XLI', 'Commercial Services': 'XLI', 'Distribution Services': 'XLI', 'Process Industries': 'XLB', 'Non-Energy Minerals': 'XLB', Utilities: 'XLU', Communications: 'XLC',
  'Consumer Non-Durables': 'XLP', 'Consumer Durables': 'XLY', 'Consumer Services': 'XLY', 'Retail Trade': 'XLY' };
const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const etDate = (sec) => new Date(sec * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
// one clock reading per New York day, then arithmetic (clocks never change during a session)
const minuteCache = new Map();
export const minuteOf = (sec) => { const h = Math.floor(sec / 43200); if (!minuteCache.has(h)) { if (minuteCache.size > 5000) minuteCache.clear(); const p = parts('America/New_York', new Date(h * 43200e3)); minuteCache.set(h, p.hh * 60 + p.mm); } return (minuteCache.get(h) + Math.floor((sec - h * 43200) / 60)) % 1440; };
export const finished = (bars, now) => { const et = parts('America/New_York', now), done = et.hh * 60 + et.mm >= closeMinute(et.date) + 5; return bars.map((b) => ({ ...b, day: etDate(b.t) })).filter((b) => b.day < et.date || (b.day === et.date && done)); };
// Yahoo sometimes has no daily bar for a session (22 December 2026 was missing a day later).
// Skipping it would move every "5 sessions later" by one. The day is rebuilt from 5-minute
// bars; a stock with none did not trade, so it keeps its last price.
export async function wholeDaily(symbol, sessions, { chart, now }) {
  const daily = finished((await chart(symbol, { range: '1y', interval: '1d' })).bars, now), have = new Set(daily.map((d) => d.day));
  const gone = sessions.filter((d) => daily.length && d > daily[0].day && !have.has(d));
  if (!gone.length) return daily;
  const five = Map.groupBy((await chart(symbol, { range: '60d', interval: '5m' })).bars, (b) => etDate(b.t));
  const all = [...daily, ...gone.map((day) => { const b = five.get(day); return b ? { day, o: b[0].o, h: Math.max(...b.map((x) => x.h)), l: Math.min(...b.map((x) => x.l)), c: b.at(-1).c, v: b.reduce((s, x) => s + (x.v || 0), 0) } : { day, v: 0 }; })].sort((a, b) => (a.day < b.day ? -1 : 1));
  all.forEach((d, i) => { if (d.c == null) d.o = d.h = d.l = d.c = all[i - 1].c; });
  return all;
}
// the market's finished sessions over the last 60 days, from the calendar, not the feed
export function recentSessions(now) {
  const days = Array.from({ length: 60 }, (_, i) => new Date(now.getTime() - (59 - i) * 86400e3)).map((d) => parts('America/New_York', d)).filter(marketOpenDay).map((p) => p.date);
  const et = parts('America/New_York', now), done = et.hh * 60 + et.mm >= closeMinute(et.date) + 5;
  return days.filter((d) => d < et.date || done);
}
async function each(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); })); }

export async function updateOutcomes(sb, uid, { now = new Date(), chart = yahoo.chart, quote = tv.quote } = {}) {
  const sessions = recentSessions(now), spyDaily = await wholeDaily('SPY', sessions, { chart, now }), through = spyDaily.at(-1)?.day;
  if (!through || !spyDaily.at(-1).v) return { ok: false, error: 'no SPY prices' };
  const mine = (t, cols) => () => sb.from(t).select(cols).eq('owner_id', uid).order('day').order('ticker');
  const [reg, have] = await Promise.all([allRows(() => mine('radar_register', 'day,screener,ticker,sym,first_seen,rules')().order('screener')), allRows(() => mine('radar_signal_outcome', 'day,screener,ticker,complete,through,sec:o->sec')().order('screener'))]);
  const id = (r) => `${r.day}|${r.screener}|${r.ticker}`, old = new Map(have.map((r) => [id(r), r]));
  const todo = reg.filter((r) => r.day <= through && r.ticker !== 'SPY' && !(old.get(id(r))?.complete || old.get(id(r))?.through === through));
  if (!todo.length) return { ok: true, through, signals: 0 };

  // benchmarks: SPY's 5-minute bars are saved with each day; the sector funds' come from Yahoo
  const days = [...new Set(todo.map((r) => r.day))], spyBars = await allRows(() => sb.from('radar_snapshot_label').select('day,close,bars').eq('owner_id', uid).eq('ticker', 'SPY').gte('day', days.sort()[0]).order('day'), 100);
  const spyAt = new Map(spyBars.flatMap((r) => (r.bars || []).map((b) => [b.t, b.o]))), spyLast = new Map(spyBars.map((r) => [r.day, r.close]));
  const spy = { at: (t) => spyAt.get(t) ?? null, last: (d) => spyLast.get(d) ?? null, daily: spyDaily };
  const sectorOf = new Map(), syms = [...new Set(todo.map((r) => r.sym).filter(Boolean))];
  for (let i = 0; i < syms.length; i += 300) { try { for (const r of (await quote(syms.slice(i, i + 300), ['sector'])).rows) sectorOf.set(r.ticker, SECTOR_ETF[r.sector]); } catch { /* no sector comparison this time */ } }
  const funds = {};
  await each([...new Set([...sectorOf.values()].filter(Boolean))], 4, async (etf) => { try { const [a, b] = await Promise.all([chart(etf, { range: '60d', interval: '5m' }), wholeDaily(etf, sessions, { chart, now })]); const m = new Map(a.bars.map((x) => [x.t, x.o])); funds[etf] = { at: (t) => m.get(t) ?? null, daily: b }; } catch { /* skip this fund */ } });

  const byTicker = [...Map.groupBy(todo, (r) => r.ticker).entries()];
  let done = 0, noPrices = 0, untradable = 0, failed = 0;
  for (let i = 0; i < byTicker.length; i += 40) {
    const batch = byTicker.slice(i, i + 40), want = new Set(batch.flatMap(([, rs]) => rs.map((r) => `${r.day}|${r.ticker}`))), first = batch.flatMap(([, rs]) => rs.map((r) => r.day)).sort()[0];
    const labels = new Map((await allRows(() => sb.from('radar_snapshot_label').select('day,ticker,bars').eq('owner_id', uid).in('ticker', batch.map(([t]) => t)).gte('day', first).order('day').order('ticker'), 200)).filter((l) => want.has(`${l.day}|${l.ticker}`)).map((l) => [`${l.day}|${l.ticker}`, l.bars]));
    const rows = [];
    await each(batch, 4, async ([ticker, rs]) => {
      let daily; try { daily = await wholeDaily(ticker, sessions, { chart, now }); } catch { failed++; return; }
      for (const r of rs) {
        const bars = labels.get(`${r.day}|${ticker}`); if (!bars?.length) { noPrices++; continue; }
        const was = old.get(id(r))?.sec, etf = was?.etf || sectorOf.get(ticker), sector = etf && funds[etf] ? { ...funds[etf], etf, saved: was?.e ?? null } : null;
        const o = signalOutcome({ day: r.day, firstSeen: Date.parse(r.first_seen) / 1000, bars, daily, spy, sector, minuteOf });
        if (!o) { untradable++; continue; }
        rows.push({ owner_id: uid, day: r.day, screener: r.screener, ticker, rules: r.rules || null, through, complete: !!o.h.d20 && !!daily[daily.findIndex((d) => d.day === r.day) + 21],   // one session later, once prices have settled
          o, computed_at: new Date().toISOString() });
      }
    });
    if (rows.length) chk(await sb.from('radar_signal_outcome').upsert(rows, { onConflict: 'owner_id,day,screener,ticker' }));
    done += rows.length;
  }
  const all = await allRows(() => mine('radar_signal_outcome', 'day,screener,ticker,rules,o')().order('screener'));
  const answers = Object.fromEntries(research(all).rows.map((r) => [r.key, `${r.final.label} (${r.picks} finds, ${r.days} days; same day ${r.avgDayPct}% t ${r.t}; ${r.holds.map((h) => `${h.h}d ${h.avg}% t ${h.t} n ${h.blocks}`).join(', ')})`]));
  return { ok: true, through, signals: done, noPrices, untradable, failed, answers };
}
