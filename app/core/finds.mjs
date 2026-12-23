// Trade-Disk — what a screener found, for testing a strategy on it: built-in screeners, your
// own, and the old desk's record. One list of { day, ticker, min } with min = minutes from
// 09:30 New York when the stock was first seen that day.
import { allRows } from '../lib/pages.mjs';
import { parts } from './calendar.mjs';
import { listScreeners } from './screeners.mjs';
import { SAME_AS, oldScreen } from './screenNames.mjs';

const minOf = (iso) => { const et = parts('America/New_York', new Date(iso)); return et.hh * 60 + et.mm - 570; };

// screen: a current screener's key or id, or 'old:<key>' for one the old desk stopped.
export async function findsOf(sb, screen, { start = '', end = '', ticker = '' } = {}) {
  const between = (q) => { if (start) q = q.gte('day', start); if (end) q = q.lte('day', end); if (ticker) q = q.eq('ticker', ticker); return q.order('day').order('ticker'); };
  const old = screen.startsWith('old:') ? [screen.slice(4)] : [...new Set([screen, ...Object.keys(SAME_AS).filter((k) => SAME_AS[k] === screen)])];
  const found = new Map();
  for (const k of old) for (const r of await allRows(() => between(sb.from('radar_history').select('day,ticker,first_seen_min').eq('screen', k)))) found.set(`${r.day}|${r.ticker}`, { day: r.day, ticker: r.ticker, min: r.first_seen_min, src: 'old desk' });
  if (!screen.startsWith('old:')) for (const r of await allRows(() => between(sb.from('radar_register').select('day,ticker,first_seen,rules').eq('screener', screen)))) found.set(`${r.day}|${r.ticker}`, { day: r.day, ticker: r.ticker, min: minOf(r.first_seen), src: 'radar', rules: r.rules || null });
  return [...found.values()].sort((a, b) => (a.day === b.day ? (a.ticker < b.ticker ? -1 : 1) : a.day < b.day ? -1 : 1));
}
export async function nameOfScreen(sb, screen) {
  const builtin = listScreeners().find((s) => s.key === screen); if (builtin) return builtin.name;
  if (!screen.startsWith('old:')) { const { data } = await sb.from('radar_screener').select('name').eq('id', screen).limit(1); if (data?.[0]?.name) return data[0].name; }
  return oldScreen(screen.replace(/^old:/, '')).name;
}
