// Trade-Disk — what a screener found, for testing a strategy on it: built-in screeners, your
// own, and the old desk's record. One list of { day, ticker, min } with min = minutes from
// 09:30 New York when the stock was found that day. Finds of other rules or other times are
// never in one list: the old desk looked at other times, so its record has names of its own.
import { allRows } from '../lib/pages.mjs';
import { inTimes, minuteIn, minutesOf, parts } from './calendar.mjs';
import { listScreeners } from './screeners.mjs';
import { oldScreen } from './screenNames.mjs';

const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const minOf = (t) => { const et = parts('America/New_York', new Date(t)); return et.hh * 60 + et.mm - 570; };

// When was it a find of this screener? r: the screener's saved row (windows, timezone). Until 31 December 2026 the list also
// kept what matched when Radar was opened at another time: that is no find (null). One that was seen before a look of that day
// and was still there then (last) counts from that look on. A look may end a little late: five minutes.
export function ownTime(r, seen, last = seen) {
  const t = Date.parse(seen); if (inTimes(r, new Date(t), 5)) return t;
  const at = minuteIn(r.timezone, new Date(t)), until = minuteIn(r.timezone, new Date(last)), look = Math.min(...r.windows.map((w) => minutesOf(w.start)).filter((m) => m > at && m <= until));
  return look === Infinity ? null : Math.floor(t / 60000) * 60000 + (look - at) * 60000;
}
export const timesOf = async (sb, screen) => chk(await sb.from('radar_screener').select('windows,timezone').eq('id', screen).limit(1))[0];

// screen: a current screener's key or id, or 'old:<key>' for one the old desk stopped.
export async function findsOf(sb, screen, { start = '', end = '', ticker = '' } = {}) {
  const between = (q) => { if (start) q = q.gte('day', start); if (end) q = q.lte('day', end); if (ticker) q = q.eq('ticker', ticker); return q.order('day').order('ticker'); };
  if (screen.startsWith('old:')) return (await allRows(() => between(sb.from('radar_history').select('day,ticker,first_seen_min').eq('screen', screen.slice(4))))).map((r) => ({ day: r.day, ticker: r.ticker, min: r.first_seen_min, src: 'old desk' }));
  const own = await timesOf(sb, screen), list = await allRows(() => between(sb.from('radar_register').select('day,ticker,first_seen,last_live,rules').eq('screener', screen)));
  return list.map((r) => ({ r, at: ownTime(own, r.first_seen, r.last_live || r.first_seen) })).filter((x) => x.at != null).map(({ r, at }) => ({ day: r.day, ticker: r.ticker, min: minOf(at), src: 'radar', rules: r.rules || null })).sort((a, b) => (a.day === b.day ? (a.ticker < b.ticker ? -1 : 1) : a.day < b.day ? -1 : 1));
}
export async function nameOfScreen(sb, screen) {
  const builtin = listScreeners().find((s) => s.key === screen); if (builtin) return builtin.name;
  if (!screen.startsWith('old:')) { const { data } = await sb.from('radar_screener').select('name').eq('id', screen).limit(1); if (data?.[0]?.name) return data[0].name; }
  return oldScreen(screen.replace(/^old:/, '')).name;
}
