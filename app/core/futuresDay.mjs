// Trade-Disk — one futures market looked at closely: which contract is traded now, its days, its price levels and its
// hours. Pure. A futures day runs from 18:00 in the evening before to 17:00, New York time; what is traded on a weekend
// or a holiday belongs to the next market day, as at the exchange.
import { EARLY_CLOSES, MARKET_HOLIDAYS, parts } from './calendar.mjs';

const next = (d) => new Date(Date.parse(`${d}T12:00:00Z`) + 86400000).toISOString().slice(0, 10), weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
const off = (d) => weekday(d) % 6 === 0 || MARKET_HOLIDAYS.has(d), seen = new Map();
// the New York clock of a moment in seconds; each hour is asked once
export function newYork(t) {
  const h = Math.floor(t / 3600); let p = seen.get(h);
  if (!p) { const x = parts('America/New_York', new Date(h * 3600000)); p = { day: x.date, min: x.hh * 60 }; if (seen.size > 20000) seen.clear(); seen.set(h, p); }
  return { day: p.day, min: p.min + Math.floor((t % 3600) / 60) };
}
export function dayOf(t) { const { day, min } = newYork(t); let d = min >= 1020 ? next(day) : day; while (off(d)) d = next(d); return d; }

// Crypto futures are traded around the clock, weekends too (since 29 May 2026), so they are not asked here.
// Is anything traded right now, and if not, when does it open again? New Year, Good Friday and Christmas are closed; on other holidays
// the market closes early.
const closedAllDay = (d) => MARKET_HOLIDAYS.has(d) && (/-01-01$|-12-2[456]$/.test(d) || (weekday(d) === 5 && /-0[34]-/.test(d)));
export function openAt(t) {
  const { day, min } = newYork(t), w = weekday(day); if (w === 6 || (min >= 1020 && min < 1080)) return false;
  const eve = min >= 1080; return eve ? w !== 5 && !closedAllDay(next(day)) : w !== 0 && !closedAllDay(day);
}
// The same for one market, in New York time. Grains start at 20:00, pause from 8:45 to 9:30 and stop at 14:20; cattle and hogs are traded
// in the day only. On a US holiday indexes and bonds stop at 13:00, energy and metals at 14:30, and farm markets rest; on a holiday that
// is a Friday all stop at 13:00. On the half days of the stock market: 13:15, 14:45, and farm markets 13:05. In the evening of a holiday
// grains start again, but after Independence Day and Thanksgiving only in the next morning.
export function marketOpen(m, t) {
  if (m.always) return true; if (!openAt(t)) return false; const { day, min } = newYork(t), eve = min >= 1080, holiday = MARKET_HOLIDAYS.has(day), half = EARLY_CLOSES.has(day), early = ['index', 'rates'].includes(m.group);
  if (m.group === 'farm') return eve ? m.night && min >= 1200 && !MARKET_HOLIDAYS.has(next(day)) && !(holiday && ['07', '11'].includes(day.slice(5, 7))) : !holiday && ((m.night && min < 525) || (min >= 570 && min < (half ? 785 : m.day[1])));
  return eve || min < (holiday ? (early || weekday(day) === 5 ? 780 : m.group === 'fx' ? 1020 : 870) : half ? (early ? 795 : 885) : 1020);
}
export function opensNext(t, m = null) { const open = m ? (x) => marketOpen(m, x) : openAt; let x = Math.ceil(t / 300) * 300; for (let i = 0; i < 288 * 8 && !open(x); i++) x += 300; return x; }

const MONTHS = 'FGHJKMNQUVXZ', NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], YAHOO = { CME: 'CME', CME_MINI: 'CME', CBOT: 'CBT', CBOT_MINI: 'CBT', NYMEX: 'NYM', COMEX: 'CMX' };
// The contract behind the market's price: rows are the single contracts of the table ({ s: 'CME_MINI:ESH2027', root, close, volume, expiration }).
// It is the one with the same price and the same volume. moved: another one is traded more by now (the change to the next contract)
export function contractOf(m, rows, card) {
  const list = rows.filter((r) => r.root === m.root && r.expiration).sort((a, b) => (b.volume || 0) - (a.volume || 0)), one = list.find((r) => r.close === card.price && r.volume === card.volume) || list[0]; if (!one) return null;
  const say = (r) => { const [, at, letter, year] = /^(\w+):.+([FGHJKMNQUVXZ])(\d{4})$/.exec(r.s) || []; return letter ? { letter: `${letter}${year.slice(3)}`, month: `${NAMES[MONTHS.indexOf(letter)]} ${year}`, last: String(r.expiration).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'), yahoo: `${m.key}${letter}${year.slice(2)}.${YAHOO[at]}` } : null; };
  return { ...say(one), moved: list[0] !== one && list[0].volume > one.volume ? say(list[0]) : null };
}

const top = (b) => b.reduce((a, x) => Math.max(a, x.h), -Infinity), bottom = (b) => b.reduce((a, x) => Math.min(a, x.l), Infinity), pair = (b) => (b.length ? { high: top(b), low: bottom(b) } : null);
// The levels of the newest futures day in the 5-minute candles. Only what those candles hold: no night yet, no first half hour yet → null
export function levelsOf(bars, [from, to]) {
  if (!bars.length) return null; const day = dayOf(bars.at(-1).t), list = bars.filter((b) => dayOf(b.t) === day), at = (b) => { const x = newYork(b.t); return x.day === day ? x.min : x.min - 1440; }, inside = (a, z) => list.filter((b) => { const k = at(b); return k >= a && k < z; });
  const open = inside(from, from + 30), last = at(list.at(-1)), all = list.reduce((a, b) => [a[0] + ((b.h + b.l + b.c) / 3) * (b.v || 0), a[1] + (b.v || 0)], [0, 0]), monday = (d) => { let x = d; while (weekday(x) !== 1) x = new Date(Date.parse(`${x}T12:00:00Z`) - 86400000).toISOString().slice(0, 10); return x; };
  return { day, night: pair(inside(-Infinity, from)), first: last >= from + 25 ? pair(open) : null, day_: pair(inside(from, to)), average: all[1] > 0 ? all[0] / all[1] : null, week: pair(bars.filter((b) => dayOf(b.t) >= monday(day))) };
}

// How far the price moves in each hour of the day, on average: hourly candles → [{ hour, move, days }]. An hour seen on fewer than ten days is left out
export function hoursOf(bars) {
  const by = new Map(); for (const b of bars) { if (!(b.v > 0 || b.h > b.l)) continue; const h = Math.floor(newYork(b.t).min / 60), x = by.get(h) || [0, 0]; by.set(h, [x[0] + b.h - b.l, x[1] + 1]); }
  return [...Array(24).keys()].map((i) => (i + 18) % 24).filter((h) => by.get(h)?.[1] >= 10).map((h) => ({ hour: h, move: by.get(h)[0] / by.get(h)[1], days: by.get(h)[1] }));
}

// How much of a day's volume is usually done by each half hour: 30-minute candles → 49 numbers from 0 (18:00) to 1, the average of
// the days that were traded in full. Fewer than ten such days: null, then nothing is said about the volume of the day so far
const sinceEvening = (t) => (((newYork(t).min - 1080) % 1440) + 1440) % 1440;
export function volumeBy(bars) {
  const days = new Map(); for (const b of bars) { const d = dayOf(b.t); if (!days.has(d)) days.set(d, { v: new Array(48).fill(0), n: 0 }); const x = days.get(d); x.v[Math.floor(sinceEvening(b.t) / 30)] += b.v || 0; x.n++; }
  const list = [...days.values()], usual = list.map((x) => x.n).sort((a, b) => a - b)[list.length >> 1], full = list.filter((x) => x.n >= 0.9 * usual && x.n <= 1.1 * usual).map((x) => x.v).filter((v) => v.some((a) => a > 0)); if (full.length < 10) return null;
  const out = new Array(49).fill(0); for (const v of full) { const sum = v.reduce((a, b) => a + b, 0); let s = 0; v.forEach((a, i) => { s += a; out[i + 1] += s / sum / full.length; }); } return out;
}
export function shareAt(by, t) { if (!by) return null; const m = sinceEvening(t), i = Math.floor(m / 30); return m >= 1380 ? 1 : by[i] + ((m % 30) / 30) * (by[i + 1] - by[i]); }
