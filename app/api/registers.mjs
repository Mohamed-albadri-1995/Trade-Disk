// Trade-Disk — the History tab's API. Open a screener's register for a specific day (the
// stocks it surfaced that day) and see each of them from the moment it was found: until the
// end of that day, or 1, 5, 10 or 20 market days later. Joins the live register
// (radar_register) with the old desk's record (radar_history) under one name. The candles of
// the list are the 5-minute prices Radar saves and Yahoo's; the 1-minute ones come from
// Polygon (cache-first, same polygon_bars cache the backtest uses). Everything rides the
// signed-in user's RLS-scoped client.

import * as yahoo from '../providers/yahoo.mjs';
import { bars as fetchBars, hasKey } from '../providers/polygon.mjs';
import { etDay } from '../core/register.mjs';
import { getPolygonKey } from '../core/polygonKey.mjs';
import { listScreeners } from '../core/screeners.mjs';
import { SAME_AS, HIDDEN, oldScreen } from '../core/screenNames.mjs';
import { closeMinute, parts, sessionsFrom } from '../core/calendar.mjs';
import { minuteOf } from '../core/outcomes.mjs';
import { allRows } from '../lib/pages.mjs';

const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const clock = (m) => { if (m == null) return null; const t = 570 + m; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(((t % 60) + 60) % 60).padStart(2, '0')}`; };

const polyKey = (sb) => getPolygonKey(sb);   // the shared key, from server-only storage

// Everything recorded, per screener and day: today's screeners first, joined with the old
// desk's record of the same screener, then the old desk's stopped screeners.
async function index(sb) {
  const [raw, rows] = await Promise.all([sb.rpc('radar_register_index', {}).then(chk), sb.from('radar_screener').select('id,name,description,kind').eq('kind', 'custom').then(chk)]);
  const out = new Map();
  const current = [...listScreeners().map((s) => [s.key, s.name, s.note]), ...(rows || []).map((r) => [r.id, r.name, r.description || 'Your own screener.'])];
  for (const [key, name, note] of current) out.set(key, { screen: key, name, note, group: 'now', days: new Map() });
  for (const [src, k, day, n] of raw || []) {
    if (HIDDEN.has(k) || weekend(day)) continue;
    const key = src === 'old' ? (SAME_AS[k] || `old:${k}`) : k;
    if (!out.has(key)) out.set(key, src === 'old' ? { screen: key, ...oldScreen(k), group: 'old', days: new Map() } : { screen: key, name: 'Deleted screener', note: 'One of your own screeners, since deleted.', group: 'old', days: new Map() });
    const d = out.get(key).days; d.set(day, (d.get(day) || 0) + n);
  }
  return out;
}
const weekend = (day) => [0, 6].includes(new Date(day + 'T12:00:00Z').getUTCDay());   // the market was closed

// The screeners with recorded finds: { screen, name, note, group:'now'|'old', days, members, first_day, last_day }.
export async function screens(sb) {
  return [...(await index(sb)).values()].filter((s) => s.days.size).map((s) => {
    const ds = [...s.days.keys()].sort();
    return { ...s, days: ds.length, members: [...s.days.values()].reduce((a, n) => a + n, 0), first_day: ds[0], last_day: ds.at(-1) };
  }).sort((a, b) => (a.group === b.group ? (a.group === 'old' ? b.members - a.members : 0) : a.group === 'now' ? -1 : 1));
}

// The days a screener found anything, newest first (for the day picker).
export async function days(sb, screen) {
  screen = String(screen || '').trim();
  if (!screen) throw new Error('pick a screener');
  const s = (await index(sb)).get(screen);
  return s ? [...s.days.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([day, n]) => ({ day, n })) : [];
}

// The stocks a screener found on one day, in first-seen order (New York time), each with the
// second it was found (at) and what the nightly job worked out for it (core/outcomes.mjs): e
// and m, the first price after it was found and its minute, and r, per number of market days
// later: [result, highest, lowest] in %.
export async function day(sb, screen, dayStr) {
  screen = String(screen || '').trim(); dayStr = String(dayStr || '').trim();
  if (!screen || !dayStr) throw new Error('screen and day are required');
  const oldKeys = screen.startsWith('old:') ? [screen.slice(4)] : Object.keys(SAME_AS).filter((k) => SAME_AS[k] === screen);
  const found = new Map();
  for (const k of oldKeys) {
    for (const r of chk(await sb.from('radar_history').select('ticker,first_seen_min,facts').eq('screen', k).eq('day', dayStr))) found.set(r.ticker, { ticker: r.ticker, firstSeenMin: r.first_seen_min, name: r.facts?.name || r.facts?.n || null });
  }
  if (!screen.startsWith('old:')) {
    for (const r of await allRows(() => sb.from('radar_register').select('ticker,first_seen,card').eq('screener', screen).eq('day', dayStr).order('ticker'))) {
      const et = parts('America/New_York', new Date(r.first_seen));
      found.set(r.ticker, { ticker: r.ticker, firstSeenMin: et.hh * 60 + et.mm - 570, at: Math.floor(Date.parse(r.first_seen) / 1000), name: r.card?.n || null });
    }
    for (const { ticker, o } of await allRows(() => sb.from('radar_signal_outcome').select('ticker,o').eq('screener', screen).eq('day', dayStr).order('ticker'))) {
      const f = found.get(ticker), three = (x) => [x.r, x.up, x.dn];
      if (f && o?.e > 0) Object.assign(f, { e: o.e, m: o.m, r: { 0: three(o.d), ...Object.fromEntries(Object.entries(o.h || {}).map(([k, x]) => [k.slice(1), three(x)])) } });
    }
  }
  return [...found.values()].map((r) => ({ ...r, firstSeen: clock(r.firstSeenMin) }))
    .sort((a, b) => (a.firstSeenMin ?? 1e9) - (b.firstSeenMin ?? 1e9) || (a.ticker < b.ticker ? -1 : 1));
}

// How far a find is followed (market days after it) → the minutes in one candle: the longer
// the time, the longer the candle, so that all of it fits on a phone.
export const FOLLOW = { 0: 5, 1: 15, 5: 30, 10: 60, 20: 120 };
const SHORT = 58;          // Yahoo keeps candles under an hour for 60 days, hourly ones for two years
const AT_ONCE = 12;        // stocks in one request
const kept = new Map();    // Yahoo's answers: for good once the window is over, else for five minutes
const n4 = (v) => Math.round(v * 1e4) / 1e4;
const whole = (b) => [b.o, b.h, b.l, b.c].every(Number.isFinite);
const etDate = (t) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

// Yahoo's candles of one stock over some market days, in market hours: { bars: [[t,o,h,l,c,v]],
// close }, close being what the first day's own candles end on. Over several days each day
// ends on its official closing price, the one results are counted with (the closing auction
// is not in the last candle). A day Yahoo has no short candles of is one candle, marked with
// a 1 at the end.
async function fromYahoo(ticker, list, every, over, now, chart) {
  const key = [ticker, list[0], list.length, every].join('|'), had = kept.get(key);
  if (had && (had.over || now - had.at < 300e3)) return had.v;
  const at = (d) => Date.parse(d + 'T00:00:00Z') / 1000, span = { from: at(list[0]), to: at(list.at(-1)) + 30 * 3600 }, open = new Set(list), byDay = new Map();
  const [short, daily] = await Promise.all([chart(ticker, { ...span, interval: `${Math.min(every, 60)}m` }), list.length > 1 ? chart(ticker, { ...span, interval: '1d' }).catch(() => null) : null]);
  for (const b of short.bars.filter(whole)) {
    const day = etDate(b.t), m = minuteOf(b.t);
    if (!open.has(day) || m < 570 || m >= closeMinute(day)) continue;
    if (!byDay.has(day)) byDay.set(day, []);
    const slot = Math.floor((m - 570) / every), mine = byDay.get(day), x = mine.at(-1);
    if (x?.slot === slot) { x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); x.c = b.c; x.v += b.v || 0; } else mine.push({ ...b, v: b.v || 0, slot });
  }
  // After a split Yahoo re-writes its daily prices at once, the short candles late or never: a day whose
  // short candles are more than a fifth off is put on the scale of the daily ones, or a split would look like a move.
  const days = new Map((daily?.bars || []).filter(whole).map((b) => [etDate(b.t), b])), top = (c) => Math.max(...c.map((x) => x.h)), low = (c) => Math.min(...c.map((x) => x.l));
  for (const [day, c] of byDay) {
    const d = days.get(day), q = d ? Math.sqrt((d.h / top(c)) * (d.l / low(c))) : 1;
    if (Math.abs(q - 1) > 0.2) for (const x of c) for (const f of ['o', 'h', 'l', 'c']) x[f] *= q;
  }
  const close = byDay.get(list[0])?.at(-1).c ?? null;
  for (const [day, d] of days) {
    const x = byDay.get(day)?.at(-1);
    if (x) Object.assign(x, { c: d.c, h: Math.max(x.h, d.c), l: Math.min(x.l, d.c) }); else if (open.has(day)) byDay.set(day, [{ ...d, v: d.v || 0, all: 1 }]);
  }
  const v = { close, bars: list.flatMap((d) => byDay.get(d) || []).map((b) => [b.t, n4(b.o), n4(b.h), n4(b.l), n4(b.c), b.v, ...(b.all ? [1] : [])]) };
  if (kept.size > 1500) for (const k of [...kept.keys()].slice(0, 300)) kept.delete(k);
  if (v.bars.length) kept.set(key, { v, over, at: +now });
  return v;
}

// The candles of some of a day's stocks, from that day until `follow` market days later:
// { days, left, charts: { ticker: { every, bars } } }. `left`: market days still to come.
// Prices are those of the day of the find, also when the stock was split since: the find is
// the point everything is seen from.
export async function charts(sb, { day, follow, tickers } = {}, { now = new Date(), chart = yahoo.chart } = {}) {
  day = String(day || '').trim(); follow = Number(follow || 0);
  const names = [...new Set(String(tickers || '').toUpperCase().split(',').map((t) => t.trim()).filter((t) => /^[A-Z0-9.\-/]{1,12}$/.test(t)))].slice(0, AT_ONCE);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(follow in FOLLOW)) throw new Error('a day, and 0, 1, 5, 10 or 20 days after it, are required');
  const days = sessionsFrom(day, follow), et = parts('America/New_York', now), minute = et.hh * 60 + et.mm;
  if (!days.length) return { days, left: 0, charts: {} };
  const left = days.filter((d) => d > et.date || (d === et.date && minute < closeMinute(d) + 5)).length;
  const every = (now - Date.parse(day + 'T12:00:00Z')) / 86400e3 > SHORT ? Math.max(60, FOLLOW[follow]) : FOLLOW[follow];
  const saved = new Map(names.length ? chk(await sb.from('radar_snapshot_label').select(follow ? 'ticker,close' : 'ticker,close,bars').eq('day', day).in('ticker', names)).map((r) => [r.ticker, r]) : []);
  const out = {}, queue = [...names];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const mine = saved.get(t), own = follow ? [] : (mine?.bars || []).filter(whole);
      try {
        if (own.length) { out[t] = { every: 5, bars: own.map((b) => [b.t, b.o, b.h, b.l, b.c, b.v || 0]) }; continue; }
        const { bars, close } = await fromYahoo(t, days, every, !left, now, chart), k = close > 0 && mine?.close > 0 ? close / mine.close : 1;
        out[t] = { every, bars: Math.abs(k - 1) > 0.1 ? bars.map(([t, o, h, l, c, ...rest]) => [t, ...[o, h, l, c].map((x) => n4(x / k)), ...rest]) : bars };
      } catch { out[t] = { every, bars: [], failed: true }; }
    }
  }));
  return { days, left, charts: out };
}

// Intraday bars for one ticker on one day, at a minute interval (1/5/15). Cache-first:
// returns cached bars instantly, else fetches once from Polygon and caches them.
export async function intradayBars(sb, uid, ticker, dayStr, interval) {
  ticker = String(ticker || '').trim().toUpperCase(); dayStr = String(dayStr || '').trim();
  interval = ['1', '5', '15'].includes(String(interval)) ? String(interval) : '1';
  if (!ticker || !dayStr) throw new Error('ticker and day are required');
  const cached = chk(await sb.from('polygon_bars').select('bars').eq('ticker', ticker).eq('day', dayStr).eq('interval', interval).limit(1))[0];
  if (cached) return { ticker, day: dayStr, interval, bars: cached.bars || [], cached: true };
  const key = await polyKey(sb);
  if (!hasKey(key)) return { ticker, day: dayStr, interval, bars: [], error: 'Add your Polygon API key first (in the Lab → Backtest tab).' };
  let r;
  try { r = await fetchBars(ticker, dayStr, key, +interval); }
  catch (e) { return { ticker, day: dayStr, interval, bars: [], error: String(e.message || e) }; }
  if (r.rateLimited) return { ticker, day: dayStr, interval, bars: [], rateLimited: true };
  const got = r.bars || [];
  // Cache only a finished day that has bars. Today (still trading, or not yet published)
  // and an empty answer are returned but not stored, so a later request fetches the full day.
  if (!got.length || dayStr >= etDay()) return { ticker, day: dayStr, interval, bars: got, cached: false };
  chk(await sb.from('polygon_bars').upsert(
    { owner_id: uid, ticker, day: dayStr, interval, bars: got, n: got.length, fetched_at: new Date().toISOString() },
    { onConflict: 'owner_id,ticker,day,interval' }));
  return { ticker, day: dayStr, interval, bars: got, cached: false };
}
