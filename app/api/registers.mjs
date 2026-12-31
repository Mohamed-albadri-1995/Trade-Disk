// Trade-Disk — the History tab's API. Open a screener's register for a specific day (the
// stocks it surfaced that day) and see each of them from the moment it was found: until the
// end of that day, or 1, 5, 10 or 20 market days later. The old desk's record (radar_history)
// has names of its own, because it looked at other times (core/finds.mjs). The candles are
// the 5-minute prices Radar saves and Yahoo's; 1-minute ones of older days come from Polygon
// (cache-first, the same polygon_bars cache the backtest uses). Everything rides the signed-in
// user's RLS-scoped client.

import * as yahoo from '../providers/yahoo.mjs';
import { bars as fetchBars, hasKey } from '../providers/polygon.mjs';
import { etDay } from '../core/register.mjs';
import { getPolygonKey } from '../core/polygonKey.mjs';
import { listScreeners } from '../core/screeners.mjs';
import { HIDDEN, oldScreen } from '../core/screenNames.mjs';
import { ownTime, timesOf } from '../core/finds.mjs';
import { closeMinute, parts, sessionsFrom } from '../core/calendar.mjs';
import { minuteOf } from '../core/outcomes.mjs';
import { storage } from '../core/storage.mjs';
import { allRows } from '../lib/pages.mjs';

const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const clock = (m) => { if (m == null) return null; const t = 570 + m; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(((t % 60) + 60) % 60).padStart(2, '0')}`; };

const polyKey = (sb) => getPolygonKey(sb);   // the shared key, from server-only storage

// Everything recorded, per screener and day: today's screeners first, then the old desk's.
async function index(sb) {
  const [raw, rows] = await Promise.all([sb.rpc('radar_register_index', {}).then(chk), sb.from('radar_screener').select('id,name,description,kind').eq('kind', 'custom').then(chk)]);
  const out = new Map();
  const current = [...listScreeners().map((s) => [s.key, s.name, s.note]), ...(rows || []).map((r) => [r.id, r.name, r.description || 'Your own screener.'])];
  for (const [key, name, note] of current) out.set(key, { screen: key, name, note, group: 'now', days: new Map() });
  for (const [src, k, day, n] of raw || []) {
    if (HIDDEN.has(k) || weekend(day)) continue;
    const key = src === 'old' ? `old:${k}` : k;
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
// later: [result, highest, lowest] in %. other: it only matched when Radar was opened at
// another time, so it is no find of this screener.
export async function day(sb, screen, dayStr) {
  screen = String(screen || '').trim(); dayStr = String(dayStr || '').trim();
  if (!screen || !dayStr) throw new Error('screen and day are required');
  const found = new Map();
  if (screen.startsWith('old:')) {
    for (const r of chk(await sb.from('radar_history').select('ticker,first_seen_min,facts').eq('screen', screen.slice(4)).eq('day', dayStr))) found.set(r.ticker, { ticker: r.ticker, firstSeenMin: r.first_seen_min, name: r.facts?.name || r.facts?.n || null });
  }
  if (!screen.startsWith('old:')) {
    const times = await timesOf(sb, screen);
    for (const r of await allRows(() => sb.from('radar_register').select('ticker,first_seen,last_live,card').eq('screener', screen).eq('day', dayStr).order('ticker'))) {
      const own = ownTime(times, r.first_seen, r.last_live || r.first_seen), t = own ?? Date.parse(r.first_seen), et = parts('America/New_York', new Date(t));
      found.set(r.ticker, { ticker: r.ticker, firstSeenMin: et.hh * 60 + et.mm - 570, at: Math.floor(t / 1000), name: r.card?.n || null, ...(own == null ? { other: true } : {}) });
    }
    for (const { ticker, o } of await allRows(() => sb.from('radar_signal_outcome').select('ticker,o').eq('screener', screen).eq('day', dayStr).order('ticker'))) {
      const f = found.get(ticker), three = (x) => [x.r, x.up, x.dn];
      if (f && o?.e > 0) Object.assign(f, { e: o.e, m: o.m, r: { 0: three(o.d), ...Object.fromEntries(Object.entries(o.h || {}).map(([k, x]) => [k.slice(1), three(x)])) } });
    }
  }
  return [...found.values()].map((r) => ({ ...r, firstSeen: clock(r.firstSeenMin) }))
    .sort((a, b) => (a.firstSeenMin ?? 1e9) - (b.firstSeenMin ?? 1e9) || (a.ticker < b.ticker ? -1 : 1));
}

// How far a find is followed (market days after it) → the minutes in the candles the page gets.
// It puts longer candles together itself (ui-radar/src/findview.js), so changing them is instant.
export const FOLLOW = { 0: 5, 1: 5, 5: 15, 10: 30, 20: 30 };
const SHORT = 58, MINUTE = 28;   // days back: Yahoo keeps candles under an hour for 60, 1-minute ones for 30, hourly ones for two years
const AT_ONCE = 12;              // stocks in one request
const n4 = (v) => Math.round(v * 1e4) / 1e4;
const whole = (b) => [b.o, b.h, b.l, b.c].every(Number.isFinite);
const dates = new Map();         // the New York date of an hour: one look at the calendar per hour, not per candle
const etDate = (t) => { const h = Math.floor(t / 3600); if (!dates.has(h)) { if (dates.size > 20000) dates.clear(); dates.set(h, new Date(h * 3600e3).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })); } return dates.get(h); };

// Answers that are kept: for good once the window is over, else for a short while. The oldest go
// when there are more candles than ROOM (about 20 MB).
const kept = new Map(), ROOM = 200e3; let held = 0;
const id = (ticker, list, every) => [ticker, list[0], list.length, every].join('|');
const drop = (k) => { const x = kept.get(k); if (x) { kept.delete(k); held -= x.n; } };
const keep = (k, v, over, at) => { drop(k); const n = v.pre.length + v.bars.length; kept.set(k, { v, over, at, n }); held += n; for (const o of kept.keys()) { if (held <= ROOM) break; drop(o); } };

// The candles of one stock over some market days, in market hours: { bars: [[t,o,h,l,c,v]], pre,
// close }. pre: the candles before the open of the first day; close: what that day's own candles
// end on. Over several days each day ends on its official closing price, the one results are
// counted with (the closing auction is not in the last candle). A day without short candles is
// one candle, marked with a 1 at the end. minutes: 1-minute prices that did not come from Yahoo.
async function candles(ticker, list, every, { over, now, chart, minutes }) {
  const key = id(ticker, list, every), had = kept.get(key);
  if (had && (had.over || now - had.at < (every === 1 ? 60e3 : 300e3))) return had.v;
  const at = (d) => Date.parse(d + 'T00:00:00Z') / 1000, span = { from: at(list[0]), to: at(list.at(-1)) + 30 * 3600 }, byDay = new Map(list.map((d) => [d, []])), pre = [];
  const [short, daily] = await Promise.all([minutes ? { bars: minutes } : chart(ticker, { ...span, interval: `${every}m`, early: list.length < 3 && every < 60 }), list.length > 1 ? chart(ticker, { ...span, interval: '1d' }).catch(() => null) : null]);
  for (const b of short.bars.filter(whole)) {
    const day = etDate(b.t), m = minuteOf(b.t);
    if (!byDay.has(day) || m >= closeMinute(day)) continue;
    if (m >= 570) byDay.get(day).push({ ...b, v: b.v || 0 }); else if (day === list[0] && m >= 240) pre.push({ ...b, v: b.v || 0 });
  }
  // After a split Yahoo re-writes its daily prices at once, the short candles late or never: a day whose
  // short candles are more than a fifth off is put on the scale of the daily ones, or a split would look like a move.
  const days = new Map((daily?.bars || []).filter(whole).map((b) => [etDate(b.t), b])), top = (c) => Math.max(...c.map((x) => x.h)), low = (c) => Math.min(...c.map((x) => x.l));
  for (const [day, c] of byDay) {
    const d = days.get(day), q = d && c.length ? Math.sqrt((d.h / top(c)) * (d.l / low(c))) : 1;
    if (Math.abs(q - 1) > 0.2) for (const x of day === list[0] ? [...pre, ...c] : c) for (const f of ['o', 'h', 'l', 'c']) x[f] *= q;
  }
  const close = byDay.get(list[0]).at(-1)?.c ?? null;
  for (const [day, d] of days) {
    const c = byDay.get(day), x = c?.at(-1);
    if (x) Object.assign(x, { c: d.c, h: Math.max(x.h, d.c), l: Math.min(x.l, d.c) }); else if (c) c.push({ ...d, v: d.v || 0, all: 1 });
  }
  const row = (b) => [b.t, n4(b.o), n4(b.h), n4(b.l), n4(b.c), b.v, ...(b.all ? [1] : [])], v = { close, pre: pre.map(row), bars: [...byDay.values()].flat().map(row) };
  if (v.bars.length || v.pre.length) keep(key, v, over, +now);
  return v;
}

// 1-minute prices of days too old for Yahoo, from Polygon: every day is kept for good, in the cache
// the Lab's minute tests use. The free plan answers five requests a minute and the Lab has the same
// key, so a stock that does not fit in now gets the seconds to wait.
// → ticker → { bars } | { wait } | { failed, why }
const PER_MINUTE = 5, asked = [], empty = new Set(); let closed = 0;
export const _forget = () => { asked.length = 0; empty.clear(); closed = 0; for (const k of [...kept.keys()]) drop(k); };   // for the tests
async function oldMinutes(sb, uid, names, days, { now, ask, key }) {
  if (!names.length) return new Map();
  const start = Date.now(), clock = () => +now + Date.now() - start, is = (t, d) => `${t}|${d}`;
  const have = new Map(chk(await sb.from('polygon_bars').select('ticker,day,bars').eq('interval', '1').in('day', days).in('ticker', names)).map((r) => [is(r.ticker, r.day), r.bars || []]));
  const gone = new Map(names.map((t) => [t, days.filter((d) => !have.has(is(t, d)) && !empty.has(is(t, d)))])), secret = [...gone.values()].some((d) => d.length) ? await key() : null;
  let line = 0, room; const later = (s) => ({ wait: s + 12 * line++ });
  const one = async (t) => {
    const list = gone.get(t);
    if (list.length) {
      if (!hasKey(secret)) return { failed: true, why: 'key' };
      while (asked.length && clock() - asked[0] >= 60e3) asked.shift();
      const free = Math.max(closed, asked.length >= PER_MINUTE ? asked.at(-PER_MINUTE) + 60e3 : 0) - clock();
      if (free > 0) return later(Math.ceil(free / 1000));
      asked.push(clock());                                  // its place in this minute is taken before the answer is there
      const r = await ask(t, list[0], secret, 1, list.at(-1)).catch(() => null);
      if (!r) return { failed: true };
      if (r.rateLimited) { closed = clock() + 15e3; return later(15); }
      const byDay = Map.groupBy(r.bars || [], (b) => etDate(b.t)), rows = [];
      for (const d of list) { const bars = byDay.get(d); if (!bars) { empty.add(is(t, d)); continue; } have.set(is(t, d), bars); rows.push({ owner_id: uid, ticker: t, day: d, interval: '1', bars, n: bars.length, fetched_at: new Date().toISOString() }); }
      if (rows.length && await (room ??= storage(sb).then((x) => !x.paused))) { const { error } = await sb.from('polygon_bars').upsert(rows, { onConflict: 'owner_id,ticker,day,interval' }); if (error) console.error('1-minute prices were not kept:', error.message); }
    }
    return { bars: days.flatMap((d) => have.get(is(t, d)) || []) };
  };
  return new Map(await Promise.all(names.map(async (t) => [t, await one(t)])));
}

// The candles of some of a day's stocks, from that day until `follow` market days later:
// { days, left, every, charts: { ticker: { every, by, bars } } }. `left`: market days still to
// come; `every`: the shortest candles there are at once. fine=1 asks for the 1-minute ones (at
// most one day later); early: the stocks found before the open, whose candles begin there too.
// Prices are those of the day of the find, also when the stock was split since: the find is
// the point everything is seen from.
// the day's official closing price belongs to its last candle; Radar's own have it as one more, at 16:00
const endsOn = (list, close) => { const x = list.at(-1); return x && close > 0 ? [...list.slice(0, -1), [x[0], x[1], Math.max(x[2], close), Math.min(x[3], close), close, ...x.slice(5)]] : list; };
const listed = (x) => [...new Set(String(x || '').toUpperCase().split(',').map((t) => t.trim()).filter((t) => /^[A-Z0-9.\-/]{1,12}$/.test(t)))].slice(0, AT_ONCE);
export async function charts(sb, { day, follow, tickers, fine, early } = {}, { uid = null, now = new Date(), chart = yahoo.chart, ask = fetchBars, key = () => polyKey(sb) } = {}) {
  day = String(day || '').trim(); follow = Number(follow || 0); fine = Number(fine) === 1;
  const names = listed(tickers), soon = new Set(listed(early));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(follow in FOLLOW) || (fine && follow > 1)) throw new Error('a day, and 0, 1, 5, 10 or 20 days after it (1-minute candles: 0 or 1), are required');
  const days = sessionsFrom(day, follow), et = parts('America/New_York', now), minute = et.hh * 60 + et.mm;
  const age = (now - Date.parse(day + 'T12:00:00Z')) / 86400e3, old = fine && age > MINUTE; let every = fine ? 1 : age > SHORT ? 60 : FOLLOW[follow];
  if (!days.length) return { days, left: 0, every, charts: {} };
  const left = days.filter((d) => d > et.date || (d === et.date && minute < closeMinute(d) + 5)).length;
  const saved = new Map(names.length ? chk(await sb.from('radar_snapshot_label').select(follow || fine ? 'ticker,close' : 'ticker,close,bars').eq('day', day).in('ticker', names)).map((r) => [r.ticker, r]) : []);
  const minutes = old ? await oldMinutes(sb, uid, names.filter((t) => !kept.has(id(t, days, 1))), days, { now, ask, key }) : new Map();
  const out = {}, queue = [...names];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const mine = saved.get(t), own = follow || fine ? [] : (mine?.bars || []).filter((b) => whole(b) && minuteOf(b.t) < closeMinute(day)), m = minutes.get(t);
      if (m ? !m.bars : old && !kept.has(id(t, days, 1))) { out[t] = { every, bars: [], ...(m || { wait: 1 }) }; continue; }
      const get = () => candles(t, days, own.length ? 5 : every, { over: !left, now, chart, minutes: m?.bars });
      try {
        const got = !own.length ? await get() : soon.has(t) && age <= SHORT ? await get().catch(() => null) : null;
        const k = got?.close > 0 && mine?.close > 0 ? got.close / mine.close : 1, fit = (list) => (Math.abs(k - 1) > 0.1 ? list.map(([s, o, h, l, c, ...rest]) => [s, ...[o, h, l, c].map((x) => n4(x / k)), ...rest]) : list);
        const pre = got && (fine || soon.has(t)) ? fit(got.pre) : [];
        out[t] = own.length ? { every: 5, by: 'Radar', bars: [...pre, ...endsOn(own.map((b) => [b.t, b.o, b.h, b.l, b.c, b.v || 0]), mine.close)] } : { every, by: old ? 'Polygon' : 'Yahoo', bars: [...pre, ...endsOn(fit(got.bars), follow ? null : mine?.close)] };
      } catch { out[t] = { every, bars: [], failed: true }; }
    }
  }));
  for (const c of Object.values(out)) if (c.bars.length) every = Math.min(every, c.every);
  return { days, left, every, charts: out };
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
