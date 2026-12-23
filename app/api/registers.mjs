// Trade-Disk — the register browser API. Open a screener's register for a specific
// day (the stocks it surfaced that day) and chart any of them on that exact day. Joins the
// live register (radar_register) with the old desk's record (radar_history) under one name;
// the chart's intraday bars come from Polygon (cache-first, same polygon_bars cache the
// backtest uses). Everything rides the signed-in user's RLS-scoped client.

import { bars as fetchBars, hasKey } from '../providers/polygon.mjs';
import { etDay } from '../core/register.mjs';
import { getPolygonKey } from '../core/polygonKey.mjs';
import { listScreeners } from '../core/screeners.mjs';
import { SAME_AS, HIDDEN, oldScreen } from '../core/screenNames.mjs';
import { parts } from '../core/calendar.mjs';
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

// The stocks a screener found on one day, in first-seen order (New York time).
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
      found.set(r.ticker, { ticker: r.ticker, firstSeenMin: et.hh * 60 + et.mm - 570, name: r.card?.n || null });
    }
  }
  return [...found.values()].map((r) => ({ ...r, firstSeen: clock(r.firstSeenMin) }))
    .sort((a, b) => (a.firstSeenMin ?? 1e9) - (b.firstSeenMin ?? 1e9) || (a.ticker < b.ticker ? -1 : 1));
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
