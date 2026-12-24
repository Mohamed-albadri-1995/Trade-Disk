// Screener Evaluation — when could this find first have been acted on?
//   found before the open, or on a day the market is shut → 09:35 of that (or the next) session
//   found during market hours                            → the next one-minute bar, never before 09:35
//   found after the close, or with no bar left           → 09:35 of the next session
// The same minute is then used for the stock's own past and for its controls.
// All clock times are New York; the arithmetic is safe across the summer and winter clock change.
import { closeMinute, marketOpenDay, parts } from '../calendar.mjs';
import { METHOD } from './method.mjs';

const TZ = 'America/New_York';
// The same as calendar.mjs parts(), with one formatter kept for the hundred thousands of calls made here (a test compares them).
const NY = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
export const clock = (sec) => { const p = {}; for (const x of NY.formatToParts(sec * 1000)) p[x.type] = x.value; return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute, weekday: p.weekday.slice(0, 3) }; };
// New York day + minute → seconds. Tries both possible offsets and keeps the one that reads back.
export function secondsAt(day, min) {
  const base = Date.parse(`${day}T00:00:00Z`) / 1000 + min * 60;
  for (const h of [4, 5]) { const s = base + h * 3600, c = clock(s); if (c.day === day && c.min === min) return s; }
  throw new Error(`${day} ${min}: no such New York time`);
}
const noon = (day) => parts(TZ, new Date(`${day}T17:00:00Z`));
const plus = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const memo = new Map(), once = (kind, day, f) => { const k = kind + day; if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
export const isSession = (day) => once('is', day, () => marketOpenDay(noon(day)));
export const nextSession = (day) => once('next', day, () => { let d = plus(day, 1); while (!isSession(d)) d = plus(d, 1); return d; });

export function entryFor(discovered, { entry } = METHOD) {
  if (!Number.isFinite(discovered)) throw new Error('a find needs its exact time');
  const c = clock(discovered), open = isSession(c.day), close = closeMinute(c.day);
  const at = (session, minute, rule) => ({ session, minute, earliest: secondsAt(session, minute), rule });
  const phase = !open ? 'closed' : c.min < 570 ? 'premarket' : c.min < close ? 'regular' : 'afterhours';
  if (phase === 'premarket') return { phase, ...at(c.day, entry.openMinute, 'open-0935') };
  if (phase === 'regular' && c.min + 1 < close) return c.min + 1 <= entry.openMinute ? { phase, ...at(c.day, entry.openMinute, 'open-0935') } : { phase, ...at(c.day, c.min + 1, 'next-minute') };   // the bar in progress has already begun
  return { phase, ...at(nextSession(c.day), entry.openMinute, 'next-session-0935') };
}

// The bar that gives the reference price: the first one that traded from that minute on, the same
// day. `late` is how many minutes had no trade; a long wait is a sign of a halt or a thin stock.
export function entryBar(bars, e) {
  const end = secondsAt(e.session, closeMinute(e.session)), i = bars.findIndex((b) => b.t >= e.earliest && b.t < end && b.o > 0 && b.v > 0);
  return i < 0 ? null : { i, bar: bars[i], late: Math.round((bars[i].t - e.earliest) / 60) };
}

// The stock's past and its controls must start at the find's own minute, and never before 09:35.
export function sameEntry(e, { entry } = METHOD) { if (!e || !Number.isInteger(e.minute) || e.minute < entry.openMinute) throw new Error('no evaluation entry before 09:35 New York'); return e; }

// Repeated sightings → one candidate: same account, screener, rules, stock and entry session.
// The first sighting decides the time; how often it came back is kept.
export function candidates(finds) {
  if (new Set(finds.map((f) => f.account)).size > 1) throw new Error('two accounts must never be evaluated together');
  const out = new Map();
  for (const f of [...finds].sort((a, b) => a.discovered - b.discovered)) {
    const e = entryFor(f.discovered), rules = f.rules || null, key = [f.screener, rules || 'unknown', f.symbol, e.session].join('|');
    if (out.has(key)) out.get(key).seen++;
    else out.set(key, { ...f, rules, provenance: rules ? 'known' : 'unknown', id: key, entry: e, seen: 1 });
  }
  return [...out.values()];
}
